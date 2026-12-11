-- Run after the Mission Control migrations including 20261209000300. Test data is rolled back.
begin;

-- Nash (Chief of Staff) refines the request first; this stands in for his submitted brief, which the
-- control plane accepts at once and so releases Miku's route_plan step.
create function pg_temp.nash_brief(p_mission uuid) returns void
language plpgsql as $nb$
begin
  update public.mc_assignments set status = 'submitted', version = version + 1,
    artifact = '{"kind":"note","reference":"Chief of Staff brief","summary":"Goal: plan it. Deliverables: an internal plan."}'::jsonb
  where mission_id = p_mission and step_key = 'prompt_review' and status = 'ready';
  if not found then raise exception 'No prompt review to finish'; end if;
  if (select status from public.mc_assignments where mission_id = p_mission and step_key = 'route_plan') <> 'ready' then
    raise exception 'Nash''s brief did not release route_plan';
  end if;
end $nb$;


-- Simulates the worker leasing an assignment: in progress, with a running attempt for its version.
create function pg_temp.lease(p_assignment uuid, p_purpose text default 'assignment') returns uuid
language plpgsql as $f$
declare v_attempt uuid;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  update public.mc_assignments set status = 'in_progress', version = version + 1
  where id = p_assignment and status <> 'in_progress';
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id, purpose)
  select id, version, assignee, now() + interval '5 minutes', 'running', 'run_test', p_purpose
  from public.mc_assignments where id = p_assignment returning id into v_attempt;
  return v_attempt;
end $f$;

-- A custom mission (optionally for an engagement) whose plan is auto-accepted into three ready steps:
-- planned_1 marketing, planned_2 qa, planned_3 sales-revenue-ops.
create function pg_temp.planned_mission(p_owner uuid, p_key text, p_title text, p_engagement uuid default null)
returns uuid
language plpgsql as $f$
declare v_m uuid; v_rp uuid; v_attempt uuid;
begin
  perform set_config('request.jwt.claim.sub', p_owner::text, true);
  perform public.mc_mission_apply(jsonb_strip_nulls(jsonb_build_object('action', 'create', 'template', 'custom_mission',
    'requestId', gen_random_uuid(), 'title', p_title, 'objective', 'Plan it', 'engagementId', p_engagement)));
  select id into strict v_m from public.mc_missions where owner = p_owner and title = p_title;
  perform pg_temp.nash_brief(v_m);
  select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
  v_attempt := pg_temp.lease(v_rp);
  if not public.mc_worker_finish(p_key, v_attempt,
    '{"steps":[{"profile":"marketing","title":"Draft positioning","instructions":"Draft it","dependsOn":[]},{"profile":"qa","title":"Check claims","instructions":"Check them","dependsOn":[]},{"profile":"sales-revenue-ops","title":"Size the deal","instructions":"Size it","dependsOn":[]}]}',
    null) then
    raise exception 'Plan finish refused';
  end if;
  if (select count(*) from public.mc_assignments where mission_id = v_m and step_key like 'planned_%' and status = 'ready') <> 3 then
    raise exception 'Auto-accepted plan did not create three ready steps';
  end if;
  return v_m;
end $f$;

create function pg_temp.step(p_mission uuid, p_key text) returns uuid
language sql as $f$ select id from public.mc_assignments where mission_id = p_mission and step_key = p_key $f$;

-- Lease a step, finish it with an output and return its attempt.
create function pg_temp.submit(p_key text, p_assignment uuid) returns uuid
language plpgsql as $f$
declare v_a uuid;
begin
  v_a := pg_temp.lease(p_assignment);
  if not public.mc_worker_finish(p_key, v_a, 'A usable draft for the owner to review.', null) then
    raise exception 'Finish refused';
  end if;
  return v_a;
end $f$;

create function pg_temp.owner_accept(p_owner uuid, p_mission uuid, p_assignment uuid) returns void
language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', p_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'accept', 'missionId', p_mission,
    'assignmentId', p_assignment, 'expectedVersion', (select version from public.mc_assignments where id = p_assignment)));
  perform set_config('request.jwt.claim.sub', '', true);
end $f$;

create function pg_temp.mem(p_status text, p_id uuid default null, p_assignment uuid default null) returns bigint
language sql as $f$
  select count(*) from public.mc_memories
  where status = p_status and (p_id is null or id = p_id) and (p_assignment is null or source_assignment_id = p_assignment)
$f$;


do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('c', 64);
  v_cred_key text := repeat('d', 64);
  v_nash uuid; v_miku uuid; v_sales uuid; v_other_nash uuid; v_cred uuid; v_cred2 uuid;
  v_m uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid; v_a uuid; v_a2 uuid; v_a3 uuid; v_result jsonb; v_ctx jsonb;
  v_ev jsonb; v_mission uuid; v_n integer; v_total integer; v_seen integer;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  select id into v_nash from public.mc_agents where owner = v_owner and slug = 'nash';
  select id into v_miku from public.mc_agents where owner = v_owner and slug = 'miku';
  select id into v_sales from public.mc_agents where owner = v_owner and slug = 'sales-revenue-ops';
  select id into v_other_nash from public.mc_agents where owner = v_other and slug = 'nash';
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);

  -- Privileges: owner session only; the worker (anon) key has no routing, inbox or overview path.
  if has_function_privilege('anon', 'public.mc_schedule_route(text,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_event_credential_route(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_agent_inbox(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_worker_agents_overview()', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_owner_memories_list(text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_owner_memory_archive(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_schedule_route(text,uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_event_credential_route(uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_agent_inbox(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_worker_agents_overview()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_worker_target_check()', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_tick_schedules(text)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_ingest_business_event(uuid,text,jsonb)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_memories(text,uuid,jsonb)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_memory_context(text,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_worker_memories(text,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_ingest_business_event(uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'Unexpected worker-agent privileges';
  end if;

  -- ---- Schedule routing: worker agents only, same owner only, clearable.
  perform public.mc_schedule_save('founder_brief', 1, now() - interval '1 hour', true);
  begin perform public.mc_schedule_route('founder_brief', v_sales); raise exception 'Specialist accepted as target';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_schedule_route('founder_brief', v_other_nash); raise exception 'Other owner worker accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_schedule_route('founder_brief', gen_random_uuid()); raise exception 'Unknown agent accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_schedule_route('weekly_review', v_miku); raise exception 'Missing schedule accepted';
  exception when no_data_found then null; end;
  perform public.mc_schedule_route('founder_brief', v_miku);
  if (select target_agent_id from public.mc_schedules where owner = v_owner and template = 'founder_brief') <> v_miku then
    raise exception 'Schedule was not routed';
  end if;
  perform public.mc_schedule_route('founder_brief', null);
  perform public.mc_schedule_route('founder_brief', v_miku);

  -- A direct write cannot bypass the check either.
  begin update public.mc_schedules set target_agent_id = v_sales where owner = v_owner; raise exception 'Direct specialist target accepted';
  exception when sqlstate '22023' then null; end;

  -- Another owner cannot route this schedule.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin perform public.mc_schedule_route('founder_brief', v_other_nash); raise exception 'Other owner routed my schedule';
  exception when no_data_found then null; end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- The due schedule creates its mission routed to Miku, with a timeline line.
  perform set_config('request.jwt.claim.sub', '', true);
  if public.mc_worker_tick_schedules(v_key) <> 1 then raise exception 'Schedule did not tick'; end if;
  select id into strict v_mission from public.mc_missions where owner = v_owner and template = 'founder_brief';
  if (select routed_agent_id from public.mc_missions where id = v_mission) <> v_miku
    or not exists (select 1 from public.mc_mission_events where mission_id = v_mission and action = 'routed_to_worker') then
    raise exception 'Scheduled mission was not routed to the worker agent';
  end if;

  -- ---- Event intake routing.
  insert into public.mc_event_credentials(owner, source, key_digest)
  values (v_owner, 'crm', sha256(convert_to(v_cred_key, 'UTF8'))) returning id into v_cred;
  insert into public.mc_event_credentials(owner, source, key_digest)
  values (v_owner, 'incident', sha256(convert_to(repeat('e', 64), 'UTF8'))) returning id into v_cred2;
  begin
    insert into public.mc_event_credentials(owner, source, key_digest, target_agent_id)
    values (v_owner, 'sales', sha256(convert_to(repeat('f', 64), 'UTF8')), v_sales);
    raise exception 'Credential with a specialist target accepted';
  exception when sqlstate '22023' then null; end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  begin perform public.mc_event_credential_route(v_cred, v_sales); raise exception 'Specialist accepted for events';
  exception when sqlstate '22023' then null; end;
  perform public.mc_event_credential_route(v_cred, v_nash);
  begin perform public.mc_event_credential_route(gen_random_uuid(), v_nash); raise exception 'Unknown credential accepted';
  exception when no_data_found then null; end;

  perform set_config('request.jwt.claim.sub', '', true);
  v_ev := public.mc_ingest_business_event(v_owner, v_cred_key, '{"type":"crm.lead_received","eventId":"crm/lead-1","occurredAt":"2026-12-07T05:00:00+08:00","summary":"A new lead asked about automation.","references":["crm/lead-1"]}');
  if (select routed_agent_id from public.mc_missions where id = (v_ev ->> 'missionId')::uuid) <> v_nash
    or (select target_agent_id from public.mc_business_events where id = (v_ev ->> 'eventId')::uuid) <> v_nash then
    raise exception 'Event mission was not routed to Nash: %', v_ev;
  end if;
  -- A duplicate stays a duplicate and creates no second mission.
  v_result := public.mc_ingest_business_event(v_owner, v_cred_key, '{"type":"crm.lead_received","eventId":"crm/lead-1","occurredAt":"2026-12-07T05:00:00+08:00","summary":"A new lead asked about automation.","references":["crm/lead-1"]}');
  if (v_result ->> 'duplicate')::boolean is not true then raise exception 'Duplicate not detected'; end if;

  -- An unrouted credential still creates an unrouted mission; a retired target is ignored.
  v_ev := public.mc_ingest_business_event(v_owner, repeat('e', 64), '{"type":"incident.workflow_failed","eventId":"inc/1","occurredAt":"2026-12-07T05:00:00+08:00","summary":"Workflow failed.","references":["inc/1"]}');
  if (select routed_agent_id from public.mc_missions where id = (v_ev ->> 'missionId')::uuid) is not null then
    raise exception 'An unrouted credential produced a routed mission';
  end if;
  update public.mc_agents set status = 'retired' where id = v_nash;
  v_ev := public.mc_ingest_business_event(v_owner, v_cred_key, '{"type":"crm.lead_received","eventId":"crm/lead-2","occurredAt":"2026-12-07T05:00:00+08:00","summary":"Another lead.","references":["crm/lead-2"]}');
  if (select routed_agent_id from public.mc_missions where id = (v_ev ->> 'missionId')::uuid) is not null then
    raise exception 'A retired worker agent still received a routed mission';
  end if;
  update public.mc_agents set status = 'active' where id = v_nash;

  -- ---- Inbox: assigned and routed assignments, open only, owner only.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_result := public.mc_agent_inbox(v_miku);
  if (v_result ->> 'open')::integer < 1
    or jsonb_array_length(v_result -> 'items') <> (v_result ->> 'open')::integer
    or exists (select 1 from jsonb_array_elements(v_result -> 'items') i where i ->> 'status' = 'accepted')
    or not exists (select 1 from jsonb_array_elements(v_result -> 'items') i where i ->> 'missionId' = v_mission::text and i ->> 'via' = 'routed') then
    raise exception 'Inbox is wrong: %', v_result;
  end if;
  begin perform public.mc_agent_inbox(v_sales); raise exception 'Inbox of a specialist served';
  exception when no_data_found then null; end;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin perform public.mc_agent_inbox(v_miku); raise exception 'Inbox of another owner served';
  exception when no_data_found then null; end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_result := public.mc_worker_agents_overview();
  if jsonb_array_length(v_result -> 'agents') <> 2
    or not exists (select 1 from jsonb_array_elements(v_result -> 'agents') a
      where a ->> 'slug' = 'miku' and jsonb_array_length(a -> 'schedules') = 1)
    or not exists (select 1 from jsonb_array_elements(v_result -> 'agents') a
      where a ->> 'slug' = 'nash' and jsonb_array_length(a -> 'eventSources') = 1) then
    raise exception 'Overview is wrong: %', v_result;
  end if;

  -- ---- Owner-scoped memory: worker agent runs only, proposed first, active on acceptance.
  v_m := pg_temp.planned_mission(v_owner, v_key, 'Owner memory', null);
  v_p1 := pg_temp.step(v_m, 'planned_1');
  v_p2 := pg_temp.step(v_m, 'planned_2');
  v_p3 := pg_temp.step(v_m, 'planned_3');
  update public.mc_assignments set assignee = 'miku' where id = v_p1;
  update public.mc_assignments set assignee = 'nash' where id = v_p3;
  if (select agent_id from public.mc_assignments where id = v_p1) <> v_miku then raise exception 'Reassigned step not stamped'; end if;

  v_a := pg_temp.submit(v_key, v_p1);
  v_result := public.mc_worker_memories(v_key, v_a, jsonb_build_array(
    jsonb_build_object('kind', 'preference', 'content', 'Ramon wants briefs as five short bullets.', 'scope', 'owner'),
    jsonb_build_object('kind', 'fact', 'content', 'Ramon works from the Manila timezone.')));
  if (v_result ->> 'stored')::integer <> 2
    or (select count(*) from public.mc_memories where source_assignment_id = v_p1 and subject_kind = 'owner' and status = 'proposed'
        and engagement_id is null and subject_id = v_owner::text) <> 1
    or (select count(*) from public.mc_memories where source_assignment_id = v_p1 and subject_kind is null and status = 'proposed') <> 1
    or (select count(*) from public.mc_memories where source_assignment_id = v_p1 and status = 'active') <> 0 then
    raise exception 'Owner memory was not proposed correctly: %', v_result;
  end if;

  -- A proposed owner memory is not context. A bad scope value is skipped.
  v_a2 := pg_temp.lease(v_p3);
  if public.mc_worker_memory_context(v_key, v_a2) is not null then raise exception 'A proposed owner memory reached the context'; end if;
  if not public.mc_worker_finish(v_key, v_a2, 'A usable draft for the owner to review.', null) then raise exception 'Finish refused'; end if;
  v_result := public.mc_worker_memories(v_key, v_a2, jsonb_build_array(
    jsonb_build_object('kind', 'fact', 'content', 'This one has an invalid scope.', 'scope', 'person'),
    jsonb_build_object('kind', 'fact', 'content', 'This one has a numeric scope.', 'scope', 1)));
  if (v_result ->> 'stored')::integer <> 0 then raise exception 'Invalid owner scope stored: %', v_result; end if;

  -- A specialist run cannot write owner memory.
  v_a3 := pg_temp.submit(v_key, v_p2);
  v_result := public.mc_worker_memories(v_key, v_a3, '[{"kind":"fact","content":"Specialists must not write owner scope.","scope":"owner"}]');
  if (v_result ->> 'stored')::integer <> 0
    or exists (select 1 from public.mc_memories where content = 'Specialists must not write owner scope.') then
    raise exception 'A specialist wrote owner memory: %', v_result;
  end if;

  -- Owner accepts the step: the owner memory and the engagement-free memory turn active.
  perform pg_temp.owner_accept(v_owner, v_m, v_p1);
  if (select count(*) from public.mc_memories where source_assignment_id = v_p1 and status = 'active' and accepted_by = 'owner') <> 2 then
    raise exception 'Owner accept did not activate the memories';
  end if;

  -- A worker agent's next run receives the owner memory (labelled owner); a specialist's does not.
  v_ctx := public.mc_worker_memory_context(v_key, v_a2);
  if not exists (select 1 from jsonb_array_elements(v_ctx -> 'memories') i
      where i ->> 'scope' = 'owner' and i ->> 'content' = 'Ramon wants briefs as five short bullets.') then
    raise exception 'Worker agent did not receive owner memory: %', v_ctx;
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(public.mc_worker_memory_context(v_key, v_a3) -> 'memories', '[]')) i
      where i ->> 'scope' = 'owner') then
    raise exception 'A specialist received owner memory';
  end if;

  -- Bounded to 4,000 characters in total, owner memory included.
  insert into public.mc_memories(owner, subject_kind, subject_id, profile, kind, content, status, accepted_by)
  select v_owner, 'owner', v_owner::text, 'owner', 'fact', repeat(chr(64 + g), 500), 'active', 'owner' from generate_series(1, 9) g;
  v_ctx := public.mc_worker_memory_context(v_key, v_a2);
  select coalesce(sum(char_length(i ->> 'content')), 0) into v_total from jsonb_array_elements(v_ctx -> 'memories') i;
  if v_total > 4000 or v_total < 3500 then raise exception 'Context is not bounded to 4000 characters: %', v_total; end if;

  -- A rejected step archives its proposed owner memory (acceptance-only rule).
  v_m := pg_temp.planned_mission(v_owner, v_key, 'Owner memory returned', null);
  v_p1 := pg_temp.step(v_m, 'planned_1');
  update public.mc_assignments set assignee = 'miku' where id = v_p1;
  v_a := pg_temp.submit(v_key, v_p1);
  perform public.mc_worker_memories(v_key, v_a, '[{"kind":"decision","content":"Never stored: the step is returned.","scope":"owner"}]');
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'return', 'missionId', v_m, 'assignmentId', v_p1,
    'expectedVersion', (select version from public.mc_assignments where id = v_p1), 'note', 'Not what I wanted.'));
  if exists (select 1 from public.mc_memories where content = 'Never stored: the step is returned.' and status <> 'archived') then
    raise exception 'A returned step kept its owner memory';
  end if;

  -- ---- Owner RLS and RPCs.
  v_result := public.mc_owner_memories_list('active');
  if jsonb_array_length(v_result) <> 10 then raise exception 'Owner memory list is wrong: %', jsonb_array_length(v_result); end if;
  if exists (select 1 from public.mc_memories_list(null, null) j, jsonb_array_elements(j) i where i ->> 'content' like 'Ramon wants%') then
    raise exception 'Engagement list leaked owner memory';
  end if;
  perform public.mc_owner_memory_archive((v_result -> 0 ->> 'id')::uuid);
  begin perform public.mc_owner_memory_archive((v_result -> 0 ->> 'id')::uuid); raise exception 'Double archive accepted';
  exception when sqlstate 'MC409' then null; end;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  set local role authenticated;
  select count(*) into v_seen from public.mc_memories where subject_kind = 'owner';
  reset role;
  if v_seen <> 0 then raise exception 'Another owner saw owner memory'; end if;
  if jsonb_array_length(public.mc_owner_memories_list(null)) <> 0 then raise exception 'Another owner listed owner memory'; end if;
  begin perform public.mc_owner_memory_archive((v_result -> 1 ->> 'id')::uuid); raise exception 'Another owner archived memory';
  exception when no_data_found then null; end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  set local role authenticated;
  select count(*) into v_seen from public.mc_memories where subject_kind = 'owner';
  reset role;
  if v_seen < 10 then raise exception 'Owner cannot read own owner memory (%)', v_seen; end if;

  perform set_config('request.jwt.claim.sub', '', true);
  begin perform public.mc_agent_inbox(v_miku); raise exception 'Anonymous inbox accepted';
  exception when sqlstate '28000' then null; end;
  begin perform public.mc_schedule_route('founder_brief', v_miku); raise exception 'Anonymous route accepted';
  exception when sqlstate '28000' then null; end;
end
$test$;

rollback;
