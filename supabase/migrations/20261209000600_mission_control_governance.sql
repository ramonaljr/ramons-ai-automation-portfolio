-- Mission Control Phase 7, slice S7: governance.
--
-- Four things, all owner scoped and all audited in mc_agent_events:
--   1. Violations. One function unions the four ways an agent can step outside policy: a refused tool
--      call, a failed per-agent check, a metered (OpenAI API) run on an agent that may not fall back,
--      and a budget hold. It is a function rather than a view because attempts are not readable by
--      the owner session and the budget hold comes from mc_agent_capital_state(owner).
--   2. Auto-pause. An active agent with N or more violations in the last 24 hours is moved to paused.
--      It runs from triggers on the three tables where a violation is recorded, so mc_worker_lease is
--      not replaced. N defaults to 3 and the owner can change it (mc_governance_settings).
--   3. Kill switch. One RPC pauses or resumes every agent of a kind or a department at once. A resume
--      only touches agents that the same switch paused; a manual or automatic pause is left alone.
--   4. Review cadence. Active agents carry review_due_at (30 days). Recording a review pushes the date
--      30 days out. Overdue agents are shown to the owner and are never retired by the database.
--
-- Instruction version history already exists as mc_agent_instructions (S3), so no second table is added.
-- Not applied to any live database by this change.

-- 1. Settings and kill-switch state. Owner read only; every write goes through an RPC below.
create table public.mc_governance_settings (
  owner uuid primary key references auth.users (id) on delete cascade,
  auto_pause_threshold smallint not null default 3 check (auto_pause_threshold between 1 and 50),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);

create table public.mc_governance_kill_switches (
  owner uuid not null references auth.users (id) on delete cascade,
  scope text not null check (scope in ('kind', 'department')),
  value text not null check (pg_catalog.char_length(value) between 1 and 80),
  engaged_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (owner, scope, value)
);

alter table public.mc_governance_settings enable row level security;
alter table public.mc_governance_kill_switches enable row level security;
revoke all on public.mc_governance_settings, public.mc_governance_kill_switches from public, anon, authenticated;
grant select on public.mc_governance_settings, public.mc_governance_kill_switches to authenticated;

create policy mc_governance_settings_owner_read on public.mc_governance_settings
  for select to authenticated using (owner = (select auth.uid()));
create policy mc_governance_kill_switches_owner_read on public.mc_governance_kill_switches
  for select to authenticated using (owner = (select auth.uid()));

-- 2. Review date on the agent. Set when an agent becomes active and when a review is recorded.
alter table public.mc_agents add column review_due_at timestamptz;

update public.mc_agents set review_due_at = pg_catalog.clock_timestamp() + interval '30 days'
where status = 'active' and review_due_at is null;

create function public.mc_agent_review_default() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'active' and new.review_due_at is null then
    new.review_due_at := pg_catalog.clock_timestamp() + interval '30 days';
  end if;
  return new;
end;
$$;

revoke all on function public.mc_agent_review_default() from public, anon, authenticated, service_role;

create trigger mc_agent_review_default before insert or update of status on public.mc_agents
for each row execute function public.mc_agent_review_default();

-- 3. Violations of one owner since a moment, optionally for one agent. Internal: the dashboard reads
--    them through mc_governance(), and the auto-pause counts them here, so the two cannot disagree.
create function public.mc_policy_violations(p_owner uuid, p_since timestamptz, p_agent uuid default null)
returns table (owner uuid, agent_id uuid, agent_slug text, agent_name text, kind text, at timestamptz, detail text)
language sql stable security definer set search_path = ''
as $$
  select g.owner, g.id, g.slug, g.display_name, 'tool_refused', c.created_at,
    pg_catalog.left(c.tool || ': ' || coalesce(c.detail, 'refused by the tool gate'), 300)
  from public.mc_tool_calls c
  join public.mc_agents g on g.owner = c.owner and (g.id = c.agent_id or (c.agent_id is null and g.slug = c.profile))
  where c.owner = p_owner and c.outcome = 'refused' and c.created_at >= p_since
    and (p_agent is null or g.id = p_agent)

  union all
  select e.owner, g.id, g.slug, g.display_name, 'check_failed', e.created_at,
    case when e.detail ->> 'stale' = 'true' then 'Agent check ran against an older configuration'
      else 'Agent check did not pass' end
  from public.mc_agent_events e join public.mc_agents g on g.id = e.agent_id
  where e.owner = p_owner and e.event = 'check_failed' and e.created_at >= p_since
    and (p_agent is null or g.id = p_agent)

  union all
  select g.owner, g.id, g.slug, g.display_name, 'api_fallback', coalesce(r.finished_at, r.started_at),
    'Run billed on the OpenAI API while the API fallback is off'
  from public.mc_hermes_attempts r join public.mc_agents g on g.id = r.agent_id
  where g.owner = p_owner and r.billing_source = 'openai_api' and not g.allow_api_fallback
    and coalesce(r.finished_at, r.started_at) >= p_since
    and (p_agent is null or g.id = p_agent)

  union all
  -- A budget hold is a state, not an event: it is reported as of now while it lasts. The third hold,
  -- fallback_blocked, is the metered run reported above, so it is not counted twice.
  select p_owner, s.agent_id, s.slug, g.display_name, 'budget_breach', pg_catalog.clock_timestamp(),
    case s.blocked_reason
      when 'budget_reached' then 'Daily budget reached'
      else 'Usage was not reported, so the budget cannot be checked' end
  from public.mc_agent_capital_state(p_owner) s join public.mc_agents g on g.id = s.agent_id
  where s.blocked_reason in ('budget_reached', 'usage_unknown') and (p_agent is null or s.agent_id = p_agent)
$$;

revoke all on function public.mc_policy_violations(uuid, timestamptz, uuid) from public, anon, authenticated, service_role;

-- 4. Auto-pause. Called by the triggers below after a violation is recorded. It pauses an active agent
--    that has reached the owner's threshold in the last 24 hours and writes the audit row, with the
--    actor "governance" in its detail. It is the same state change mc_agent_transition makes
--    (active to paused), done here because that function needs an owner session.
create function public.mc_governance_enforce(p_agent uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_agent public.mc_agents;
  v_threshold integer;
  v_count integer;
  v_kinds jsonb;
begin
  if p_agent is null then return; end if;

  select g.* into v_agent from public.mc_agents g where g.id = p_agent;
  if not found or v_agent.status <> 'active' then return; end if;

  select coalesce((select s.auto_pause_threshold from public.mc_governance_settings s where s.owner = v_agent.owner), 3)
  into v_threshold;

  select count(*), coalesce(pg_catalog.jsonb_agg(distinct v.kind), '[]'::jsonb) into v_count, v_kinds
  from public.mc_policy_violations(v_agent.owner, pg_catalog.clock_timestamp() - interval '24 hours', v_agent.id) v;
  if v_count < v_threshold then return; end if;

  -- Re-read under the row lock: another violation or the owner may have changed the status.
  select g.* into v_agent from public.mc_agents g where g.id = p_agent for update;
  if v_agent.status <> 'active' then return; end if;

  update public.mc_agents set status = 'paused', updated_at = pg_catalog.clock_timestamp() where id = v_agent.id;
  insert into public.mc_agent_events(agent_id, owner, event, from_status, to_status, detail)
  values (v_agent.id, v_agent.owner, 'status_change', 'active', 'paused',
    pg_catalog.jsonb_build_object('actor', 'governance', 'reason', 'auto_pause',
      'violations', v_count, 'threshold', v_threshold, 'kinds', v_kinds));
end;
$$;

revoke all on function public.mc_governance_enforce(uuid) from public, anon, authenticated, service_role;

create function public.mc_governance_tool_call_trigger() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.mc_governance_enforce(coalesce(new.agent_id,
    (select g.id from public.mc_agents g where g.owner = new.owner and g.slug = new.profile)));
  return null;
end;
$$;

create function public.mc_governance_attempt_trigger() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.mc_governance_enforce(new.agent_id);
  return null;
end;
$$;

create function public.mc_governance_event_trigger() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.mc_governance_enforce(new.agent_id);
  return null;
end;
$$;

revoke all on function public.mc_governance_tool_call_trigger(), public.mc_governance_attempt_trigger(),
  public.mc_governance_event_trigger() from public, anon, authenticated, service_role;

-- The stamp trigger on mc_tool_calls runs before insert, so agent_id is set by the time these fire.
create trigger mc_governance_tool_call after insert on public.mc_tool_calls
for each row when (new.outcome = 'refused') execute function public.mc_governance_tool_call_trigger();
create trigger mc_governance_attempt after insert or update of billing_source on public.mc_hermes_attempts
for each row when (new.billing_source = 'openai_api') execute function public.mc_governance_attempt_trigger();
create trigger mc_governance_check after insert on public.mc_agent_events
for each row when (new.event = 'check_failed') execute function public.mc_governance_event_trigger();

-- 5. Owner setting: the auto-pause threshold.
create function public.mc_governance_settings_save(p_threshold integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_threshold is null or p_threshold not between 1 and 50 then
    raise exception 'Invalid threshold' using errcode = '22023';
  end if;

  insert into public.mc_governance_settings(owner, auto_pause_threshold) values (v_owner, p_threshold)
  on conflict (owner) do update set auto_pause_threshold = excluded.auto_pause_threshold,
    updated_at = pg_catalog.clock_timestamp();

  return pg_catalog.jsonb_build_object('autoPauseThreshold', p_threshold);
end;
$$;

-- 6. Kill switch. Scope is 'kind' (worker, task, specialist) or 'department'. Pausing moves every
--    active agent in scope to paused; resuming moves back only the agents this switch paused. One
--    audit row per agent, with the actor "kill_switch".
create function public.mc_governance_kill_switch(p_scope text, p_value text, p_paused boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_value text := pg_catalog.btrim(p_value);
  v_row record;
  v_affected integer := 0;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_scope is null or p_scope not in ('kind', 'department') or p_paused is null
    or v_value is null or pg_catalog.char_length(v_value) not between 1 and 80
    or (p_scope = 'kind' and v_value not in ('worker', 'task', 'specialist')) then
    raise exception 'Invalid kill switch' using errcode = '22023';
  end if;
  if not exists (select 1 from public.mc_agents g where g.owner = v_owner
    and ((p_scope = 'kind' and g.kind = v_value) or (p_scope = 'department' and g.department = v_value))) then
    raise exception 'No agents match this scope' using errcode = 'P0002';
  end if;

  -- Same lock order as retiring: the owner's worker-key row, then the agents.
  perform 1 from public.mc_worker_keys k where k.owner = v_owner for update;

  for v_row in
    select g.id, g.status from public.mc_agents g
    where g.owner = v_owner
      and ((p_scope = 'kind' and g.kind = v_value) or (p_scope = 'department' and g.department = v_value))
      and ((p_paused and g.status = 'active')
        or (not p_paused and g.status = 'paused' and exists (
          select 1 from public.mc_agent_events e
          where e.id = (select max(e2.id) from public.mc_agent_events e2
            where e2.agent_id = g.id and e2.event = 'status_change' and e2.to_status = 'paused')
            and e.detail ->> 'actor' = 'kill_switch' and e.detail ->> 'scope' = p_scope and e.detail ->> 'value' = v_value)))
    order by g.id for update of g
  loop
    update public.mc_agents set status = case when p_paused then 'paused' else 'active' end,
      updated_at = pg_catalog.clock_timestamp() where id = v_row.id;
    insert into public.mc_agent_events(agent_id, owner, event, from_status, to_status, detail)
    values (v_row.id, v_owner, 'status_change', v_row.status, case when p_paused then 'paused' else 'active' end,
      pg_catalog.jsonb_build_object('actor', 'kill_switch', 'scope', p_scope, 'value', v_value,
        'action', case when p_paused then 'pause' else 'resume' end));
    v_affected := v_affected + 1;
  end loop;

  if p_paused then
    insert into public.mc_governance_kill_switches(owner, scope, value) values (v_owner, p_scope, v_value)
    on conflict (owner, scope, value) do nothing;
  else
    delete from public.mc_governance_kill_switches where owner = v_owner and scope = p_scope and value = v_value;
  end if;

  return pg_catalog.jsonb_build_object('scope', p_scope, 'value', v_value, 'paused', p_paused, 'affected', v_affected);
end;
$$;

-- 7. Review. Records that the owner looked at an agent and pushes its next review 30 days out.
create function public.mc_agent_review(p_agent uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_agent public.mc_agents;
  v_note text := nullif(pg_catalog.btrim(p_note), '');
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_agent is null or (v_note is not null and pg_catalog.char_length(v_note) > 500) then
    raise exception 'Invalid review' using errcode = '22023';
  end if;

  select g.* into v_agent from public.mc_agents g where g.id = p_agent and g.owner = v_owner for update;
  if not found then raise exception 'Agent not found' using errcode = 'P0002'; end if;
  if v_agent.status not in ('active', 'paused') then
    raise exception 'Only an active or paused agent is reviewed' using errcode = 'MC409';
  end if;

  update public.mc_agents set review_due_at = pg_catalog.clock_timestamp() + interval '30 days',
    updated_at = pg_catalog.clock_timestamp()
  where id = v_agent.id returning * into v_agent;

  insert into public.mc_agent_events(agent_id, owner, event, from_status, to_status, detail)
  values (v_agent.id, v_owner, 'reviewed', v_agent.status, v_agent.status,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('actor', 'owner', 'note', v_note,
      'nextReviewAt', v_agent.review_due_at)));

  return pg_catalog.jsonb_build_object('id', v_agent.id, 'slug', v_agent.slug, 'reviewDueAt', v_agent.review_due_at);
end;
$$;

-- 8. Owner read for the Governance section: settings, the last seven days of violations, the policy
--    matrix, reviews that are due within a week or overdue, and the kill switches that are engaged.
create function public.mc_governance() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  perform public.mc_agent_seed(v_owner);

  return pg_catalog.jsonb_build_object(
    'settings', pg_catalog.jsonb_build_object('autoPauseThreshold',
      coalesce((select s.auto_pause_threshold from public.mc_governance_settings s where s.owner = v_owner), 3)),
    'violations', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('agentId', v.agent_id, 'agentSlug', v.agent_slug,
        'agentName', v.agent_name, 'kind', v.kind, 'at', v.at, 'detail', v.detail) order by v.at desc)
      from (select * from public.mc_policy_violations(v_owner, v_now - interval '7 days') order by at desc limit 100) v
    ), '[]'::jsonb),
    'policyMatrix', pg_catalog.jsonb_build_object(
      'tools', to_jsonb(array['crm_lookup', 'drive_search', 'drive_read', 'clickup_task_read', 'sheet_read', 'web_fetch',
        'gmail_create_draft', 'sandbox_sheet_append', 'sandbox_doc_create', 'clickup_comment']::text[]),
      'agents', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id', g.id, 'slug', g.slug, 'displayName', g.display_name, 'kind', g.kind, 'department', g.department,
          'status', g.status, 'toolPolicy', g.tool_policy, 'toolAllowlist', to_jsonb(g.tool_allowlist),
          'violations24h', (select count(*) from public.mc_policy_violations(v_owner, v_now - interval '24 hours', g.id)))
          order by g.sort_order, g.slug)
        from public.mc_agents g where g.owner = v_owner and g.status <> 'retired'
      ), '[]'::jsonb)),
    'pendingReviews', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', g.id, 'slug', g.slug, 'displayName', g.display_name,
        'department', g.department, 'status', g.status, 'reviewDueAt', g.review_due_at,
        'overdue', g.review_due_at < v_now) order by g.review_due_at, g.slug)
      from public.mc_agents g
      where g.owner = v_owner and g.status in ('active', 'paused') and g.review_due_at <= v_now + interval '7 days'
    ), '[]'::jsonb),
    'killSwitches', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('scope', k.scope, 'value', k.value, 'engagedAt', k.engaged_at)
        order by k.scope, k.value)
      from public.mc_governance_kill_switches k where k.owner = v_owner
    ), '[]'::jsonb),
    'options', pg_catalog.jsonb_build_object(
      'kinds', to_jsonb(array['worker', 'task', 'specialist']::text[]),
      'departments', coalesce((select pg_catalog.jsonb_agg(d order by d)
        from (select distinct g.department d from public.mc_agents g where g.owner = v_owner and g.status <> 'retired') x), '[]'::jsonb))
  );
end;
$$;

revoke all on function public.mc_governance_settings_save(integer), public.mc_governance_kill_switch(text, text, boolean),
  public.mc_agent_review(uuid, text), public.mc_governance() from public, anon, authenticated, service_role;
grant execute on function public.mc_governance_settings_save(integer), public.mc_governance_kill_switch(text, text, boolean),
  public.mc_agent_review(uuid, text), public.mc_governance() to authenticated;
