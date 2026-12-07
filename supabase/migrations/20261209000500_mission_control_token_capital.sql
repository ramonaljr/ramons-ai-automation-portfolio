-- Mission Control Phase 7, slice S6: token capital.
--
-- Per-agent daily budgets (tokens first, an optional USD estimate) are enforced in the lease beside the
-- existing owner-level ceiling on mc_worker_keys. An agent over its budget, or whose settled runs left
-- usage unreported, is not leased; every other agent keeps working. Each attempt records its billing
-- source, and an agent with allow_api_fallback = false never runs on the metered OpenAI API: the worker
-- refuses it before leasing and the database refuses it again here.
--
-- Budgets are tokens-first while the profiles run on the ChatGPT login (no cost_usd is reported there).
-- The UTC day, the "a run may cross the budget before usage is reported" rule and the missing-usage rule
-- are the same as the owner ceiling. Not applied to any live database by this change.

-- 1. Attempt usage columns, derived from the usage jsonb the worker already reports.
alter table public.mc_hermes_attempts
  add column billing_source text check (billing_source in ('chatgpt_login', 'openai_api', 'other')),
  add column tokens_in numeric generated always as ((usage ->> 'input_tokens')::numeric) stored,
  add column tokens_out numeric generated always as ((usage ->> 'output_tokens')::numeric) stored,
  add column tokens_total numeric generated always as (
    coalesce((usage ->> 'total_tokens')::numeric, (usage ->> 'input_tokens')::numeric + (usage ->> 'output_tokens')::numeric)
  ) stored,
  add column cost_usd numeric generated always as ((usage ->> 'cost_usd')::numeric) stored;

create index mc_hermes_attempts_agent_day_idx on public.mc_hermes_attempts (agent_id, (coalesce(finished_at, started_at)));

-- 2. Daily usage per agent (UTC day). Read through mc_agent_capital(); attempts are not readable by
--    the owner session, so this view is for the definer functions and for the service role.
create view public.mc_agent_usage_daily with (security_invoker = on) as
select g.owner, r.agent_id,
  (coalesce(r.finished_at, r.started_at) at time zone 'utc')::date as day,
  count(*) as runs,
  sum(r.tokens_total) as tokens,
  sum(r.cost_usd) as cost_usd,
  count(*) filter (where r.billing_source = 'openai_api') as metered_runs,
  bool_or((r.run_id is not null or r.status = 'expired') and r.status not in ('leased', 'running') and r.tokens_total is null) as missing_tokens,
  bool_or((r.run_id is not null or r.status = 'expired') and r.status not in ('leased', 'running') and r.cost_usd is null) as missing_cost
from public.mc_hermes_attempts r join public.mc_agents g on g.id = r.agent_id
group by g.owner, r.agent_id, (coalesce(r.finished_at, r.started_at) at time zone 'utc')::date;

revoke all on public.mc_agent_usage_daily from public, anon, authenticated;

-- 3. The capital state of every agent today, and why an agent may not be leased. Shared by the lease
--    and the dashboard so the two can never disagree.
create function public.mc_agent_capital_state(p_owner uuid)
returns table (agent_id uuid, slug text, runs bigint, tokens numeric, cost numeric, token_missing boolean,
  cost_missing boolean, metered_runs bigint, blocked_reason text)
language sql stable security definer set search_path = ''
as $$
  select g.id, g.slug, coalesce(u.runs, 0), coalesce(u.tokens, 0), coalesce(u.cost, 0),
    coalesce(u.token_missing, false), coalesce(u.cost_missing, false), coalesce(u.metered, 0),
    case
      when not g.allow_api_fallback and coalesce(u.metered, 0) > 0 then 'fallback_blocked'
      when (g.daily_token_budget is not null and coalesce(u.token_missing, false))
        or (g.daily_cost_budget_usd is not null and coalesce(u.cost_missing, false)) then 'usage_unknown'
      when (g.daily_token_budget is not null and coalesce(u.tokens, 0) >= g.daily_token_budget)
        or (g.daily_cost_budget_usd is not null and coalesce(u.cost, 0) >= g.daily_cost_budget_usd) then 'budget_reached'
    end
  from public.mc_agents g
  left join lateral (
    select count(*) filter (where r.status not in ('leased', 'running')) as runs,
      sum(r.tokens_total) as tokens, sum(r.cost_usd) as cost,
      bool_or((r.run_id is not null or r.status = 'expired') and r.status not in ('leased', 'running') and r.tokens_total is null) as token_missing,
      bool_or((r.run_id is not null or r.status = 'expired') and r.status not in ('leased', 'running') and r.cost_usd is null) as cost_missing,
      count(*) filter (where r.billing_source = 'openai_api' and r.run_id is not null) as metered
    from public.mc_hermes_attempts r
    where r.agent_id = g.id and (
      r.status in ('leased', 'running') or coalesce(r.finished_at, r.started_at) >= date_trunc('day', now(), 'UTC')
    )
  ) u on true
  where g.owner = p_owner
$$;

revoke all on function public.mc_agent_capital_state(uuid) from public, anon, authenticated, service_role;

-- 4. The lease. Identical to the registry version except that agents the capital state blocks are
--    reported to the rest of the lease as unavailable, so only they are skipped (reviews included).
create or replace function public.mc_worker_lease(p_key text, p_profile_status jsonb, p_allow_reviews boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_mission public.mc_missions;
  v_assignment public.mc_assignments;
  v_attempt public.mc_hermes_attempts;
  v_evidence jsonb;
  v_limits public.mc_worker_keys;
  v_dispatch_count bigint;
  v_tokens numeric;
  v_cost numeric;
  v_token_missing boolean;
  v_cost_missing boolean;
  v_task public.mc_task_agent_runs;
  v_capability public.mc_capabilities;
  v_slot public.mc_agents;
  v_status jsonb;
  v_blocked text;
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  -- Keep claims serial for this owner. Owner writes lock mission then assignment.
  if p_profile_status is null or jsonb_typeof(p_profile_status) <> 'object'
    or octet_length(p_profile_status::text) > 4096 then
    raise exception 'Invalid profile diagnostics' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_each_text(p_profile_status) diagnostic
    where not exists (select 1 from public.mc_agents g where g.owner = v_owner and g.slug = diagnostic.key)
      or diagnostic.value is null or diagnostic.value not in ('ready','unavailable','tools_enabled','unconfigured')
  ) then raise exception 'Invalid profile diagnostics' using errcode = '22023'; end if;
  update public.mc_worker_keys set last_poll = clock_timestamp(), profile_status = p_profile_status
  where owner = v_owner and key_digest = sha256(convert_to(p_key, 'UTF8'))
  returning * into v_limits;
  if not found then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  -- Expired executions are reconciled explicitly. Their output cannot overwrite
  -- later human changes or be replayed automatically.
  for v_mission in
    select m.* from public.mc_missions m where m.owner = v_owner and exists (
      select 1 from public.mc_assignments a
      join public.mc_hermes_attempts r on r.assignment_id = a.id
      where a.mission_id = m.id and r.status in ('leased', 'running') and r.lease_until <= clock_timestamp()
    ) order by m.id limit 20 for update of m skip locked
  loop
    for v_attempt in
      select r.* from public.mc_hermes_attempts r join public.mc_assignments a on a.id = r.assignment_id
      where a.mission_id = v_mission.id and r.status in ('leased', 'running') and r.lease_until <= clock_timestamp()
    loop
      update public.mc_assignments
      set status = 'blocked', version = version + 1, updated_at = clock_timestamp()
      where id = v_attempt.assignment_id and v_attempt.purpose = 'assignment' and version = v_attempt.assignment_version and status = 'in_progress';

      update public.mc_hermes_attempts set status = 'expired', finished_at = clock_timestamp()
      where id = v_attempt.id;

      insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
      values (v_mission.id, v_attempt.assignment_id, 'hermes_expired', v_attempt.profile,
        case when v_attempt.purpose = 'review' then 'Hermes review expired. Owner review is available.'
        else 'Hermes lease expired. Review the assignment before resuming or submitting evidence.' end);
    end loop;
    update public.mc_missions set version = version + 1, updated_at = clock_timestamp() where id = v_mission.id;
  end loop;

  if v_limits.dispatch_paused then return null; end if;

  select count(*) filter (where r.status in ('leased','running')),
    sum(coalesce((r.usage ->> 'total_tokens')::numeric,
      (r.usage ->> 'input_tokens')::numeric + (r.usage ->> 'output_tokens')::numeric)),
    sum((r.usage ->> 'cost_usd')::numeric),
    bool_or((r.run_id is not null or r.status = 'expired') and r.status not in ('leased','running') and coalesce(
      r.usage ->> 'total_tokens', (r.usage ->> 'input_tokens') || (r.usage ->> 'output_tokens')) is null),
    bool_or((r.run_id is not null or r.status = 'expired') and r.status not in ('leased','running') and r.usage ->> 'cost_usd' is null)
  into v_dispatch_count, v_tokens, v_cost, v_token_missing, v_cost_missing
  from public.mc_hermes_attempts r join public.mc_assignments a on a.id = r.assignment_id
  join public.mc_missions m on m.id = a.mission_id
  where m.owner = v_owner and (
    r.status in ('leased','running') or
    coalesce(r.finished_at, r.started_at) >= date_trunc('day', now(), 'UTC')
  );
  if v_dispatch_count >= v_limits.max_concurrent then return null; end if;
  if v_limits.daily_token_budget is not null and
    (v_dispatch_count > 0 or coalesce(v_token_missing, false) or coalesce(v_tokens, 0) >= v_limits.daily_token_budget)
    then return null; end if;
  if v_limits.daily_cost_budget_usd is not null and
    (v_dispatch_count > 0 or coalesce(v_cost_missing, false) or coalesce(v_cost, 0) >= v_limits.daily_cost_budget_usd)
    then return null; end if;

  -- Per-agent capital: an agent over budget, with unreported usage, or on a metered source it may not
  -- use is unavailable for this lease. Everyone else is unaffected.
  v_status := p_profile_status;
  for v_blocked in select s.slug from public.mc_agent_capital_state(v_owner) s
    where s.blocked_reason is not null and p_profile_status ? s.slug
  loop
    v_status := v_status || jsonb_build_object(v_blocked, 'unavailable');
  end loop;

  if p_allow_reviews is true then
    v_evidence := public.mc_worker_lease_review(v_owner, v_status);
    if v_evidence is not null then return v_evidence; end if;
  end if;

  select m.* into v_mission from public.mc_missions m where m.owner = v_owner and m.lifecycle = 'active' and exists (
    select 1 from public.mc_assignments a
    where a.mission_id = m.id and a.execution_mode = 'worker' and a.status in ('ready', 'returned')
      and (
        -- A registry agent (never a pool profile) that is active, inspected ready and not already running.
        (exists (select 1 from public.mc_agents g
            where g.owner = v_owner and g.slug = a.assignee and g.status = 'active' and g.kind <> 'task')
          and v_status ->> a.assignee = 'ready'
          and not exists (
            select 1 from public.mc_hermes_attempts r
            join public.mc_assignments a2 on a2.id = r.assignment_id
            join public.mc_missions m2 on m2.id = a2.mission_id
            where m2.owner = v_owner and r.profile = a.assignee and r.status in ('leased', 'running')
          ))
        -- Or an approved task-agent run that can take a free pool slot.
        or public.mc_task_leasable(v_owner, a.id, v_status)
      )
      and not exists (
        select 1 from public.mc_assignment_dependencies d
        join public.mc_assignments parent on parent.id = d.prerequisite_id
        where d.assignment_id = a.id and parent.status <> 'accepted'
      )
  ) order by case m.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
    m.due_at nulls last, m.created_at, m.id limit 1 for update of m skip locked;
  if not found then return null; end if;

  select a.* into v_assignment from public.mc_assignments a
  where a.mission_id = v_mission.id and a.execution_mode = 'worker' and a.status in ('ready', 'returned')
    and (
      (exists (select 1 from public.mc_agents g
          where g.owner = v_owner and g.slug = a.assignee and g.status = 'active' and g.kind <> 'task')
        and v_status ->> a.assignee = 'ready'
        and not exists (
          select 1 from public.mc_hermes_attempts r
          join public.mc_assignments a2 on a2.id = r.assignment_id
          join public.mc_missions m2 on m2.id = a2.mission_id
          where m2.owner = v_owner and r.profile = a.assignee and r.status in ('leased', 'running')
        ))
      or public.mc_task_leasable(v_owner, a.id, v_status)
    )
    and not exists (
      select 1 from public.mc_assignment_dependencies d
      join public.mc_assignments parent on parent.id = d.prerequisite_id
      where d.assignment_id = a.id and parent.status <> 'accepted'
    )
  order by a.due_at nulls last, a.position, a.id limit 1 for update of a;
  if not found then return null; end if;

  -- A task-agent step takes the first free pool slot. The slot is held exactly while the step is
  -- in progress and is freed by the status trigger when the step is submitted, accepted or blocked.
  select t.* into v_task from public.mc_task_agent_runs t
  where t.assignment_id = v_assignment.id and t.status = 'approved' for update;
  if found then
    select g.* into v_slot from public.mc_agents g where g.id = public.mc_task_free_slot(v_owner, v_status);
    if not found then return null; end if;
    select * into v_capability from public.mc_capabilities where id = v_task.capability_id;
  end if;

  with recursive ancestry(id) as (
    select prerequisite_id from public.mc_assignment_dependencies where assignment_id = v_assignment.id
    union
    select d.prerequisite_id from public.mc_assignment_dependencies d join ancestry a on d.assignment_id = a.id
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', parent.step_key, 'title', parent.title, 'department', parent.department, 'artifact', parent.artifact)
    order by parent.position), '[]'::jsonb) into v_evidence
  from ancestry a join public.mc_assignments parent on parent.id = a.id
  where parent.status = 'accepted' and parent.artifact is not null;

  update public.mc_assignments set status = 'in_progress', version = version + 1, updated_at = clock_timestamp()
  where id = v_assignment.id returning * into v_assignment;

  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, agent_id)
  values (v_assignment.id, v_assignment.version, coalesce(v_slot.slug, v_assignment.assignee),
    clock_timestamp() + interval '5 minutes', 'leased', v_slot.id) returning * into v_attempt;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_assignment.id, 'hermes_leased', coalesce(v_slot.slug, v_assignment.assignee),
    'Worker reserved this assignment for Hermes.');

  if v_task.id is not null then
    update public.mc_task_agent_runs set status = 'open', pool_agent_id = v_slot.id,
      opened_at = clock_timestamp(), closed_at = null where id = v_task.id;
    insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
    values (v_mission.id, v_assignment.id, 'task_agent_started', v_slot.slug,
      'Task agent ' || v_slot.display_name || ' started on capability ' || v_capability.title || '.');
  end if;

  update public.mc_missions set version = version + 1, updated_at = clock_timestamp() where id = v_mission.id;

  return jsonb_build_object('attemptId',v_attempt.id, 'profile',v_attempt.profile, 'purpose','assignment',
    'maxConcurrent', v_limits.max_concurrent,
    'missionTitle',v_mission.title, 'objective',v_mission.objective,
    'definitionOfDone',v_mission.definition_of_done, 'template',v_mission.template,'stepKey',v_assignment.step_key,
    'sourceContext',v_mission.source_context, 'operatingContext', public.mc_worker_context(v_mission, v_assignment.assignee),
    'title',v_assignment.title, 'instructions',v_assignment.instructions,
    'priorArtifact', coalesce(v_assignment.artifact, (select e.artifact from public.mc_mission_events e
      where e.assignment_id = v_assignment.id and e.action = 'return' order by e.id desc limit 1)),
    'reviewFeedback', (select e.note from public.mc_mission_events e
      where e.assignment_id = v_assignment.id and e.action = 'return' order by e.id desc limit 1),
    'prerequisites',v_evidence)
    || case when v_task.id is null then '{}'::jsonb else jsonb_build_object('taskAgent', jsonb_build_object(
      'runId', v_task.id, 'capability', v_capability.slug, 'title', v_capability.title,
      'department', v_capability.department, 'instructions', v_capability.instructions,
      'toolAllowlist', to_jsonb(v_capability.tool_allowlist), 'modelTier', v_capability.model_tier,
      'tokenBudget', v_task.token_budget)) end;
end;
$$;

-- 5. Billing source per attempt. The worker reports where each run is billed before it starts one. The
--    source is always recorded; a metered source on an agent that may not fall back is refused (false),
--    and the worker then ends the attempt without running it.
create function public.mc_worker_record_billing(p_key text, p_attempt uuid, p_billing_source text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_allowed boolean;
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;
  if p_billing_source is null or p_billing_source not in ('chatgpt_login', 'openai_api', 'other') then return false; end if;

  update public.mc_hermes_attempts r
  set billing_source = p_billing_source
  from public.mc_assignments a join public.mc_missions m on m.id = a.mission_id
  where r.id = p_attempt and r.assignment_id = a.id and m.owner = v_owner
    and r.status in ('leased', 'running') and (r.billing_source is null or r.billing_source = p_billing_source);
  if not found then return false; end if;

  if p_billing_source = 'openai_api' then
    select g.allow_api_fallback into v_allowed
    from public.mc_hermes_attempts r join public.mc_agents g on g.id = r.agent_id
    where r.id = p_attempt;
    if coalesce(v_allowed, false) is not true then return false; end if;
  end if;
  return true;
end;
$$;

revoke all on function public.mc_worker_record_billing(text, uuid, text) from public, anon, authenticated;
grant execute on function public.mc_worker_record_billing(text, uuid, text) to anon;

-- 6. Owner read for the Token capital section: today, the budget, why an agent is held, a daily series
--    and the month so far, per agent, plus the owner ceiling.
create function public.mc_agent_capital(p_days integer default 14) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_days integer := least(greatest(coalesce(p_days, 14), 1), 31);
  v_today date := (now() at time zone 'utc')::date;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  perform public.mc_agent_seed(v_owner);

  return jsonb_build_object(
    'day', v_today,
    'ownerCeiling', coalesce((select jsonb_build_object('dailyTokenBudget', k.daily_token_budget,
      'dailyCostBudgetUsd', k.daily_cost_budget_usd) from public.mc_worker_keys k where k.owner = v_owner),
      jsonb_build_object('dailyTokenBudget', null, 'dailyCostBudgetUsd', null)),
    'agents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'slug', g.slug, 'kind', g.kind, 'displayName', g.display_name, 'department', g.department,
        'status', g.status, 'allowApiFallback', g.allow_api_fallback,
        'dailyTokenBudget', g.daily_token_budget, 'dailyCostBudgetUsd', g.daily_cost_budget_usd,
        'today', jsonb_build_object('runs', s.runs, 'tokens', s.tokens, 'costUsd', s.cost,
          'meteredRuns', s.metered_runs),
        'blockedReason', s.blocked_reason,
        'monthTokens', coalesce((select sum(u.tokens) from public.mc_agent_usage_daily u
          where u.agent_id = g.id and u.day >= date_trunc('month', v_today)::date), 0),
        'series', (select jsonb_agg(jsonb_build_object('day', d.day, 'tokens', coalesce(u.tokens, 0),
            'runs', coalesce(u.runs, 0)) order by d.day)
          from generate_series(v_today - (v_days - 1), v_today, interval '1 day') as d(day)
          left join public.mc_agent_usage_daily u on u.agent_id = g.id and u.day = d.day::date)
      ) order by g.sort_order, g.slug)
      from public.mc_agents g join public.mc_agent_capital_state(v_owner) s on s.agent_id = g.id
      where g.owner = v_owner and g.status <> 'retired'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.mc_agent_capital(integer) from public, anon, authenticated, service_role;
grant execute on function public.mc_agent_capital(integer) to authenticated;

-- 7. Owner write for the three capital settings of one agent. Absent keys are left as they are; a null
--    budget clears it. Audited like every other registry change.
create function public.mc_agent_capital_save(p_agent uuid, p_command jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_agent public.mc_agents;
  v_tokens bigint;
  v_cost numeric;
  v_fallback boolean;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_command is null or jsonb_typeof(p_command) <> 'object'
    or exists (select 1 from jsonb_object_keys(p_command) k
      where k not in ('dailyTokenBudget', 'dailyCostBudgetUsd', 'allowApiFallback')) then
    raise exception 'Invalid capital command' using errcode = '22023';
  end if;

  select * into v_agent from public.mc_agents where id = p_agent and owner = v_owner for update;
  if not found then raise exception 'Agent not found' using errcode = 'P0002'; end if;
  if v_agent.status = 'retired' then raise exception 'A retired agent is read only' using errcode = 'MC409'; end if;

  begin
    v_tokens := case when p_command ? 'dailyTokenBudget' then (p_command ->> 'dailyTokenBudget')::bigint else v_agent.daily_token_budget end;
    v_cost := case when p_command ? 'dailyCostBudgetUsd' then (p_command ->> 'dailyCostBudgetUsd')::numeric else v_agent.daily_cost_budget_usd end;
    v_fallback := case when p_command ? 'allowApiFallback' then (p_command ->> 'allowApiFallback')::boolean else v_agent.allow_api_fallback end;
  exception when others then
    raise exception 'Invalid capital command' using errcode = '22023';
  end;
  if v_fallback is null or (v_tokens is not null and v_tokens not between 1 and 100000000000)
    or (v_cost is not null and (v_cost not between 0.000001 and 1000000 or scale(v_cost) > 6)) then
    raise exception 'Invalid capital command' using errcode = '22023';
  end if;

  update public.mc_agents
  set daily_token_budget = v_tokens, daily_cost_budget_usd = v_cost, allow_api_fallback = v_fallback,
    updated_at = clock_timestamp()
  where id = v_agent.id returning * into v_agent;

  insert into public.mc_agent_events(agent_id, owner, event, from_status, to_status, detail)
  values (v_agent.id, v_owner, 'capital_changed', v_agent.status, v_agent.status,
    jsonb_strip_nulls(jsonb_build_object('dailyTokenBudget', v_tokens, 'dailyCostBudgetUsd', v_cost,
      'allowApiFallback', v_fallback)));

  return jsonb_build_object('id', v_agent.id, 'slug', v_agent.slug, 'dailyTokenBudget', v_agent.daily_token_budget,
    'dailyCostBudgetUsd', v_agent.daily_cost_budget_usd, 'allowApiFallback', v_agent.allow_api_fallback);
end;
$$;

revoke all on function public.mc_agent_capital_save(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_agent_capital_save(uuid, jsonb) to authenticated;
