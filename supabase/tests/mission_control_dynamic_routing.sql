-- Run after the Mission Control migrations including 20261208000200. Test data is rolled back.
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


-- Simulates the Hermes worker: no session, a leased attempt, then mc_worker_finish with the output.
create function pg_temp.worker_submit(p_key text, p_assignment uuid, p_output text) returns boolean
language plpgsql as $f$
declare v_attempt uuid; v_ok boolean;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  update public.mc_assignments set status = 'in_progress', version = version + 1 where id = p_assignment;
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id)
  select id, version, assignee, now() + interval '5 minutes', 'running', 'run_test'
  from public.mc_assignments where id = p_assignment returning id into v_attempt;
  v_ok := public.mc_worker_finish(p_key, v_attempt, p_output, null);
  return v_ok;
end $f$;

create function pg_temp.new_mission(p_owner uuid, p_title text) returns uuid
language plpgsql as $f$
declare v_m uuid;
begin
  perform set_config('request.jwt.claim.sub', p_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'custom_mission',
    'requestId', gen_random_uuid(), 'title', p_title, 'objective', 'Plan it'));
  select id into strict v_m from public.mc_missions where owner = p_owner and title = p_title;
  return v_m;
end $f$;

-- ---------------------------------------------------------------------------------------------
-- Setting: default off, owner only. Plans: auto-accept off, on, and invalid plans.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('a', 64);
  v_m uuid; v_rp uuid; v_version integer; v_bad text; v_status text; v_result jsonb;
  v_step constant text := '{"profile":"qa","title":"T","instructions":"I","dependsOn":[]}';
  v_plan_ok constant text := '{"steps":[{"profile":"marketing","title":"Research","instructions":"Draft positioning","dependsOn":[]},{"profile":"qa","title":"Review","instructions":"Review the draft","dependsOn":[1]}]}';
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if (public.mc_hermes_routing_settings() ->> 'autoAcceptRoutePlan')::boolean is distinct from false then
    raise exception 'auto_accept_route_plan must default to false';
  end if;
  if has_table_privilege('authenticated', 'public.mc_worker_keys', 'UPDATE')
    or has_function_privilege('anon', 'public.mc_hermes_routing_save(boolean)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_hermes_routing_save(boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_validate_route_plan(text,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_create_replan(uuid,uuid,text)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_replan_context(text,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_worker_replan_context(text,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_request_replan(jsonb)', 'EXECUTE') then
    raise exception 'Invalid routing grants';
  end if;

  -- Another user has no worker row, so there is nothing for them to change or read.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_hermes_routing_save(true);
    raise exception 'Non-owner changed the routing setting';
  exception when sqlstate 'P0002' then null; end;
  if public.mc_hermes_routing_settings() is not null then raise exception 'Cross-owner routing settings leak'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.mc_hermes_routing_save(true);
    raise exception 'Anonymous caller changed the routing setting';
  exception when sqlstate '42501' then null; end;
  if (select auto_accept_route_plan from public.mc_worker_keys where owner = v_owner) then
    raise exception 'Setting changed by a non-owner';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  begin
    perform public.mc_hermes_routing_save(null);
    raise exception 'Null routing setting was accepted';
  exception when sqlstate '22023' then null; end;

  -- Auto-accept OFF: a valid plan submitted by the worker waits for the owner.
  v_m := pg_temp.new_mission(v_owner, 'Off');
  -- A custom mission starts with Nash's prompt review (ready) and Miku's plan waiting on it.
  if (select count(*) from public.mc_assignments where mission_id = v_m) <> 2
    or not exists (select 1 from public.mc_assignments where mission_id = v_m and step_key = 'prompt_review'
      and assignee = 'nash' and status = 'ready' and position = 1)
    or not exists (select 1 from public.mc_assignments where mission_id = v_m and step_key = 'route_plan'
      and assignee = 'miku' and status = 'waiting' and position = 2) then
    raise exception 'Custom mission must start with prompt_review (Nash) then route_plan (Miku)';
  end if;
  perform pg_temp.nash_brief(v_m);
  if not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'prompt_reviewed')
    or (select status from public.mc_assignments where mission_id = v_m and step_key = 'prompt_review') <> 'accepted' then
    raise exception 'Nash''s brief was not accepted and audited';
  end if;
  select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
  if not pg_temp.worker_submit(v_key, v_rp, v_plan_ok) then raise exception 'Worker finish refused'; end if;
  select status into v_status from public.mc_assignments where id = v_rp;
  if v_status <> 'submitted' or (select count(*) from public.mc_assignments where mission_id = v_m) <> 2
    or exists (select 1 from public.mc_mission_events where mission_id = v_m and action like 'auto_accept%') then
    raise exception 'Auto-accept off must leave the plan for the owner (status %)', v_status;
  end if;

  -- Auto-accept ON: the same plan is accepted by the database and audited.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_result := public.mc_hermes_routing_save(true);
  if (v_result ->> 'autoAcceptRoutePlan')::boolean is not true then raise exception 'Owner could not enable auto-accept'; end if;
  v_m := pg_temp.new_mission(v_owner, 'On');
  perform pg_temp.nash_brief(v_m);
  select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
  if not pg_temp.worker_submit(v_key, v_rp, v_plan_ok) then raise exception 'Worker finish refused'; end if;
  select status into v_status from public.mc_assignments where id = v_rp;
  if v_status <> 'accepted'
    or (select count(*) from public.mc_assignments where mission_id = v_m) <> 5
    or (select position from public.mc_assignments where mission_id = v_m and step_key = 'planned_1') <> 3
    or (select position from public.mc_assignments where mission_id = v_m and step_key = 'final_report') <> 5
    or not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'auto_accepted_plan' and assignment_id = v_rp)
    or not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'plan_materialized')
    or (select status from public.mc_assignments where mission_id = v_m and step_key = 'planned_1') <> 'ready'
    or (select status from public.mc_assignments where mission_id = v_m and step_key = 'planned_2') <> 'waiting'
    or exists (select 1 from public.mc_assignments where mission_id = v_m and execution_mode = 'external_receipt') then
    raise exception 'Valid plan was not auto-accepted correctly (status %)', v_status;
  end if;

  -- Invalid plans stay submitted for the owner, with a reason and no assignments created.
  foreach v_bad in array array[
    '{"steps":[{"profile":"evil","title":"T","instructions":"I","dependsOn":[]}]}',
    '{"steps":[{"profile":"nash","title":"T","instructions":"I","dependsOn":[]}]}',
    '{"steps":[{"profile":"marketing","title":"T","instructions":"I","dependsOn":[1]}]}',
    '{"steps":[{"profile":"marketing","title":"T","instructions":"I","dependsOn":[2]},{"profile":"qa","title":"U","instructions":"I","dependsOn":[1]}]}',
    '{"steps":[{"profile":"marketing","title":"T","instructions":"I","dependsOn":[]},{"profile":"qa","title":"U","instructions":"I","dependsOn":[1,1]}]}',
    '{"steps":[' || v_step || ',' || v_step || ',' || v_step || ',' || v_step || ',' || v_step || ',' || v_step || ']}',
    '{"steps":[]}',
    '{"steps":[{"profile":"qa","title":"T","instructions":"I","dependsOn":[],"tool":"gmail_send"}]}',
    '{"steps":[{"profile":"qa","title":"T","instructions":"I","dependsOn":[]}],"extra":1}',
    '{"steps":[{"profile":"qa","title":"","instructions":"I","dependsOn":[]}]}',
    '{"steps":[{"profile":"qa","title":"' || repeat('t', 121) || '","instructions":"I","dependsOn":[]}]}',
    '{"steps":[{"profile":"qa","title":"T","instructions":"' || repeat('i', 501) || '","dependsOn":[]}]}',
    '{"steps":[{"profile":"qa","title":"T\u0007","instructions":"I","dependsOn":[]}]}',
    'not json'
  ] loop
    v_m := pg_temp.new_mission(v_owner, 'Bad plan');
    perform pg_temp.nash_brief(v_m);
    select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
    perform pg_temp.worker_submit(v_key, v_rp, v_bad);
    select status into v_status from public.mc_assignments where id = v_rp;
    if v_status <> 'submitted'
      or (select count(*) from public.mc_assignments where mission_id = v_m) <> 2
      or not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'auto_accept_declined'
        and note like 'Auto-accept declined: %Owner review is required.')
      or exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'auto_accepted_plan') then
      raise exception 'Invalid plan was auto-accepted or lost: % (%)', left(v_bad, 80), v_status;
    end if;
    delete from public.mc_missions where id = v_m;
  end loop;

  -- A plan with a control character is declined by auto-accept's strict check, but the owner path is
  -- unchanged: the owner can still accept it under the original rules.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_m := pg_temp.new_mission(v_owner, 'Owner review');
  perform pg_temp.nash_brief(v_m);
  select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
  update public.mc_assignments set status = 'in_progress', version = version + 1 where id = v_rp;
  perform public.mc_mission_apply(jsonb_build_object('action', 'submit', 'missionId', v_m, 'assignmentId', v_rp,
    'expectedVersion', (select version from public.mc_assignments where id = v_rp),
    'artifact', jsonb_build_object('kind', 'note', 'reference', 'owner test',
      'summary', '{"steps":[{"profile":"qa","title":"T","instructions":"one\u0007","dependsOn":[]}]}')));
  if (select status from public.mc_assignments where id = v_rp) <> 'submitted' then
    raise exception 'Plan with a control character was auto-accepted';
  end if;
  select version into v_version from public.mc_assignments where id = v_rp;
  perform public.mc_mission_apply(jsonb_build_object('action', 'accept', 'missionId', v_m, 'assignmentId', v_rp,
    'expectedVersion', v_version));
  if (select count(*) from public.mc_assignments where mission_id = v_m) <> 4 then
    raise exception 'Owner acceptance stopped working';
  end if;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Replan, owner path (auto-accept off): one only, replaces not-yet-started steps only.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('b', 64);
  v_m uuid; v_rp uuid; v_replan uuid; v_attempt uuid;
  v_p1 uuid; v_p2 uuid; v_p3 uuid; v_p4 uuid; v_p5 uuid; v_p6 uuid; v_final uuid;
  v_p1_version integer; v_p4_version integer; v_ctx jsonb;
  v_plan constant text := '{"steps":[{"profile":"marketing","title":"A1","instructions":"One","dependsOn":[]},{"profile":"sales-revenue-ops","title":"A2","instructions":"Two","dependsOn":[]},{"profile":"qa","title":"A3","instructions":"Three","dependsOn":[1,2]},{"profile":"operations","title":"A4","instructions":"Four","dependsOn":[]}]}';
  v_replan_plan constant text := '{"steps":[{"profile":"engineering-data","title":"B1","instructions":"Alternative","dependsOn":[]},{"profile":"qa","title":"B2","instructions":"Check B1","dependsOn":[1]}]}';
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));

  v_m := pg_temp.new_mission(v_owner, 'Replan');
  perform pg_temp.nash_brief(v_m);
  select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
  update public.mc_assignments set status = 'submitted', version = version + 1,
    artifact = jsonb_build_object('kind', 'note', 'reference', 'test', 'summary', v_plan) where id = v_rp;
  perform public.mc_mission_apply(jsonb_build_object('action', 'accept', 'missionId', v_m, 'assignmentId', v_rp,
    'expectedVersion', (select version from public.mc_assignments where id = v_rp)));
  select id into strict v_p1 from public.mc_assignments where mission_id = v_m and step_key = 'planned_1';
  select id into strict v_p2 from public.mc_assignments where mission_id = v_m and step_key = 'planned_2';
  select id into strict v_p3 from public.mc_assignments where mission_id = v_m and step_key = 'planned_3';
  select id into strict v_p4 from public.mc_assignments where mission_id = v_m and step_key = 'planned_4';
  select id into strict v_final from public.mc_assignments where mission_id = v_m and step_key = 'final_report';

  -- planned_1 accepted, planned_4 in progress, planned_2 blocked by the owner, planned_3 waiting.
  update public.mc_assignments set status = 'accepted', version = version + 1,
    artifact = jsonb_build_object('kind', 'note', 'reference', 'x', 'summary', 'First result') where id = v_p1;
  update public.mc_assignments set status = 'in_progress', version = version + 1 where id = v_p4;
  select version into v_p1_version from public.mc_assignments where id = v_p1;
  select version into v_p4_version from public.mc_assignments where id = v_p4;
  perform public.mc_mission_apply(jsonb_build_object('action', 'block', 'missionId', v_m, 'assignmentId', v_p2,
    'expectedVersion', (select version from public.mc_assignments where id = v_p2), 'note', 'No access to the CRM export'));

  -- Setting off: nothing opens a replan by itself.
  if exists (select 1 from public.mc_assignments where mission_id = v_m and step_key = 'replan') then
    raise exception 'Replan opened without the owner or the setting';
  end if;
  begin
    perform public.mc_request_replan(jsonb_build_object('missionId', v_m, 'assignmentId', v_p3,
      'expectedVersion', (select version from public.mc_assignments where id = v_p3)));
    raise exception 'Replan opened for a step that is not blocked';
  exception when sqlstate 'MC409' then null; end;
  begin
    perform public.mc_request_replan(jsonb_build_object('missionId', v_m, 'assignmentId', v_p2, 'expectedVersion', 999));
    raise exception 'Stale replan request accepted';
  exception when sqlstate 'MC409' then null; end;

  -- The owner opens the one replan.
  perform public.mc_request_replan(jsonb_build_object('missionId', v_m, 'assignmentId', v_p2,
    'expectedVersion', (select version from public.mc_assignments where id = v_p2)));
  select id into strict v_replan from public.mc_assignments where mission_id = v_m and step_key = 'replan';
  if (select assignee || status from public.mc_assignments where id = v_replan) <> 'mikuready'
    or (select reason from public.mc_replans where mission_id = v_m) <> 'No access to the CRM export'
    or not exists (select 1 from public.mc_assignment_dependencies where assignment_id = v_final and prerequisite_id = v_replan) then
    raise exception 'Replan assignment was not set up correctly';
  end if;

  -- Hard maximum of one, by request and by constraint.
  begin
    perform public.mc_request_replan(jsonb_build_object('missionId', v_m, 'assignmentId', v_p2,
      'expectedVersion', (select version from public.mc_assignments where id = v_p2)));
    raise exception 'Second replan was opened';
  exception when sqlstate 'MC409' then null; end;
  begin
    insert into public.mc_assignments(mission_id, step_key, position, department, assignee, title, instructions, execution_mode, status)
    values (v_m, 'replan', 99, 'Chief of Staff', 'nash', 'Dup', 'Dup', 'worker', 'ready');
    raise exception 'Duplicate replan assignment was inserted';
  exception when unique_violation then null; end;
  begin
    insert into public.mc_replans(mission_id, assignment_id, blocked_assignment_id, blocked_step_key, blocked_title, reason, requested_by)
    values (v_m, v_replan, v_p2, 'planned_2', 'A2', 'dup', 'owner');
    raise exception 'Duplicate replan record was inserted';
  exception when unique_violation then null; end;

  -- The worker's input carries the reason and the current plan, and refuses an unknown key.
  perform pg_temp.worker_submit(v_key, v_replan, v_replan_plan);
  select id into v_attempt from public.mc_hermes_attempts where assignment_id = v_replan;
  v_ctx := public.mc_worker_replan_context(v_key, v_attempt);
  if v_ctx -> 'blockedStep' ->> 'key' <> 'planned_2' or v_ctx ->> 'blockedReason' <> 'No access to the CRM export'
    or jsonb_array_length(v_ctx -> 'currentPlan') <> 4
    or (select count(*) from jsonb_array_elements(v_ctx -> 'currentPlan') e where (e ->> 'replaceable')::boolean) <> 2
    or (select e ->> 'summary' from jsonb_array_elements(v_ctx -> 'currentPlan') e where e ->> 'key' = 'planned_1') <> 'First result' then
    raise exception 'Unexpected replan context: %', v_ctx;
  end if;
  begin
    perform public.mc_worker_replan_context(repeat('c', 64), v_attempt);
    raise exception 'Replan context served to a wrong key';
  exception when sqlstate '28000' then null; end;

  -- Setting off: the submitted replan waits. An invalid one cannot be accepted by the owner.
  if (select status from public.mc_assignments where id = v_replan) <> 'submitted' then
    raise exception 'Replan must wait for the owner when auto-accept is off';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  update public.mc_assignments set artifact = jsonb_build_object('kind', 'note', 'reference', 'x',
    'summary', '{"steps":[{"profile":"evil","title":"T","instructions":"I","dependsOn":[]}]}') where id = v_replan;
  begin
    perform public.mc_mission_apply(jsonb_build_object('action', 'accept', 'missionId', v_m, 'assignmentId', v_replan,
      'expectedVersion', (select version from public.mc_assignments where id = v_replan)));
    raise exception 'Invalid replan accepted';
  exception when sqlstate '22023' then null; end;
  if (select status from public.mc_assignments where id = v_replan) <> 'submitted'
    or exists (select 1 from public.mc_assignments where mission_id = v_m and step_key = 'planned_5') then
    raise exception 'Invalid replan changed the plan';
  end if;

  -- A valid replan: in-progress and accepted steps stay exactly as they were.
  update public.mc_assignments set artifact = jsonb_build_object('kind', 'note', 'reference', 'x', 'summary', v_replan_plan)
  where id = v_replan;
  perform public.mc_mission_apply(jsonb_build_object('action', 'accept', 'missionId', v_m, 'assignmentId', v_replan,
    'expectedVersion', (select version from public.mc_assignments where id = v_replan)));
  if (select status || version from public.mc_assignments where id = v_p1) <> 'accepted' || v_p1_version
    or (select artifact ->> 'summary' from public.mc_assignments where id = v_p1) <> 'First result'
    or (select status || version from public.mc_assignments where id = v_p4) <> 'in_progress' || v_p4_version then
    raise exception 'Replan touched an accepted or in-progress step';
  end if;
  if exists (select 1 from public.mc_assignments where id = v_p3) then raise exception 'Waiting step was not replaced'; end if;
  if (select status from public.mc_assignments where id = v_p2) <> 'accepted'
    or (select artifact ->> 'reference' from public.mc_assignments where id = v_p2) <> 'Superseded by replan'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_p2 and action = 'step_superseded')
    or not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'plan_steps_replaced')
    or not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'replan_materialized') then
    raise exception 'Blocked step was not closed with an audit trail';
  end if;
  select id into strict v_p5 from public.mc_assignments where mission_id = v_m and step_key = 'planned_5';
  select id into strict v_p6 from public.mc_assignments where mission_id = v_m and step_key = 'planned_6';
  if (select status from public.mc_assignments where id = v_p5) <> 'ready'
    or (select status from public.mc_assignments where id = v_p6) <> 'waiting'
    or not exists (select 1 from public.mc_assignment_dependencies where assignment_id = v_p6 and prerequisite_id = v_p5)
    or (select status from public.mc_assignments where id = v_final) <> 'waiting'
    or not exists (select 1 from public.mc_assignment_dependencies where assignment_id = v_final and prerequisite_id = v_p5)
    or not exists (select 1 from public.mc_assignment_dependencies where assignment_id = v_final and prerequisite_id = v_p6)
    or not exists (select 1 from public.mc_assignment_dependencies where assignment_id = v_final and prerequisite_id = v_p4)
    or (select position from public.mc_assignments where id = v_final) <=
      (select max(position) from public.mc_assignments where mission_id = v_m and id <> v_final)
    or exists (select 1 from public.mc_assignments where mission_id = v_m and execution_mode = 'external_receipt') then
    raise exception 'Replacement steps were not wired correctly';
  end if;
  if (select count(*) from public.mc_assignments where mission_id = v_m and step_key = 'replan') <> 1 then
    raise exception 'Replan count changed';
  end if;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Replan, auto path (auto-accept on): opened and accepted by the database.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('d', 64);
  v_m uuid; v_rp uuid; v_replan uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_plan constant text := '{"steps":[{"profile":"marketing","title":"A1","instructions":"One","dependsOn":[]},{"profile":"qa","title":"A2","instructions":"Two","dependsOn":[1]},{"profile":"operations","title":"A3","instructions":"Three","dependsOn":[]}]}';
  v_replan_plan constant text := '{"steps":[{"profile":"engineering-data","title":"B1","instructions":"Alternative","dependsOn":[]}]}';
  v_bad_replan constant text := '{"steps":[{"profile":"marketing","title":"B1","instructions":"Alt","dependsOn":[1]}]}';
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest, auto_accept_route_plan)
  values (v_owner, sha256(convert_to(v_key, 'UTF8')), true);

  v_m := pg_temp.new_mission(v_owner, 'Auto replan');
  perform pg_temp.nash_brief(v_m);
  select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
  perform pg_temp.worker_submit(v_key, v_rp, v_plan);
  select id into strict v_p1 from public.mc_assignments where mission_id = v_m and step_key = 'planned_1';
  select id into strict v_p2 from public.mc_assignments where mission_id = v_m and step_key = 'planned_2';
  select id into strict v_p3 from public.mc_assignments where mission_id = v_m and step_key = 'planned_3';

  -- A provider failure (rate limit) does not spend the single replan.
  update public.mc_assignments set status = 'blocked', version = version + 1 where id = v_p3;
  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (v_m, v_p3, 'hermes_blocked', 'operations', 'Hermes provider rate limit reached.');
  if exists (select 1 from public.mc_assignments where mission_id = v_m and step_key = 'replan') then
    raise exception 'A rate limit opened the replan';
  end if;
  -- Missing evidence does.
  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (v_m, v_p3, 'hermes_blocked', 'operations', 'Missing evidence: the supplier list');
  select id into strict v_replan from public.mc_assignments where mission_id = v_m and step_key = 'replan';
  if (select reason from public.mc_replans where mission_id = v_m) <> 'Missing evidence: the supplier list'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_replan and action = 'replan_requested' and actor = 'control_plane') then
    raise exception 'Auto replan was not opened for missing evidence';
  end if;
  -- A second block never opens a second one.
  update public.mc_assignments set status = 'blocked', version = version + 1 where id = v_p1;
  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (v_m, v_p1, 'hermes_blocked', 'marketing', 'Missing evidence: the brand guide');
  if (select count(*) from public.mc_assignments where mission_id = v_m and step_key = 'replan') <> 1
    or (select count(*) from public.mc_replans where mission_id = v_m) <> 1 then
    raise exception 'A second replan was opened';
  end if;
  update public.mc_assignments set status = 'ready', version = version + 1 where id = v_p1;

  -- An invalid replan is declined and waits for the owner.
  perform pg_temp.worker_submit(v_key, v_replan, v_bad_replan);
  if (select status from public.mc_assignments where id = v_replan) <> 'submitted'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_replan and action = 'auto_accept_declined')
    or exists (select 1 from public.mc_assignments where mission_id = v_m and step_key = 'planned_4') then
    raise exception 'Invalid replan was auto-accepted';
  end if;
  -- Returned for revision, then a valid replan is accepted by the database.
  update public.mc_assignments set status = 'returned', artifact = null, version = version + 1 where id = v_replan;
  perform pg_temp.worker_submit(v_key, v_replan, v_replan_plan);
  if (select status from public.mc_assignments where id = v_replan) <> 'accepted'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_replan and action = 'auto_accepted_plan')
    or not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'replan_materialized')
    or (select status from public.mc_assignments where id = v_p3) <> 'accepted'
    or not exists (select 1 from public.mc_assignments where mission_id = v_m and step_key = 'planned_4'
      and assignee = 'engineering-data' and status = 'ready') then
    raise exception 'Valid replan was not auto-accepted correctly';
  end if;
  -- planned_1 (ready) and planned_2 (waiting) had not started, so both were replaced.
  if exists (select 1 from public.mc_assignments where id in (v_p1, v_p2)) then
    raise exception 'Steps that had not started survived the replan';
  end if;
end
$test$;

rollback;
