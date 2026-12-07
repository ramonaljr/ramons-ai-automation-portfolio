-- Mission Control Phase 7, slice S1: the agent roster becomes data.
--
-- A pure refactor. The ten specialists that were hard-coded in the lease, snapshot, library, swarm and
-- reassign functions are seeded into public.mc_agents for every owner, and those functions now read
-- the registry. With the ten seed rows the behaviour is unchanged. Registry writes are owner-session
-- RPCs only (added in S2); the worker credential can read the roster and can never change it.
--
-- Not applied to any live database by this change.

-- 1. Registry and its audit log.
create table public.mc_agents (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and pg_catalog.char_length(slug) <= 40),
  -- Nash and Miku are Ramon's persistent worker agents; the other eight are fixed specialists.
  -- 'task' is reserved for the generic task-agent pool added in a later slice.
  kind text not null check (kind in ('worker', 'task', 'specialist')),
  display_name text not null check (pg_catalog.char_length(display_name) between 1 and 80),
  department text not null check (pg_catalog.char_length(department) between 1 and 80),
  -- Full Hermes profile name. Never the unprefixed chat profiles (default, nash).
  hermes_profile text not null check (hermes_profile like 'mc-%' and pg_catalog.char_length(hermes_profile) <= 60),
  model_tier text not null default 'reasoning' check (model_tier in ('fast', 'reasoning')),
  tool_policy text not null default 'inference_only'
    check (tool_policy in ('inference_only', 'read_only_tools', 'read_safe_write')),
  -- A subset of the ten approved tools. The list is a constant, not something an admin can widen.
  tool_allowlist text[] not null default '{}'::text[] check (tool_allowlist <@ array[
    'crm_lookup', 'drive_search', 'drive_read', 'clickup_task_read', 'sheet_read', 'web_fetch',
    'gmail_create_draft', 'sandbox_sheet_append', 'sandbox_doc_create', 'clickup_comment'
  ]::text[]),
  daily_token_budget bigint check (daily_token_budget > 0),
  daily_cost_budget_usd numeric check (daily_cost_budget_usd > 0),
  max_concurrent smallint not null default 1 check (max_concurrent between 1 and 3),
  allow_api_fallback boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'onboarding', 'active', 'paused', 'retired')),
  check_result jsonb check (check_result is null or pg_catalog.pg_column_size(check_result) <= 4000),
  sort_order integer not null default 100,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  unique (owner, slug),
  unique (owner, hermes_profile)
);

create table public.mc_agent_events (
  id bigint generated always as identity primary key,
  agent_id uuid not null references public.mc_agents (id) on delete cascade,
  owner uuid not null references auth.users (id) on delete cascade,
  event text not null check (pg_catalog.char_length(event) between 1 and 60),
  from_status text,
  to_status text,
  detail jsonb not null default '{}'::jsonb check (pg_catalog.pg_column_size(detail) <= 2000),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index mc_agent_events_agent_idx on public.mc_agent_events (agent_id, id desc);

alter table public.mc_agents enable row level security;
alter table public.mc_agent_events enable row level security;
revoke all on public.mc_agents, public.mc_agent_events from public, anon, authenticated;
grant select on public.mc_agents, public.mc_agent_events to authenticated;

-- Owner read only. There is no insert, update or delete policy and no write grant: every change
-- goes through a security definer RPC that checks the owner session.
create policy mc_agents_owner_read on public.mc_agents
  for select to authenticated using (owner = (select auth.uid()));
create policy mc_agent_events_owner_read on public.mc_agent_events
  for select to authenticated using (owner = (select auth.uid()));

-- 2. Seed the ten existing agents for an owner. Idempotent: an owner who already has any registry
--    row (including a retired one) is left alone, so a retirement is never undone.
create function public.mc_agent_seed(p_owner uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.mc_agents where owner = p_owner) then return; end if;

  with seed as (
    insert into public.mc_agents (owner, slug, kind, display_name, department, hermes_profile, status, sort_order)
    select p_owner, s.slug, s.kind, s.display_name, s.department, 'mc-' || s.slug, 'active', s.sort_order
    from (values
      ('nash', 'worker', 'Nash', 'Chief of Staff', 10),
      ('miku', 'worker', 'Miku', 'Executive Office', 20),
      ('sales-revenue-ops', 'specialist', 'Sales & Revenue Ops', 'Sales & Revenue Ops', 30),
      ('delivery-client-ops', 'specialist', 'Delivery & Client Ops', 'Delivery & Client Operations', 40),
      ('finance-back-office', 'specialist', 'Finance & Back Office', 'Finance & Back Office', 50),
      ('marketing', 'specialist', 'Marketing', 'Marketing', 60),
      ('client-success', 'specialist', 'Client Success', 'Client Success', 70),
      ('engineering-data', 'specialist', 'Engineering & Data', 'Engineering & Data', 80),
      ('qa', 'specialist', 'QA', 'Quality Assurance', 90),
      ('operations', 'specialist', 'Operations', 'Operations', 100)
    ) as s (slug, kind, display_name, department, sort_order)
    on conflict do nothing
    returning id, owner
  )
  insert into public.mc_agent_events (agent_id, owner, event, from_status, to_status, detail)
  select id, owner, 'seeded', null, 'active', '{"source":"migration"}'::jsonb from seed;
end;
$$;

revoke all on function public.mc_agent_seed(uuid) from public, anon, authenticated, service_role;

-- Every owner has the roster from the moment the account exists.
create function public.mc_agent_seed_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Never block a sign-up: mc_agent_roster() seeds a missing roster on first read.
  begin
    perform public.mc_agent_seed(new.id);
  exception when others then
    raise warning 'mc_agent_seed failed for new user: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.mc_agent_seed_new_user() from public, anon, authenticated, service_role;

create trigger mc_agent_seed_new_user after insert on auth.users
for each row execute function public.mc_agent_seed_new_user();

do $backfill$
declare v_owner uuid;
begin
  for v_owner in select id from auth.users loop
    perform public.mc_agent_seed(v_owner);
  end loop;
end;
$backfill$;

-- 3. Nullable agent_id next to the text assignee/profile, which stay for compatibility.
alter table public.mc_assignments add column agent_id uuid references public.mc_agents (id) on delete set null;
alter table public.mc_hermes_attempts add column agent_id uuid references public.mc_agents (id) on delete set null;
alter table public.mc_tool_calls add column agent_id uuid references public.mc_agents (id) on delete set null;

create index mc_assignments_agent_idx on public.mc_assignments (agent_id) where agent_id is not null;
create index mc_hermes_attempts_agent_idx on public.mc_hermes_attempts (agent_id) where agent_id is not null;
create index mc_tool_calls_agent_idx on public.mc_tool_calls (agent_id) where agent_id is not null;

update public.mc_assignments a set agent_id = g.id
from public.mc_missions m, public.mc_agents g
where m.id = a.mission_id and g.owner = m.owner and g.slug = a.assignee;

update public.mc_hermes_attempts r set agent_id = g.id
from public.mc_assignments a, public.mc_missions m, public.mc_agents g
where a.id = r.assignment_id and m.id = a.mission_id and g.owner = m.owner and g.slug = r.profile;

update public.mc_tool_calls c set agent_id = g.id
from public.mc_agents g where g.owner = c.owner and g.slug = c.profile;

-- New rows (and a reassigned assignee) are stamped from the registry. A name the registry does not
-- know leaves agent_id null; the lease and validation functions below are what enforce the roster.
create function public.mc_agent_stamp_assignment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.agent_id is not null then return new; end if;
  select g.id into new.agent_id
  from public.mc_missions m join public.mc_agents g on g.owner = m.owner and g.slug = new.assignee
  where m.id = new.mission_id;
  return new;
end;
$$;

create function public.mc_agent_stamp_attempt() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.agent_id is not null then return new; end if;
  select g.id into new.agent_id
  from public.mc_assignments a join public.mc_missions m on m.id = a.mission_id
  join public.mc_agents g on g.owner = m.owner and g.slug = new.profile
  where a.id = new.assignment_id;
  return new;
end;
$$;

create function public.mc_agent_stamp_tool_call() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.agent_id is not null then return new; end if;
  select g.id into new.agent_id from public.mc_agents g where g.owner = new.owner and g.slug = new.profile;
  return new;
end;
$$;

revoke all on function public.mc_agent_stamp_assignment(), public.mc_agent_stamp_attempt(),
  public.mc_agent_stamp_tool_call() from public, anon, authenticated, service_role;

create trigger mc_agent_stamp_assignment before insert or update of assignee on public.mc_assignments
for each row execute function public.mc_agent_stamp_assignment();
create trigger mc_agent_stamp_attempt before insert on public.mc_hermes_attempts
for each row execute function public.mc_agent_stamp_attempt();
create trigger mc_agent_stamp_tool_call before insert on public.mc_tool_calls
for each row execute function public.mc_agent_stamp_tool_call();

-- 4. Roster reads. The owner sees the whole roster; the worker sees only what it needs to know
--    which profiles to inspect and lease from, and has no registry write path at all.
create function public.mc_agent_roster() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  perform public.mc_agent_seed(v_owner);

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', g.id, 'slug', g.slug, 'kind', g.kind, 'displayName', g.display_name,
      'department', g.department, 'hermesProfile', g.hermes_profile, 'modelTier', g.model_tier,
      'toolPolicy', g.tool_policy, 'toolAllowlist', g.tool_allowlist,
      'dailyTokenBudget', g.daily_token_budget, 'dailyCostBudgetUsd', g.daily_cost_budget_usd,
      'maxConcurrent', g.max_concurrent, 'allowApiFallback', g.allow_api_fallback,
      'status', g.status, 'checkResult', g.check_result,
      'createdAt', g.created_at, 'updatedAt', g.updated_at
    ) order by g.sort_order, g.slug)
    from public.mc_agents g where g.owner = v_owner
  ), '[]'::jsonb);
end;
$$;

create function public.mc_worker_agent_roster(p_key text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'slug', g.slug, 'kind', g.kind, 'displayName', g.display_name, 'department', g.department,
      'hermesProfile', g.hermes_profile, 'toolPolicy', g.tool_policy,
      'allowApiFallback', g.allow_api_fallback, 'status', g.status
    ) order by g.sort_order, g.slug)
    from public.mc_agents g where g.owner = v_owner and g.status <> 'retired'
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mc_agent_roster() from public, anon, authenticated, service_role;
grant execute on function public.mc_agent_roster() to authenticated;
revoke all on function public.mc_worker_agent_roster(text) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_agent_roster(text) to anon;

-- 5. Registry lookups used by the refactored functions below.
create function public.mc_agent_department(p_owner uuid, p_slug text) returns text
language sql stable security definer set search_path = ''
as $$
  select g.department from public.mc_agents g
  where g.owner = p_owner and g.slug = p_slug and g.status <> 'retired'
$$;

revoke all on function public.mc_agent_department(uuid, text) from public, anon, authenticated, service_role;

-- Planning and consults may name specialists only (Nash and Miku are never plan or consult targets).
-- The owner comes from the session when there is one; the worker path has none and the roster is
-- the same single-owner set.
create or replace function public.mc_plan_department(p_profile text) returns text
language sql stable security definer set search_path = ''
as $$
  select g.department from public.mc_agents g
  where g.slug = p_profile and g.kind = 'specialist' and g.status <> 'retired'
    and g.owner = coalesce(auth.uid(), g.owner)
  order by g.created_at, g.id limit 1
$$;

-- 6. Functions that carried the literal list of ten, now reading the registry. Bodies are otherwise
--    identical to their previous definitions.

-- mc_worker_lease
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

  if p_allow_reviews is true then
    v_evidence := public.mc_worker_lease_review(v_owner, p_profile_status);
    if v_evidence is not null then return v_evidence; end if;
  end if;

  select m.* into v_mission from public.mc_missions m where m.owner = v_owner and m.lifecycle = 'active' and exists (
    select 1 from public.mc_assignments a
    where a.mission_id = m.id and a.execution_mode = 'worker' and a.status in ('ready', 'returned')
      and exists (select 1 from public.mc_agents g
        where g.owner = v_owner and g.slug = a.assignee and g.status = 'active')
      and p_profile_status ->> a.assignee = 'ready'
      and not exists (
        select 1 from public.mc_assignment_dependencies d
        join public.mc_assignments parent on parent.id = d.prerequisite_id
        where d.assignment_id = a.id and parent.status <> 'accepted'
      )
      and not exists (
        select 1 from public.mc_hermes_attempts r
        join public.mc_assignments a2 on a2.id = r.assignment_id
        join public.mc_missions m2 on m2.id = a2.mission_id
        where m2.owner = v_owner and r.profile = a.assignee and r.status in ('leased', 'running')
      )
  ) order by case m.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
    m.due_at nulls last, m.created_at, m.id limit 1 for update of m skip locked;
  if not found then return null; end if;

  select a.* into v_assignment from public.mc_assignments a
  where a.mission_id = v_mission.id and a.execution_mode = 'worker' and a.status in ('ready', 'returned')
    and exists (select 1 from public.mc_agents g
      where g.owner = v_owner and g.slug = a.assignee and g.status = 'active')
      and p_profile_status ->> a.assignee = 'ready'
    and not exists (
      select 1 from public.mc_assignment_dependencies d
      join public.mc_assignments parent on parent.id = d.prerequisite_id
      where d.assignment_id = a.id and parent.status <> 'accepted'
    )
    and not exists (
      select 1 from public.mc_hermes_attempts r
      join public.mc_assignments a2 on a2.id = r.assignment_id
      join public.mc_missions m2 on m2.id = a2.mission_id
      where m2.owner = v_owner and r.profile = a.assignee and r.status in ('leased', 'running')
    )
  order by a.due_at nulls last, a.position, a.id limit 1 for update of a;
  if not found then return null; end if;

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

  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status)
  values (v_assignment.id, v_assignment.version, v_assignment.assignee,
    clock_timestamp() + interval '5 minutes', 'leased') returning * into v_attempt;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_assignment.id, 'hermes_leased', v_assignment.assignee,
    'Worker reserved this assignment for Hermes.');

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
    'prerequisites',v_evidence);
end;
$$;

-- mc_hermes_runtime_snapshot
create or replace function public.mc_hermes_runtime_snapshot() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'dispatchPaused', k.dispatch_paused,
    'maxConcurrent', k.max_concurrent,
    'dailyTokenBudget', k.daily_token_budget,
    'dailyCostBudgetUsd', k.daily_cost_budget_usd,
    'lastPollAt', greatest(k.last_poll, (
      select max(r.last_run_check_at) from public.mc_hermes_attempts r
      join public.mc_assignments a on a.id = r.assignment_id
      join public.mc_missions m on m.id = a.mission_id
      where m.owner = k.owner
    )),
    'profiles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'profile', profile.name,
        'lastCheck', k.profile_status ->> profile.name,
        'active', coalesce((
          select jsonb_agg(jsonb_build_object(
            'missionId', m.id,
            'assignmentId', a.id,
            'purpose', r.purpose,
            'startedAt', r.started_at,
            'leaseUntil', r.lease_until,
            'runId', r.run_id,
            'status', r.status,
            'errorCode', r.error_code,
            'modelServed', r.model_served
          ) order by r.started_at desc)
          from public.mc_hermes_attempts r
          join public.mc_assignments a on a.id = r.assignment_id
          join public.mc_missions m on m.id = a.mission_id
          where m.owner = k.owner and r.profile = profile.name and r.status in ('leased', 'running')
            and r.lease_until > now() and r.assignment_version = a.version and m.lifecycle = 'active'
        ), '[]'::jsonb),
        'latest', (
          select jsonb_build_object(
            'missionId', m.id,
            'assignmentId', a.id,
            'purpose', r.purpose,
            'startedAt', r.started_at,
            'leaseUntil', r.lease_until,
            'runId', r.run_id,
            'finishedAt', r.finished_at,
            'usage', r.usage,
            'errorCode', r.error_code,
            'modelServed', r.model_served,
            'status', case
              when r.status in ('leased', 'running') and r.lease_until <= now() then 'expired'
              when r.status in ('leased', 'running') and r.assignment_version <> a.version then 'superseded'
              else r.status end
          )
          from public.mc_hermes_attempts r
          join public.mc_assignments a on a.id = r.assignment_id
          join public.mc_missions m on m.id = a.mission_id
          where m.owner = k.owner and r.profile = profile.name
          order by r.started_at desc limit 1
        )
      ) order by profile.name)
      from (select g.slug as name from public.mc_agents g
        where g.owner = k.owner and g.status <> 'retired') as profile
    ), '[]'::jsonb)
  )
  from public.mc_worker_keys k where k.owner = auth.uid()
$$;

-- mc_library_apply
create or replace function public.mc_library_apply(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_action text := p_command->>'action';
  v_id uuid;
  v_scope uuid;
  v_current integer;
  v_source integer;
  v_title text;
  v_kind text;
  v_content text;
  v_departments text[] := '{}'::text[];
  v_has_departments boolean := p_command ? 'departments';
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  if v_has_departments then
    if pg_catalog.jsonb_typeof(p_command->'departments') is distinct from 'array'
      or pg_catalog.jsonb_array_length(p_command->'departments') > 10 then
      raise exception 'Invalid departments' using errcode = '22023';
    end if;
    if exists (
      select 1 from pg_catalog.jsonb_array_elements(p_command->'departments') d
      where pg_catalog.jsonb_typeof(d) is distinct from 'string'
        or not exists (select 1 from public.mc_agents g
          where g.owner = v_owner and g.slug = (d #>> '{}') and g.status <> 'retired')
    ) then
      raise exception 'Invalid departments' using errcode = '22023';
    end if;
    select coalesce(pg_catalog.array_agg(distinct (d #>> '{}')), '{}'::text[])
    into v_departments
    from pg_catalog.jsonb_array_elements(p_command->'departments') d;
  end if;

  if v_action = 'create' then
    v_scope := nullif(p_command->>'engagementId', '')::uuid;
    if v_scope is not null then
      perform 1 from public.engagements where id = v_scope and owner = v_owner for key share;
      if not found then raise exception 'Engagement not found' using errcode = 'P0002'; end if;
    end if;
    v_title := pg_catalog.btrim(p_command->>'title');
    v_kind := p_command->>'kind';
    v_content := pg_catalog.btrim(p_command->>'content');
    if coalesce(pg_catalog.char_length(v_title), 0) not between 1 and 200
      or v_kind not in ('sop', 'artifact')
      or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 16000 then
      raise exception 'Invalid content' using errcode = '22023';
    end if;
    insert into public.mc_library_items(owner, engagement_id, departments)
    values(v_owner, v_scope, v_departments) returning id into v_id;
    insert into public.mc_library_versions(item_id, version, title, kind, content)
    values(v_id, 1, v_title, v_kind, v_content);
  elsif v_action in ('save', 'restore') then
    v_id := (p_command->>'id')::uuid;
    select current_version into v_current from public.mc_library_items where id = v_id and owner = v_owner for update;
    if not found then raise exception 'Item not found' using errcode = 'P0002'; end if;
    if v_current <> (p_command->>'expectedVersion')::integer then raise exception 'Version conflict' using errcode = 'MC409'; end if;
    if v_action = 'restore' then
      v_source := (p_command->>'version')::integer;
      select title, kind, content into v_title, v_kind, v_content
      from public.mc_library_versions where item_id = v_id and version = v_source;
      if not found then raise exception 'Version not found' using errcode = 'P0002'; end if;
    else
      v_title := pg_catalog.btrim(p_command->>'title');
      v_kind := p_command->>'kind';
      v_content := pg_catalog.btrim(p_command->>'content');
      if coalesce(pg_catalog.char_length(v_title), 0) not between 1 and 200
        or v_kind not in ('sop', 'artifact')
        or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 16000 then
        raise exception 'Invalid content' using errcode = '22023';
      end if;
    end if;
    insert into public.mc_library_versions(item_id, version, title, kind, content)
    values(v_id, v_current + 1, v_title, v_kind, v_content);
    update public.mc_library_items
    set current_version = v_current + 1,
      departments = case when v_action = 'save' and v_has_departments then v_departments else departments end,
      updated_at = pg_catalog.now()
    where id = v_id;
  else
    raise exception 'Invalid command' using errcode = '22023';
  end if;
  return public.mc_library_snapshot();
end $$;

-- mc_publish_assignment_library_entry
create or replace function public.mc_publish_assignment_library_entry(
  p_mission public.mc_missions,
  p_assignment public.mc_assignments,
  p_actor text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry jsonb := p_assignment.proposed_library_entry;
  v_title text;
  v_kind text;
  v_content text;
  v_departments text[] := '{}'::text[];
  v_item_id uuid;
begin
  if v_entry is null or pg_catalog.jsonb_typeof(v_entry) is distinct from 'object' then
    return null;
  end if;

  v_title := nullif(pg_catalog.btrim(v_entry ->> 'title'), '');
  v_kind := v_entry ->> 'kind';
  v_content := nullif(pg_catalog.btrim(v_entry ->> 'content'), '');

  if v_title is null or pg_catalog.char_length(v_title) not between 1 and 200
    or v_kind not in ('sop', 'artifact')
    or v_content is null or pg_catalog.char_length(v_content) not between 1 and 16000 then
    return null;
  end if;

  if exists (select 1 from public.mc_agents g
    where g.owner = p_mission.owner and g.slug = p_assignment.assignee and g.status <> 'retired') then
    v_departments := array[p_assignment.assignee];
  end if;

  insert into public.mc_library_items (owner, engagement_id, departments)
  values (p_mission.owner, p_mission.engagement_id, v_departments)
  returning id into v_item_id;

  insert into public.mc_library_versions (item_id, version, title, kind, content)
  values (v_item_id, 1, v_title, v_kind, v_content);

  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note, artifact)
  values (
    p_mission.id,
    p_assignment.id,
    'library_published',
    coalesce(nullif(p_actor, ''), 'owner'),
    pg_catalog.format('Published %s "%s" to the Knowledge Library.', v_kind, v_title),
    pg_catalog.jsonb_build_object('kind', 'record', 'reference', v_item_id::text, 'summary', v_title)
  );

  return v_item_id;
end;
$$;

-- mc_build_swarm_steps
create or replace function public.mc_build_swarm_steps(p_swarm_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topology text;
  v_team_json jsonb;
  v_caps_json jsonb;
  v_caps_note text := '';
  v_steps jsonb := '[]'::jsonb;
  v_dep_keys jsonb := '[]'::jsonb;
  v_member text;
  v_seen_members text[] := '{}'::text[];
  v_department text;
  v_idx integer := 0;
  v_step_key text;
  v_requires jsonb;
begin
  if pg_catalog.jsonb_typeof(p_swarm_config) is distinct from 'object'
    or p_swarm_config - array['topology', 'team', 'capabilities'] <> '{}'::jsonb then
    raise exception using errcode = '22023', message = 'Invalid swarm configuration';
  end if;

  v_topology := p_swarm_config ->> 'topology';
  if v_topology is null or v_topology not in ('hierarchical', 'pipeline', 'star', 'mesh') then
    raise exception using errcode = '22023', message = 'Invalid swarm topology';
  end if;

  v_team_json := p_swarm_config -> 'team';
  if pg_catalog.jsonb_typeof(v_team_json) is distinct from 'array'
    or pg_catalog.jsonb_array_length(v_team_json) not between 1 and 8
    or exists (
      select 1 from pg_catalog.jsonb_array_elements(v_team_json) elem
      where pg_catalog.jsonb_typeof(elem) is distinct from 'string'
        or not exists (select 1 from public.mc_agents g
          where g.owner = auth.uid() and g.slug = (elem #>> '{}') and g.status <> 'retired')
    ) then
    raise exception using errcode = '22023', message = 'Invalid swarm team';
  end if;

  if p_swarm_config ? 'capabilities' and p_swarm_config -> 'capabilities' <> 'null'::jsonb then
    v_caps_json := p_swarm_config -> 'capabilities';
    if pg_catalog.jsonb_typeof(v_caps_json) is distinct from 'array'
      or pg_catalog.jsonb_array_length(v_caps_json) > 8
      or exists (
        select 1 from pg_catalog.jsonb_array_elements(v_caps_json) cap
        where pg_catalog.jsonb_typeof(cap) is distinct from 'string'
          or pg_catalog.char_length(pg_catalog.btrim(cap #>> '{}')) not between 1 and 120
          or (cap #>> '{}') ~ '[[:cntrl:]]'
      ) then
      raise exception using errcode = '22023', message = 'Invalid swarm capabilities';
    end if;

    select coalesce(pg_catalog.string_agg(pg_catalog.btrim(cap #>> '{}'), ', '), '')
    into v_caps_note
    from pg_catalog.jsonb_array_elements(v_caps_json) cap;
    if v_caps_note <> '' then
      v_caps_note := ' Capabilities: ' || v_caps_note || '.';
    end if;
  end if;

  if v_topology = 'hierarchical' then
    v_steps := v_steps || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'key', 'swarm_plan',
      'department', 'Chief of Staff',
      'assignee', 'nash',
      'mode', 'worker',
      'title', 'Plan and coordinate swarm execution',
      'instructions', 'Decompose the mission objective, align dependencies, and coordinate the assigned specialist team.' || v_caps_note,
      'requires', '[]'::jsonb
    ));
  end if;

  for v_member in
    select elem #>> '{}' from pg_catalog.jsonb_array_elements(v_team_json) elem
  loop
    if v_member = any (v_seen_members) then
      continue;
    end if;
    v_seen_members := pg_catalog.array_append(v_seen_members, v_member);

    if v_topology = 'hierarchical' and v_member = 'nash' then
      continue;
    end if;

    v_idx := v_idx + 1;
    v_step_key := 'swarm_' || v_idx;
    v_department := public.mc_agent_department(auth.uid(), v_member);

    v_requires := case
      when v_topology = 'pipeline' and v_idx > 1 then pg_catalog.jsonb_build_array('swarm_' || (v_idx - 1))
      when v_topology = 'hierarchical' then '["swarm_plan"]'::jsonb
      else '[]'::jsonb
    end;

    v_steps := v_steps || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'key', v_step_key,
      'department', v_department,
      'assignee', v_member,
      'mode', 'worker',
      'title', v_department || ' execution',
      'instructions', 'Execute the ' || v_department || ' workstream for this mission and produce evidence-backed findings.' || v_caps_note,
      'requires', v_requires
    ));

    v_dep_keys := v_dep_keys || pg_catalog.jsonb_build_array(v_step_key);
  end loop;

  if v_topology = 'hierarchical' and v_idx = 0 then
    v_dep_keys := '["swarm_plan"]'::jsonb;
  end if;

  if v_topology = 'pipeline' then
    v_steps := v_steps || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'key', 'swarm_synthesis',
      'department', 'Executive Office',
      'assignee', 'miku',
      'mode', 'worker',
      'title', 'Synthesize final swarm deliverable',
      'instructions', 'Synthesize all pipeline outputs into an executive deliverable with next decisions for the owner.' || v_caps_note,
      'requires', pg_catalog.jsonb_build_array('swarm_' || v_idx)
    ));
  elsif v_topology in ('star', 'hierarchical') then
    v_steps := v_steps || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'key', 'swarm_synthesis',
      'department', 'Executive Office',
      'assignee', 'miku',
      'mode', 'worker',
      'title', 'Synthesize final swarm deliverable',
      'instructions', 'Synthesize all parallel specialist outputs into an executive deliverable with next decisions for the owner.' || v_caps_note,
      'requires', v_dep_keys
    ));
  elsif v_topology = 'mesh' then
    v_steps := v_steps || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'key', 'swarm_qa',
        'department', 'Quality Assurance',
        'assignee', 'qa',
        'mode', 'worker',
        'title', 'Cross-check specialist swarm outputs',
        'instructions', 'Cross-check all parallel specialist outputs for accuracy, gaps, and consistency.' || v_caps_note,
        'requires', v_dep_keys
      ),
      pg_catalog.jsonb_build_object(
        'key', 'swarm_consolidate',
        'department', 'Chief of Staff',
        'assignee', 'nash',
        'mode', 'worker',
        'title', 'Consolidate swarm deliverables',
        'instructions', 'Consolidate QA-checked specialist deliverables into an owner decision package.' || v_caps_note,
        'requires', '["swarm_qa"]'::jsonb
      )
    );
  end if;

  return v_steps;
end;
$$;

-- mc_assignment_reassign
create or replace function public.mc_assignment_reassign(p_command jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_mission public.mc_missions%rowtype;
  v_assignment public.mc_assignments%rowtype;
  v_assignee text := p_command ->> 'assignee';
  v_note text := pg_catalog.btrim(p_command ->> 'note');
  v_department text;
  v_version integer;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  v_department := public.mc_agent_department(v_owner, v_assignee);

  v_version := (p_command ->> 'expectedVersion')::integer;
  if v_department is null or v_note is null or pg_catalog.char_length(v_note) not between 1 and 3000
    or v_version is null or v_version < 1 then
    raise exception using errcode = '22023', message = 'Valid assignee, reason, and version are required';
  end if;

  select * into v_mission from public.mc_missions
  where owner = v_owner and id = (p_command ->> 'missionId')::uuid for update;
  if not found then raise exception using errcode = 'P0002', message = 'Mission not found'; end if;

  select * into v_assignment from public.mc_assignments
  where mission_id = v_mission.id and id = (p_command ->> 'assignmentId')::uuid for update;
  if not found then raise exception using errcode = 'P0002', message = 'Assignment not found'; end if;

  if v_mission.lifecycle <> 'active' or v_assignment.version <> v_version
    or v_assignment.execution_mode = 'external_receipt' or v_assignment.assignee = v_assignee
    or v_assignment.status not in ('waiting', 'ready', 'returned', 'blocked') then
    raise exception using errcode = 'MC409', message = 'Assignment cannot be reassigned in its current state';
  end if;

  update public.mc_assignments
  set assignee = v_assignee, department = v_department,
    status = case when status in ('blocked', 'returned') then 'ready' else status end,
    version = version + 1, updated_at = pg_catalog.now()
  where id = v_assignment.id;

  update public.mc_missions set version = version + 1, updated_at = pg_catalog.now() where id = v_mission.id;
  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_assignment.id, 'reassigned', 'owner',
    pg_catalog.format(E'%s (%s) → %s (%s)\n%s', v_assignment.assignee, v_assignment.department, v_assignee, v_department, v_note));

  return public.mc_missions_snapshot();
exception
  when invalid_text_representation or numeric_value_out_of_range then
    raise exception using errcode = '22023', message = 'Invalid routing command';
end;
$function$;

