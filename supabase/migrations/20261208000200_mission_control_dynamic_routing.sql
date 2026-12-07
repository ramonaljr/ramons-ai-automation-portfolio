-- Mission Control dynamic routing (Gap 2: Nash plans missions).
--
-- 1. Owner setting auto_accept_route_plan (default off). When on, a submitted Nash plan that passes
--    strict validation is accepted by the database; anything else stays submitted for owner review.
-- 2. One replan per mission: when a step created from Nash's plan blocks, the owner (or the database,
--    if auto-accept is on and the block is a real evidence/owner block) opens a `replan` assignment
--    for Nash. An accepted replan replaces only not-yet-started steps.
-- Custom missions already seed `route_plan` as their only first step (20261205000700); the console
-- swarmConfig path for an explicit @agent target is unchanged.
-- Write the file only; apply it after review, in timestamp order.

-- 1. Owner setting, stored beside the dispatch settings.
alter table public.mc_worker_keys add column auto_accept_route_plan boolean not null default false;

create function public.mc_hermes_routing_settings() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select pg_catalog.jsonb_build_object('autoAcceptRoutePlan', auto_accept_route_plan)
  from public.mc_worker_keys where owner = auth.uid()
$$;

create function public.mc_hermes_routing_save(p_auto_accept boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_saved boolean;
begin
  if v_owner is null then raise insufficient_privilege; end if;
  if p_auto_accept is null then raise exception 'Invalid routing settings' using errcode = '22023'; end if;

  update public.mc_worker_keys set auto_accept_route_plan = p_auto_accept
  where owner = v_owner returning auto_accept_route_plan into v_saved;
  if not found then raise exception 'Hermes worker is not provisioned' using errcode = 'P0002'; end if;

  return pg_catalog.jsonb_build_object('autoAcceptRoutePlan', v_saved);
end;
$$;

revoke all on function public.mc_hermes_routing_settings() from public, anon, authenticated;
revoke all on function public.mc_hermes_routing_save(boolean) from public, anon, authenticated;
grant execute on function public.mc_hermes_routing_settings() to authenticated;
grant execute on function public.mc_hermes_routing_save(boolean) to authenticated;

-- 2. Plan validation shared by owner acceptance and auto-accept. Returns null when valid, else the
--    error message. p_strict adds the extra limits that only auto-accept applies.
create function public.mc_plan_department(p_profile text) returns text
language sql immutable set search_path = ''
as $$
  select case p_profile
    when 'sales-revenue-ops' then 'Sales & Revenue Ops'
    when 'delivery-client-ops' then 'Delivery & Client Operations'
    when 'finance-back-office' then 'Finance & Back Office'
    when 'qa' then 'Quality Assurance'
    when 'operations' then 'Operations'
    when 'marketing' then 'Marketing'
    when 'client-success' then 'Client Success'
    when 'engineering-data' then 'Engineering & Data' end
$$;

create function public.mc_validate_route_plan(p_summary text, p_strict boolean default false) returns text
language plpgsql stable set search_path = ''
as $fn$
declare
  v_plan jsonb; v_steps jsonb; v_step jsonb; v_i integer; v_dep jsonb; v_index integer; v_seen integer[];
begin
  begin v_plan := p_summary::jsonb; exception when others then return 'Invalid plan JSON'; end;
  if p_strict and pg_catalog.char_length(p_summary) > 4000 then return 'Plan too large'; end if;
  if pg_catalog.jsonb_typeof(v_plan) is distinct from 'object' then return 'Invalid plan structure'; end if;
  if v_plan - 'steps' <> '{}'::jsonb or pg_catalog.jsonb_typeof(v_plan -> 'steps') is distinct from 'array' then
    return 'Invalid plan structure';
  end if;
  v_steps := v_plan -> 'steps';
  if pg_catalog.jsonb_array_length(v_steps) not between 1 and 5 then return 'Invalid plan size'; end if;
  for v_i in 1..pg_catalog.jsonb_array_length(v_steps) loop
    v_step := v_steps -> (v_i - 1);
    if pg_catalog.jsonb_typeof(v_step) is distinct from 'object' then return 'Invalid plan step'; end if;
    if v_step - array['profile', 'title', 'instructions', 'dependsOn'] <> '{}'::jsonb
      or pg_catalog.jsonb_typeof(v_step -> 'profile') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_step -> 'title') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_step -> 'instructions') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_step -> 'dependsOn') is distinct from 'array'
      or pg_catalog.char_length(pg_catalog.btrim(v_step ->> 'title')) not between 1 and 120
      or pg_catalog.char_length(pg_catalog.btrim(v_step ->> 'instructions')) not between 1 and 500
      or pg_catalog.jsonb_array_length(v_step -> 'dependsOn') > 4 then
      return 'Invalid plan step';
    end if;
    if p_strict and ((v_step ->> 'title') ~ '[[:cntrl:]]'
      or pg_catalog.translate(v_step ->> 'instructions', E'\n', '') ~ '[[:cntrl:]]') then
      return 'Invalid plan step';
    end if;
    if public.mc_plan_department(v_step ->> 'profile') is null then return 'Profile not allowed'; end if;
    v_seen := array[]::integer[];
    for v_dep in select value from pg_catalog.jsonb_array_elements(v_step -> 'dependsOn') loop
      if pg_catalog.jsonb_typeof(v_dep) <> 'number' or v_dep::text !~ '^[1-5]$' then return 'Invalid dependency'; end if;
      v_index := (v_dep::text)::integer;
      -- Only earlier steps and no repeats: the graph is acyclic by construction.
      if v_index >= v_i or v_index = any(v_seen) then return 'Invalid dependency order'; end if;
      v_seen := pg_catalog.array_append(v_seen, v_index);
    end loop;
  end loop;
  return null;
end;
$fn$;

revoke all on function public.mc_plan_department(text) from public, anon, authenticated, service_role;
revoke all on function public.mc_validate_route_plan(text, boolean) from public, anon, authenticated, service_role;

-- Insert already-validated plan steps. Each step also depends on p_source (the accepted route_plan or
-- replan assignment). Step keys continue after p_key_offset; positions after p_position_offset.
create function public.mc_insert_planned_steps(
  p_mission uuid, p_source uuid, p_steps jsonb, p_key_offset integer, p_position_offset integer
) returns uuid[]
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_due timestamptz; v_step jsonb; v_i integer; v_dep jsonb; v_index integer; v_seen integer[];
  v_id uuid; v_ids uuid[] := array[]::uuid[];
begin
  select due_at into strict v_due from public.mc_missions where id = p_mission;
  for v_i in 1..pg_catalog.jsonb_array_length(p_steps) loop
    v_step := p_steps -> (v_i - 1);
    v_seen := array[]::integer[];
    for v_dep in select value from pg_catalog.jsonb_array_elements(v_step -> 'dependsOn') loop
      v_seen := pg_catalog.array_append(v_seen, (v_dep::text)::integer);
    end loop;
    insert into public.mc_assignments(mission_id, step_key, position, department, assignee, title, instructions,
      execution_mode, status, due_at)
    values (p_mission, 'planned_' || (p_key_offset + v_i), p_position_offset + v_i,
      public.mc_plan_department(v_step ->> 'profile'), v_step ->> 'profile',
      pg_catalog.btrim(v_step ->> 'title'),
      pg_catalog.btrim(v_step ->> 'instructions') || E'\nInternal draft only. Do not take external actions or send messages.',
      'worker', case when pg_catalog.cardinality(v_seen) = 0 then 'ready' else 'waiting' end, v_due)
    returning id into v_id;
    insert into public.mc_assignment_dependencies(mission_id, assignment_id, prerequisite_id)
    values (p_mission, v_id, p_source);
    foreach v_index in array v_seen loop
      insert into public.mc_assignment_dependencies(mission_id, assignment_id, prerequisite_id)
      values (p_mission, v_id, v_ids[v_index]);
    end loop;
    v_ids := pg_catalog.array_append(v_ids, v_id);
  end loop;
  return v_ids;
end;
$fn$;

revoke all on function public.mc_insert_planned_steps(uuid, uuid, jsonb, integer, integer)
  from public, anon, authenticated, service_role;

-- 3. Accepting the route_plan: same behaviour as before, now also reachable by the auto-accept path.
--    The auto path is recognised only by a transaction-local marker set by mc_auto_accept_plan for
--    this exact assignment while the owner's setting is on.
create or replace function public.mc_materialize_custom_plan() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  v_mission public.mc_missions%rowtype; v_reason text; v_auto boolean;
  v_steps jsonb; v_ids uuid[]; v_id uuid; v_last uuid;
begin
  if new.step_key <> 'route_plan' or old.status <> 'submitted' or new.status <> 'accepted' then return new; end if;
  select * into v_mission from public.mc_missions where id = new.mission_id;
  if v_mission.template <> 'custom_mission' then return new; end if;
  v_auto := pg_catalog.current_setting('mc.plan_auto_accept', true) = new.id::text
    and exists (select 1 from public.mc_worker_keys where owner = v_mission.owner and auto_accept_route_plan);
  if auth.uid() is distinct from v_mission.owner and not v_auto then
    raise exception 'Owner review required' using errcode = '42501';
  end if;
  if exists (select 1 from public.mc_assignments where mission_id = new.mission_id and step_key <> 'route_plan') then
    raise exception 'Plan already materialized' using errcode = 'MC409';
  end if;
  v_reason := public.mc_validate_route_plan(new.artifact ->> 'summary', v_auto);
  if v_reason is not null then raise exception '%', v_reason using errcode = '22023'; end if;
  v_steps := (new.artifact ->> 'summary')::jsonb -> 'steps';
  v_ids := public.mc_insert_planned_steps(new.mission_id, new.id, v_steps, 0, 1);
  insert into public.mc_assignments(mission_id, step_key, position, department, assignee, title, instructions,
    execution_mode, status, due_at)
  values (new.mission_id, 'final_report', pg_catalog.jsonb_array_length(v_steps) + 2, 'Executive Business Partner', 'miku',
    'Prepare final owner report',
    'Summarize accepted specialist outputs, evidence, open questions, and next decisions for the owner. Internal draft only.',
    'worker', 'waiting', v_mission.due_at) returning id into v_last;
  foreach v_id in array v_ids loop
    insert into public.mc_assignment_dependencies(mission_id, assignment_id, prerequisite_id)
    values (new.mission_id, v_last, v_id);
  end loop;
  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (new.mission_id, new.id, 'plan_materialized', 'control_plane',
    case when v_auto then 'Auto-accept was on and the plan passed validation; specialist assignments and final report were created.'
      else 'Owner accepted the internal plan; specialist assignments and final report were created.' end);
  return new;
end $fn$;
revoke all on function public.mc_materialize_custom_plan() from public, anon, authenticated, service_role;

-- 4. Replan: at most one per mission (the table key and the unique step key both enforce it).
create table public.mc_replans (
  mission_id uuid primary key references public.mc_missions (id) on delete cascade,
  assignment_id uuid not null unique references public.mc_assignments (id) on delete cascade,
  blocked_assignment_id uuid not null references public.mc_assignments (id) on delete cascade,
  blocked_step_key text not null,
  blocked_title text not null,
  reason text not null check (pg_catalog.char_length(reason) between 1 and 500),
  requested_by text not null check (requested_by in ('owner', 'control_plane')),
  created_at timestamptz not null default pg_catalog.now()
);
alter table public.mc_replans enable row level security;
revoke all on public.mc_replans from anon, authenticated;

-- Callers hold the mission lock. Raises MC409 when the mission cannot be replanned.
create function public.mc_create_replan(p_mission uuid, p_blocked uuid, p_actor text) returns uuid
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_mission public.mc_missions%rowtype; v_blocked public.mc_assignments%rowtype;
  v_final uuid; v_replan uuid; v_reason text;
begin
  select * into v_mission from public.mc_missions where id = p_mission;
  if not found then raise exception 'Mission not found' using errcode = 'P0002'; end if;
  select * into v_blocked from public.mc_assignments where id = p_blocked and mission_id = p_mission;
  if not found then raise exception 'Assignment not found' using errcode = 'P0002'; end if;
  if v_mission.template <> 'custom_mission' or v_mission.lifecycle <> 'active'
    or v_blocked.step_key !~ '^planned_[0-9]+$' or v_blocked.status <> 'blocked' then
    raise exception 'Only a blocked step from Nash''s plan can be replanned' using errcode = 'MC409';
  end if;
  if exists (select 1 from public.mc_replans where mission_id = p_mission)
    or exists (select 1 from public.mc_assignments where mission_id = p_mission and step_key = 'replan') then
    raise exception 'This mission has already used its one replan' using errcode = 'MC409';
  end if;

  select pg_catalog.left(coalesce(nullif(pg_catalog.btrim(e.note), ''), 'Step blocked without a recorded reason.'), 500)
  into v_reason
  from public.mc_mission_events e
  where e.assignment_id = p_blocked and e.action in ('hermes_blocked', 'block', 'hermes_expired')
  order by e.id desc limit 1;
  v_reason := coalesce(v_reason, 'Step blocked without a recorded reason.');

  insert into public.mc_assignments(mission_id, step_key, position, department, assignee, title, instructions,
    execution_mode, status, due_at)
  select p_mission, 'replan', coalesce(max(position), 0) + 1, 'Chief of Staff', 'nash',
    'Revise the plan after a blocked step',
    $txt$Return only JSON: {"steps":[{"profile":"sales-revenue-ops","title":"...","instructions":"...","dependsOn":[]}]}. A step from your plan is blocked; the input names the blocked step, why it blocked, and the current plan. Propose 1 to 5 replacement internal-only steps for the work that has not started yet, including an alternative for the blocked step. Steps that are accepted, in progress, submitted or returned stay as they are: do not repeat them. Allowed profiles: sales-revenue-ops, delivery-client-ops, finance-back-office, marketing, client-success, engineering-data, qa, operations. dependsOn contains unique 1-based indexes of earlier steps in this replacement list only. Do not propose external actions, tool calls, sending messages, approvals, or a final report; Miku will compile the final report automatically. Keep the whole JSON under 2000 characters.$txt$,
    'worker', 'ready', v_mission.due_at
  from public.mc_assignments where mission_id = p_mission
  returning id into v_replan;

  insert into public.mc_replans(mission_id, assignment_id, blocked_assignment_id, blocked_step_key, blocked_title,
    reason, requested_by)
  values (p_mission, v_replan, p_blocked, v_blocked.step_key, v_blocked.title, v_reason, p_actor);

  -- The final report also waits for the replan so it cannot be released while a revision is open.
  select id into v_final from public.mc_assignments where mission_id = p_mission and step_key = 'final_report';
  if v_final is not null then
    insert into public.mc_assignment_dependencies(mission_id, assignment_id, prerequisite_id)
    values (p_mission, v_final, v_replan);
  end if;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (p_mission, v_replan, 'replan_requested', p_actor,
    'Replan opened for blocked step "' || v_blocked.title || '". Nash may revise only steps that have not started.');
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.now() where id = p_mission;
  return v_replan;
end;
$fn$;
revoke all on function public.mc_create_replan(uuid, uuid, text) from public, anon, authenticated, service_role;

-- Owner request for the one replan.
create function public.mc_request_replan(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_owner uuid := auth.uid();
  v_mission public.mc_missions%rowtype;
  v_assignment public.mc_assignments%rowtype;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if pg_catalog.jsonb_typeof(p_command) is distinct from 'object' or pg_catalog.pg_column_size(p_command) > 4096 then
    raise exception using errcode = '22023', message = 'Invalid replan command';
  end if;
  if p_command - array['missionId', 'assignmentId', 'expectedVersion'] <> '{}'::jsonb
    or p_command ->> 'missionId' is null or p_command ->> 'assignmentId' is null
    or p_command ->> 'expectedVersion' is null or (p_command ->> 'expectedVersion') !~ '^[0-9]{1,9}$' then
    raise exception using errcode = '22023', message = 'Invalid replan command';
  end if;

  select * into v_mission from public.mc_missions
  where id = (p_command ->> 'missionId')::uuid and owner = v_owner for update;
  if not found then raise exception using errcode = 'P0002', message = 'Mission not found'; end if;
  select * into v_assignment from public.mc_assignments
  where mission_id = v_mission.id and id = (p_command ->> 'assignmentId')::uuid for update;
  if not found then raise exception using errcode = 'P0002', message = 'Assignment not found'; end if;
  if v_assignment.version <> (p_command ->> 'expectedVersion')::integer then
    raise exception using errcode = 'MC409', message = 'Stale assignment version';
  end if;

  perform public.mc_create_replan(v_mission.id, v_assignment.id, 'owner');
  return public.mc_missions_snapshot();
exception
  when invalid_text_representation then
    raise exception using errcode = '22023', message = 'Invalid replan command';
end;
$fn$;
revoke all on function public.mc_request_replan(jsonb) from public, anon, authenticated;
grant execute on function public.mc_request_replan(jsonb) to authenticated;

-- Accepting the replan replaces only steps that have not started. Accepted, in-progress, submitted
-- and returned steps are never touched. The blocked step itself is closed in place (kept with its
-- history and tool calls) so the final report can release once the replacement steps are accepted.
create function public.mc_materialize_replan() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  v_mission public.mc_missions%rowtype; v_replan public.mc_replans%rowtype; v_reason text; v_auto boolean;
  v_steps jsonb; v_ids uuid[]; v_id uuid; v_final public.mc_assignments%rowtype;
  v_key_offset integer; v_position_offset integer; v_titles text;
begin
  if new.step_key <> 'replan' or old.status <> 'submitted' or new.status <> 'accepted' then return new; end if;
  select * into v_mission from public.mc_missions where id = new.mission_id;
  if v_mission.template <> 'custom_mission' then return new; end if;
  v_auto := pg_catalog.current_setting('mc.plan_auto_accept', true) = new.id::text
    and exists (select 1 from public.mc_worker_keys where owner = v_mission.owner and auto_accept_route_plan);
  if auth.uid() is distinct from v_mission.owner and not v_auto then
    raise exception 'Owner review required' using errcode = '42501';
  end if;
  select * into v_replan from public.mc_replans where mission_id = new.mission_id and assignment_id = new.id;
  if not found then raise exception 'Replan was not requested' using errcode = 'MC409'; end if;
  select * into v_final from public.mc_assignments where mission_id = new.mission_id and step_key = 'final_report';
  if not found then raise exception 'Mission has no final report' using errcode = 'MC409'; end if;
  v_reason := public.mc_validate_route_plan(new.artifact ->> 'summary', v_auto);
  if v_reason is not null then raise exception '%', v_reason using errcode = '22023'; end if;
  v_steps := (new.artifact ->> 'summary')::jsonb -> 'steps';

  -- Close the blocked step in place if it is still blocked.
  update public.mc_assignments
  set status = 'accepted', version = version + 1, updated_at = pg_catalog.clock_timestamp(),
    artifact = pg_catalog.jsonb_build_object('kind', 'note', 'reference', 'Superseded by replan',
      'summary', 'Superseded, not completed. It blocked with: ' || v_replan.reason || ' The replan replaced the remaining work.')
  where id = v_replan.blocked_assignment_id and status = 'blocked';
  if found then
    insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
    values (new.mission_id, v_replan.blocked_assignment_id, 'step_superseded', 'control_plane',
      'Closed in place by the accepted replan. It was not completed.');
  end if;

  select coalesce(max((pg_catalog.substr(step_key, 9))::integer), 0) into v_key_offset
  from public.mc_assignments where mission_id = new.mission_id and step_key ~ '^planned_[0-9]+$';

  -- Remove work that never started.
  select pg_catalog.string_agg(title, '; ' order by position) into v_titles
  from public.mc_assignments
  where mission_id = new.mission_id and step_key ~ '^planned_[0-9]+$' and status in ('waiting', 'ready');
  delete from public.mc_assignments
  where mission_id = new.mission_id and step_key ~ '^planned_[0-9]+$' and status in ('waiting', 'ready');
  if v_titles is not null then
    insert into public.mc_mission_events(mission_id, action, actor, note)
    values (new.mission_id, 'plan_steps_replaced', 'control_plane',
      pg_catalog.left('Removed steps that had not started: ' || v_titles, 1000));
  end if;

  select coalesce(max(position), 0) into v_position_offset
  from public.mc_assignments where mission_id = new.mission_id;

  v_ids := public.mc_insert_planned_steps(new.mission_id, new.id, v_steps, v_key_offset, v_position_offset);
  update public.mc_assignments
  set position = v_position_offset + pg_catalog.jsonb_array_length(v_steps) + 1,
    status = case when status = 'ready' then 'waiting' else status end,
    version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = v_final.id;
  foreach v_id in array v_ids loop
    insert into public.mc_assignment_dependencies(mission_id, assignment_id, prerequisite_id)
    values (new.mission_id, v_final.id, v_id);
  end loop;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (new.mission_id, new.id, 'replan_materialized', 'control_plane',
    case when v_auto then 'Auto-accept was on and the replan passed validation; replacement steps were created.'
      else 'Owner accepted the replan; replacement steps were created.' end);
  return new;
end $fn$;
revoke all on function public.mc_materialize_replan() from public, anon, authenticated, service_role;
create trigger mc_replan_on_accept after update of status on public.mc_assignments
for each row when (old.status is distinct from new.status) execute function public.mc_materialize_replan();

-- 5. Auto-accept. Fires when a route_plan or replan is submitted. Never raises: any problem leaves
--    the assignment submitted with an audit note so the owner reviews it as before.
create function public.mc_auto_accept_plan() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  v_mission public.mc_missions%rowtype; v_reason text;
begin
  if new.step_key not in ('route_plan', 'replan') or new.status <> 'submitted' then return new; end if;
  select * into v_mission from public.mc_missions where id = new.mission_id;
  if v_mission.template <> 'custom_mission' or v_mission.lifecycle <> 'active' then return new; end if;
  if not exists (select 1 from public.mc_worker_keys where owner = v_mission.owner and auto_accept_route_plan) then
    return new;
  end if;

  v_reason := public.mc_validate_route_plan(new.artifact ->> 'summary', true);
  if v_reason is null and new.step_key = 'route_plan'
    and exists (select 1 from public.mc_assignments where mission_id = new.mission_id and step_key <> 'route_plan') then
    v_reason := 'Plan already materialized';
  end if;
  if v_reason is null and new.step_key = 'replan'
    and not exists (select 1 from public.mc_replans where mission_id = new.mission_id and assignment_id = new.id) then
    v_reason := 'Replan was not requested';
  end if;

  if v_reason is null then
    begin
      insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
      values (new.mission_id, new.id, 'auto_accepted_plan', 'control_plane',
        'Auto-accept is on and the plan passed validation. It was accepted without owner review.');
      perform pg_catalog.set_config('mc.plan_auto_accept', new.id::text, true);
      update public.mc_assignments
      set status = 'accepted', version = version + 1, updated_at = pg_catalog.clock_timestamp()
      where id = new.id and status = 'submitted';
      perform pg_catalog.set_config('mc.plan_auto_accept', '', true);
      return new;
    exception when others then
      perform pg_catalog.set_config('mc.plan_auto_accept', '', true);
      v_reason := 'Could not apply the plan (' || pg_catalog.left(sqlerrm, 120) || ')';
    end;
  end if;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (new.mission_id, new.id, 'auto_accept_declined', 'control_plane',
    'Auto-accept declined: ' || v_reason || '. Owner review is required.');
  return new;
end $fn$;
revoke all on function public.mc_auto_accept_plan() from public, anon, authenticated, service_role;
create trigger mc_auto_accept_on_submit after update of status on public.mc_assignments
for each row when (old.status is distinct from new.status and new.status = 'submitted')
execute function public.mc_auto_accept_plan();

-- 6. Auto replan. Fires on the event written when a planned step blocks. With auto-accept on, only an
--    owner block or a worker block for missing evidence opens the replan; rate limits, timeouts and
--    other provider failures do not spend the mission's single replan (the owner can still request it).
create function public.mc_auto_replan() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  v_assignment public.mc_assignments%rowtype; v_mission public.mc_missions%rowtype;
begin
  if new.assignment_id is null then return new; end if;
  if new.action = 'hermes_blocked' and (new.note is null or new.note not like 'Missing evidence:%') then return new; end if;
  select * into v_assignment from public.mc_assignments where id = new.assignment_id;
  if not found or v_assignment.status <> 'blocked' or v_assignment.step_key !~ '^planned_[0-9]+$' then return new; end if;
  select * into v_mission from public.mc_missions where id = new.mission_id;
  if v_mission.template <> 'custom_mission' or v_mission.lifecycle <> 'active' then return new; end if;
  if not exists (select 1 from public.mc_worker_keys where owner = v_mission.owner and auto_accept_route_plan) then
    return new;
  end if;
  if exists (select 1 from public.mc_replans where mission_id = new.mission_id)
    or exists (select 1 from public.mc_assignments where mission_id = new.mission_id and step_key = 'replan') then
    return new;
  end if;
  perform public.mc_create_replan(new.mission_id, new.assignment_id, 'control_plane');
  return new;
end $fn$;
revoke all on function public.mc_auto_replan() from public, anon, authenticated, service_role;
create trigger mc_auto_replan_on_block after insert on public.mc_mission_events
for each row when (new.action in ('hermes_blocked', 'block')) execute function public.mc_auto_replan();

-- 7. Worker input for a replan lease: why the step blocked and the plan as it stands now.
create function public.mc_worker_replan_context(p_key text, p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $fn$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_replan public.mc_replans%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;

  select r.* into v_replan
  from public.mc_hermes_attempts t
  join public.mc_assignments a on a.id = t.assignment_id and a.step_key = 'replan'
  join public.mc_missions m on m.id = a.mission_id and m.owner = v_owner
  join public.mc_replans r on r.assignment_id = a.id
  where t.id = p_attempt;
  if not found then return null; end if;

  return pg_catalog.jsonb_build_object(
    'blockedStep', pg_catalog.jsonb_build_object('key', v_replan.blocked_step_key, 'title', v_replan.blocked_title),
    'blockedReason', v_replan.reason,
    'currentPlan', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'key', p.step_key, 'profile', p.assignee, 'title', p.title, 'status', p.status,
        'replaceable', (p.status in ('waiting', 'ready') or p.id = v_replan.blocked_assignment_id),
        'dependsOn', coalesce((
          select pg_catalog.jsonb_agg(q.step_key order by q.position)
          from public.mc_assignment_dependencies d
          join public.mc_assignments q on q.id = d.prerequisite_id and q.step_key ~ '^planned_[0-9]+$'
          where d.assignment_id = p.id
        ), '[]'::jsonb),
        'summary', case when p.status = 'accepted' then pg_catalog.left(p.artifact ->> 'summary', 300) end
      ) order by p.position)
      from public.mc_assignments p
      where p.mission_id = v_replan.mission_id and p.step_key ~ '^planned_[0-9]+$'
    ), '[]'::jsonb)
  );
end;
$fn$;
revoke all on function public.mc_worker_replan_context(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_replan_context(text, uuid) to anon;
