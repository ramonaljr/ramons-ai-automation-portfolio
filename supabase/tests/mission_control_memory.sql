-- Run after the Mission Control migrations including 20261208000400. Test data is rolled back.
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

-- ---------------------------------------------------------------------------------------------
-- Privileges, then the happy path: proposed on submit, active only on owner accept.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('a', 64);
  v_e1 uuid := gen_random_uuid();
  v_e2 uuid := gen_random_uuid();
  v_m uuid; v_p1 uuid; v_p2 uuid; v_a uuid; v_a2 uuid; v_result jsonb; v_ctx jsonb; v_m2 uuid; v_m3 uuid; v_gen jsonb;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.engagements(id, owner, client, project) values (v_e1, v_owner, 'Client One', 'Build'), (v_e2, v_owner, 'Client Two', 'Build');
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);

  if has_function_privilege('authenticated', 'public.mc_worker_memories(text,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_worker_memory_context(text,uuid)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_memories(text,uuid,jsonb)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_memory_context(text,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_memories_list(uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_memory_add(uuid,text,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_memory_update(uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_memory_archive(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_memories_list(uuid,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_memory_add(uuid,text,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_memory_update(uuid,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_memory_archive(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_memory_sync()', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.mc_memories', 'INSERT')
    or has_table_privilege('authenticated', 'public.mc_memories', 'UPDATE')
    or has_table_privilege('authenticated', 'public.mc_memories', 'DELETE')
    or has_table_privilege('anon', 'public.mc_memories', 'SELECT') then
    raise exception 'Invalid memory grants';
  end if;

  begin
    perform public.mc_worker_memories(repeat('b', 64), gen_random_uuid(), '[{"kind":"fact","content":"Client pays on net 30."}]');
    raise exception 'Invalid key stored memories';
  exception when sqlstate '42501' then null; end;
  begin
    perform public.mc_worker_memory_context(repeat('b', 64), gen_random_uuid());
    raise exception 'Invalid key read memories';
  exception when sqlstate '28000' then null; end;

  v_m := pg_temp.planned_mission(v_owner, v_key, 'Happy path', v_e1);
  v_p1 := pg_temp.step(v_m, 'planned_1');
  v_p2 := pg_temp.step(v_m, 'planned_2');

  v_a := pg_temp.submit(v_key, v_p1);
  v_result := public.mc_worker_memories(v_key, v_a, jsonb_build_array(
    jsonb_build_object('kind', 'fact', 'content', '  The client runs payroll on the 15th and last day of the month.  '),
    jsonb_build_object('kind', 'decision', 'content', 'Invoices go to the finance lead, not the founder.'),
    jsonb_build_object('kind', 'preference', 'content', 'Weekly updates by email on Friday afternoon.')));
  if (v_result ->> 'ok')::boolean is not true or (v_result ->> 'stored')::integer <> 3 then
    raise exception 'Valid memories refused: %', v_result;
  end if;
  if pg_temp.mem('proposed', null, v_p1) <> 3 or pg_temp.mem('active', null, v_p1) <> 0
    or exists (select 1 from public.mc_memories where source_assignment_id = v_p1
      and (engagement_id <> v_e1 or profile <> 'marketing' or source_mission_id <> v_m or source_attempt_id <> v_a or accepted_by is not null))
    or not exists (select 1 from public.mc_memories where content = 'The client runs payroll on the 15th and last day of the month.')
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_p1 and action = 'memory_proposed') then
    raise exception 'Memories were not stored as proposed with their source';
  end if;

  -- Repeating the call for the same attempt stores nothing new.
  v_result := public.mc_worker_memories(v_key, v_a, '[{"kind":"fact","content":"Something entirely different here."}]');
  if (v_result ->> 'ok')::boolean is not true or (v_result ->> 'stored')::integer <> 3
    or (select count(*) from public.mc_memories where source_assignment_id = v_p1) <> 3 then
    raise exception 'Repeated memories call was not idempotent: %', v_result;
  end if;

  -- Proposed memories are not operating context yet.
  v_a2 := pg_temp.lease(v_p2);
  if public.mc_worker_memory_context(v_key, v_a2) is not null then
    raise exception 'A proposed memory reached the context';
  end if;

  -- The owner sees them as proposed, with the assignment they came from.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if jsonb_array_length(public.mc_memories_list(v_e1, 'proposed')) <> 3
    or public.mc_memories_list(v_e1, 'proposed') -> 0 ->> 'assignmentId' <> v_p1::text
    or jsonb_array_length(public.mc_memories_list(v_e1, 'active')) <> 0 then
    raise exception 'Owner list of proposed memories is wrong';
  end if;

  -- Owner accept turns them active, accepted by the owner.
  perform pg_temp.owner_accept(v_owner, v_m, v_p1);
  if pg_temp.mem('active', null, v_p1) <> 3 or pg_temp.mem('proposed', null, v_p1) <> 0
    or exists (select 1 from public.mc_memories where source_assignment_id = v_p1 and accepted_by <> 'owner')
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_p1 and action = 'memory_accepted' and actor = 'owner') then
    raise exception 'Owner accept did not activate the memories';
  end if;

  -- The next step in the same engagement receives them, newest first; another engagement does not.
  v_ctx := public.mc_worker_memory_context(v_key, v_a2);
  if jsonb_array_length(v_ctx -> 'memories') <> 3
    or v_ctx -> 'memories' -> 0 ->> 'content' <> 'Weekly updates by email on Friday afternoon.'
    or v_ctx -> 'memories' -> 0 ->> 'kind' <> 'preference'
    or v_ctx -> 'memories' -> 0 ->> 'scope' <> 'engagement'
    or v_ctx -> 'memories' -> 2 ->> 'kind' <> 'fact' then
    raise exception 'Context is wrong: %', v_ctx;
  end if;
  v_m2 := pg_temp.planned_mission(v_owner, v_key, 'Other engagement', v_e2);
  if public.mc_worker_memory_context(v_key, pg_temp.lease(pg_temp.step(v_m2, 'planned_1'))) is not null then
    raise exception 'Engagement memories leaked into another engagement';
  end if;

  -- A general memory (added by the owner) reaches missions of any engagement and of none.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_gen := public.mc_memory_add(null, 'preference', 'Always write in plain English, no jargon.');
  v_ctx := public.mc_worker_memory_context(v_key, pg_temp.lease(pg_temp.step(v_m2, 'planned_2')));
  if jsonb_array_length(v_ctx -> 'memories') <> 1 or v_ctx -> 'memories' -> 0 ->> 'scope' <> 'general' then
    raise exception 'General memory did not reach another engagement: %', v_ctx;
  end if;
  v_m3 := pg_temp.planned_mission(v_owner, v_key, 'No engagement');
  v_ctx := public.mc_worker_memory_context(v_key, pg_temp.lease(pg_temp.step(v_m3, 'planned_1')));
  if jsonb_array_length(v_ctx -> 'memories') <> 1 or v_ctx -> 'memories' -> 0 ->> 'scope' <> 'general' then
    raise exception 'A mission with no engagement should see general memories only: %', v_ctx;
  end if;

  -- A review run gets no memories, and neither does an unknown attempt.
  if public.mc_worker_memory_context(v_key, pg_temp.lease(v_p2, 'review')) is not null
    or public.mc_worker_memory_context(v_key, gen_random_uuid()) is not null then
    raise exception 'Context returned for a review run or unknown attempt';
  end if;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Not accepted means not kept: return, block, supersede, cancel.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('c', 64);
  v_e uuid := gen_random_uuid();
  v_m uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid; v_a uuid; v_a2 uuid; v_result jsonb;
  v_mem constant jsonb := '[{"kind":"fact","content":"The client closes its books on the 5th."}]';
begin
  insert into auth.users(id) values (v_owner);
  insert into public.engagements(id, owner, client, project) values (v_e, v_owner, 'Return Client', 'Build');
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);

  v_m := pg_temp.planned_mission(v_owner, v_key, 'Return path', v_e);
  v_p1 := pg_temp.step(v_m, 'planned_1');
  v_p2 := pg_temp.step(v_m, 'planned_2');
  v_p3 := pg_temp.step(v_m, 'planned_3');

  -- Returned: the proposed memory is archived and never becomes context.
  v_a := pg_temp.submit(v_key, v_p1);
  v_result := public.mc_worker_memories(v_key, v_a, v_mem);
  if (v_result ->> 'stored')::integer <> 1 or pg_temp.mem('proposed', null, v_p1) <> 1 then raise exception 'Not proposed: %', v_result; end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'return', 'missionId', v_m, 'assignmentId', v_p1,
    'expectedVersion', (select version from public.mc_assignments where id = v_p1), 'note', 'Please redo this.'));
  if pg_temp.mem('archived', null, v_p1) <> 1 or pg_temp.mem('proposed', null, v_p1) <> 0 or pg_temp.mem('active', null, v_p1) <> 0
    or exists (select 1 from public.mc_memories where source_assignment_id = v_p1 and archived_at is null)
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_p1 and action = 'memory_archived') then
    raise exception 'Return did not archive the proposed memory';
  end if;

  -- Rework then accept: the new attempt proposes again (the same sentence is allowed, the old one is archived).
  v_a2 := pg_temp.submit(v_key, v_p1);
  v_result := public.mc_worker_memories(v_key, v_a2, v_mem);
  if (v_result ->> 'stored')::integer <> 1 or pg_temp.mem('proposed', null, v_p1) <> 1 then raise exception 'Rework not proposed: %', v_result; end if;
  perform pg_temp.owner_accept(v_owner, v_m, v_p1);
  if pg_temp.mem('active', null, v_p1) <> 1 or pg_temp.mem('archived', null, v_p1) <> 1 then
    raise exception 'Accepted rework should leave one active and one archived memory';
  end if;

  -- A stale attempt (the step was returned before the memories arrived) is ignored without an error.
  v_a := pg_temp.submit(v_key, v_p2);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'return', 'missionId', v_m, 'assignmentId', v_p2,
    'expectedVersion', (select version from public.mc_assignments where id = v_p2), 'note', 'Redo.'));
  v_result := public.mc_worker_memories(v_key, v_a, '[{"kind":"fact","content":"Stale attempt should not store this."}]');
  if v_result ->> 'reason' <> 'attempt_not_current' or (v_result ->> 'ok')::boolean is not false
    or exists (select 1 from public.mc_memories where content like 'Stale attempt%') then
    raise exception 'Stale attempt stored memories: %', v_result;
  end if;

  -- A step that leaves submitted for blocked leaves nothing proposed.
  v_a := pg_temp.submit(v_key, v_p3);
  perform public.mc_worker_memories(v_key, v_a, '[{"kind":"decision","content":"Use the annual plan for this client."}]');
  if pg_temp.mem('proposed', null, v_p3) <> 1 then raise exception 'Setup for block failed'; end if;
  update public.mc_assignments set status = 'blocked' where id = v_p3;
  if pg_temp.mem('proposed', null, v_p3) <> 0 or pg_temp.mem('archived', null, v_p3) <> 1 then
    raise exception 'Leaving submitted for blocked did not archive';
  end if;

  -- Cancelling a mission archives memories still waiting for acceptance.
  declare v_mc uuid; v_pc uuid;
  begin
    v_mc := pg_temp.planned_mission(v_owner, v_key, 'Cancelled', v_e);
    v_pc := pg_temp.step(v_mc, 'planned_1');
    perform public.mc_worker_memories(v_key, pg_temp.submit(v_key, v_pc), '[{"kind":"fact","content":"Cancelled missions keep nothing."}]');
    if pg_temp.mem('proposed', null, v_pc) <> 1 then raise exception 'Setup for cancel failed'; end if;
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform public.mc_mission_apply(jsonb_build_object('action', 'cancel', 'missionId', v_mc,
      'expectedVersion', (select version from public.mc_missions where id = v_mc), 'note', 'Not needed.'));
    if pg_temp.mem('proposed', null, v_pc) <> 0 or pg_temp.mem('archived', null, v_pc) <> 1 then
      raise exception 'Mission cancel did not archive proposed memories';
    end if;
  end;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Who cannot write memories, and bounds and size limits on what can.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('d', 64);
  v_m uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid; v_a uuid; v_result jsonb; v_child uuid; v_rp uuid; v_review uuid;
  v_q constant text := 'Please confirm the numbers behind this claim.';
  v_ok constant jsonb := '[{"kind":"fact","content":"The client prefers PDF over Word."}]';
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);

  v_m := pg_temp.planned_mission(v_owner, v_key, 'Limits');
  v_p1 := pg_temp.step(v_m, 'planned_1');
  v_p2 := pg_temp.step(v_m, 'planned_2');
  v_p3 := pg_temp.step(v_m, 'planned_3');

  -- route_plan: the plan is auto-accepted (still works) and its memories are dropped and logged.
  select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
  select id into strict v_a from public.mc_hermes_attempts where assignment_id = v_rp;
  v_result := public.mc_worker_memories(v_key, v_a, v_ok);
  if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'planning_steps_cannot_write_memories'
    or (select status from public.mc_assignments where id = v_rp) <> 'accepted'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_rp and action = 'memories_dropped') then
    raise exception 'route_plan wrote memories or lost auto-accept: %', v_result;
  end if;

  -- replan: same.
  declare v_mr uuid; v_pr uuid; v_replan uuid; v_ra uuid;
  begin
    v_mr := pg_temp.planned_mission(v_owner, v_key, 'Replan limits');
    v_pr := pg_temp.step(v_mr, 'planned_2');
    if not public.mc_worker_finish(v_key, pg_temp.lease(v_pr), null, 'missing_evidence', 'The export is missing') then
      raise exception 'Block refused';
    end if;
    select id into v_replan from public.mc_assignments where mission_id = v_mr and step_key = 'replan';
    if v_replan is null then raise exception 'No replan opened'; end if;
    v_ra := pg_temp.lease(v_replan);
    if not public.mc_worker_finish(v_key, v_ra,
      '{"steps":[{"profile":"operations","title":"Get the export another way","instructions":"Find it","dependsOn":[]}]}', null) then
      raise exception 'Replan finish refused';
    end if;
    v_result := public.mc_worker_memories(v_key, v_ra, v_ok);
    if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'planning_steps_cannot_write_memories'
      or exists (select 1 from public.mc_memories where source_assignment_id = v_replan) then
      raise exception 'replan wrote memories: %', v_result;
    end if;
  end;

  -- A review run, even on a submitted step, cannot write.
  v_a := pg_temp.submit(v_key, v_p1);
  v_review := pg_temp.lease(v_p1, 'review');
  v_result := public.mc_worker_memories(v_key, v_review, v_ok);
  if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'review_runs_cannot_write_memories'
    or exists (select 1 from public.mc_memories where source_assignment_id = v_p1)
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_p1 and action = 'memories_dropped') then
    raise exception 'Review run wrote memories: %', v_result;
  end if;

  -- A consult child cannot write; its answer is still recorded and the parent resumes.
  v_result := public.mc_worker_consult(v_key, pg_temp.lease(v_p2), 'marketing', v_q);
  if (v_result ->> 'ok')::boolean is not true then raise exception 'Consult refused: %', v_result; end if;
  select child_assignment_id into strict v_child from public.mc_consults where mission_id = v_m and parent_assignment_id = v_p2;
  v_a := pg_temp.submit(v_key, v_child);
  v_result := public.mc_worker_memories(v_key, v_a, v_ok);
  if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'consults_cannot_write_memories'
    or exists (select 1 from public.mc_memories where source_assignment_id = v_child)
    or (select status from public.mc_consults where child_assignment_id = v_child) <> 'answered'
    or (select status from public.mc_assignments where id = v_p2) <> 'ready'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_child and action = 'memories_dropped') then
    raise exception 'Consult child wrote memories or broke the consult: %', v_result;
  end if;

  -- The consulting step itself may propose once it has its answer, and coexists with the consult.
  v_a := pg_temp.submit(v_key, v_p2);
  v_result := public.mc_worker_memories(v_key, v_a, '[{"kind":"decision","content":"QA signs off before any client send."}]');
  if (v_result ->> 'stored')::integer <> 1 or pg_temp.mem('proposed', null, v_p2) <> 1 then
    raise exception 'A step that consulted could not propose memories: %', v_result;
  end if;
  perform pg_temp.owner_accept(v_owner, v_m, v_p2);
  if pg_temp.mem('active', null, v_p2) <> 1 then raise exception 'Memory after consult was not kept on accept'; end if;

  -- Bounds on the list: more than three items drops the whole list; an empty list or a non-array stores nothing.
  v_a := pg_temp.submit(v_key, v_p3);
  v_result := public.mc_worker_memories(v_key, v_a, jsonb_build_array(
    jsonb_build_object('kind', 'fact', 'content', 'First durable fact about the client.'),
    jsonb_build_object('kind', 'fact', 'content', 'Second durable fact about the client.'),
    jsonb_build_object('kind', 'fact', 'content', 'Third durable fact about the client.'),
    jsonb_build_object('kind', 'fact', 'content', 'Fourth durable fact about the client.')));
  if v_result ->> 'reason' <> 'invalid_memory_list' or exists (select 1 from public.mc_memories where source_assignment_id = v_p3) then
    raise exception 'Four memories were stored: %', v_result;
  end if;
  if public.mc_worker_memories(v_key, v_a, '[]') ->> 'reason' <> 'invalid_memory_list'
    or public.mc_worker_memories(v_key, v_a, '{"kind":"fact"}') ->> 'reason' <> 'invalid_memory_list'
    or public.mc_worker_memories(v_key, v_a, 'null') ->> 'reason' <> 'invalid_memory_list' then
    raise exception 'Empty or non-array lists were accepted';
  end if;

  -- Per-item limits: bad items are skipped. 10 and 500 characters are the accepted edges.
  v_result := public.mc_worker_memories(v_key, v_a, jsonb_build_array(
    jsonb_build_object('kind', 'fact', 'content', 'too short'),
    jsonb_build_object('kind', 'fact', 'content', repeat('x', 501)),
    jsonb_build_object('kind', 'secret', 'content', 'A perfectly long enough sentence.')));
  if (v_result ->> 'ok')::boolean is not true or (v_result ->> 'stored')::integer <> 0
    or exists (select 1 from public.mc_memories where source_assignment_id = v_p3) then
    raise exception 'Invalid items were stored: %', v_result;
  end if;
  v_result := public.mc_worker_memories(v_key, v_a, jsonb_build_array(
    jsonb_build_object('kind', 'fact', 'content', E'Bad control\u0007 character inside.'),
    jsonb_build_object('kind', 'fact', 'content', 'Extra key present here.', 'extra', true),
    to_jsonb('a bare string'::text)));
  if (v_result ->> 'ok')::boolean is not true or (v_result ->> 'stored')::integer <> 0
    or exists (select 1 from public.mc_memories where source_assignment_id = v_p3) then
    raise exception 'Malformed items were stored: %', v_result;
  end if;
  v_result := public.mc_worker_memories(v_key, v_a, jsonb_build_array(
    jsonb_build_object('kind', 'fact', 'content', repeat('y', 10)),
    jsonb_build_object('kind', 'preference', 'content', repeat('z', 500))));
  if (v_result ->> 'stored')::integer <> 2 or not exists (select 1 from public.mc_memories where char_length(content) = 500)
    or not exists (select 1 from public.mc_memories where char_length(content) = 10) then
    raise exception 'Edge sizes were refused: %', v_result;
  end if;

  -- Duplicates (case-insensitive) in the same scope are not stored twice, even across attempts.
  declare v_dup uuid;
  begin
    v_dup := pg_temp.planned_mission(v_owner, v_key, 'Duplicates');
    v_a := pg_temp.submit(v_key, pg_temp.step(v_dup, 'planned_1'));
    v_result := public.mc_worker_memories(v_key, v_a, jsonb_build_array(
      jsonb_build_object('kind', 'fact', 'content', 'Net 30 payment terms apply.'),
      jsonb_build_object('kind', 'fact', 'content', 'NET 30 payment terms apply.')));
    if (v_result ->> 'stored')::integer <> 1 then raise exception 'Duplicate within one call stored: %', v_result; end if;
    v_a := pg_temp.submit(v_key, pg_temp.step(v_dup, 'planned_2'));
    v_result := public.mc_worker_memories(v_key, v_a, '[{"kind":"fact","content":"net 30 payment terms apply."}]');
    if (v_result ->> 'stored')::integer <> 0 then raise exception 'Duplicate across attempts stored: %', v_result; end if;
  end;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Automatic acceptance by the reviewing profile (no owner session) keeps memories as accepted_by auto.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('e', 64);
  v_profiles jsonb := '{"nash":"ready","miku":"ready","sales-revenue-ops":"ready","delivery-client-ops":"ready","finance-back-office":"ready","marketing":"ready","client-success":"ready","engineering-data":"ready","qa":"ready","operations":"ready"}';
  v_e uuid := gen_random_uuid();
  v_m uuid; v_step uuid; v_lease jsonb; v_attempt uuid; v_result jsonb;
begin
  insert into auth.users(id) values (v_owner);
  insert into public.engagements(id, owner, client, project) values (v_e, v_owner, 'Auto Client', 'Build');
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'requestId', gen_random_uuid(),
    'template', 'outbound_prospecting', 'engagementId', v_e, 'title', 'Auto accept'));
  select id into strict v_m from public.mc_missions where owner = v_owner and title = 'Auto accept';
  perform set_config('request.jwt.claim.sub', '', true);

  v_lease := public.mc_worker_lease(v_key, v_profiles, false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  select id into strict v_step from public.mc_assignments where mission_id = v_m and step_key = 'research';
  perform public.mc_worker_record_run(v_key, v_attempt, 'run_research');
  if not public.mc_worker_finish(v_key, v_attempt, 'Research dossier covering the Q1 target accounts in detail.', null) then
    raise exception 'Research finish refused';
  end if;
  v_result := public.mc_worker_memories(v_key, v_attempt, '[{"kind":"fact","content":"Target accounts are mid-market logistics firms."}]');
  if (v_result ->> 'stored')::integer <> 1 or pg_temp.mem('proposed', null, v_step) <> 1 then
    raise exception 'Research memory not proposed: %', v_result;
  end if;

  v_lease := public.mc_worker_lease(v_key, v_profiles, true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'purpose' <> 'review' then raise exception 'Expected a review lease, got %', v_lease; end if;
  perform public.mc_worker_record_run(v_key, v_attempt, 'run_review');
  -- The review run itself still cannot write memories.
  if public.mc_worker_memories(v_key, v_attempt, '[{"kind":"fact","content":"A reviewer must not add this one."}]') ->> 'reason'
    <> 'review_runs_cannot_write_memories' then
    raise exception 'Review run wrote memories';
  end if;
  if not public.mc_worker_review_finish(v_key, v_attempt, jsonb_build_object('decision', 'accept',
    'quote', 'Research dossier covering the Q1', 'reason', 'Covers the accounts.')) then
    raise exception 'Review finish refused';
  end if;
  if (select status from public.mc_assignments where id = v_step) <> 'accepted'
    or pg_temp.mem('active', null, v_step) <> 1
    or (select accepted_by from public.mc_memories where source_assignment_id = v_step) <> 'auto'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_step and action = 'memory_accepted' and actor = 'control_plane') then
    raise exception 'Reviewer acceptance did not activate the memory as auto';
  end if;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Context bounds and ordering.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('f', 64);
  v_e uuid := gen_random_uuid();
  v_m uuid; v_a1 uuid; v_a2 uuid; v_a3 uuid; v_ctx jsonb; v_total integer; i integer; v_id uuid;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.engagements(id, owner, client, project) values (v_e, v_owner, 'Bounds Client', 'Build');
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);
  v_m := pg_temp.planned_mission(v_owner, v_key, 'Bounds', v_e);
  v_a1 := pg_temp.lease(pg_temp.step(v_m, 'planned_1'));
  v_a2 := pg_temp.lease(pg_temp.step(v_m, 'planned_2'));
  v_a3 := pg_temp.lease(pg_temp.step(v_m, 'planned_3'));

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  -- Ten 500-character memories (5,000 characters), backdated so the ordering is explicit.
  for i in 1..10 loop
    v_id := (public.mc_memory_add(v_e, 'fact', lpad(i::text, 3, '0') || repeat('m', 497)) ->> 'id')::uuid;
    update public.mc_memories set created_at = now() - interval '1 hour' + (i || ' minutes')::interval where id = v_id;
  end loop;
  -- An archived memory must never appear.
  v_id := (public.mc_memory_add(v_e, 'fact', 'Archived memory that must not appear.') ->> 'id')::uuid;
  perform public.mc_memory_archive(v_id);

  v_ctx := public.mc_worker_memory_context(v_key, v_a1);
  select coalesce(sum(length(m ->> 'content')), 0) into v_total from jsonb_array_elements(v_ctx -> 'memories') m;
  if jsonb_array_length(v_ctx -> 'memories') <> 8 or v_total <> 4000
    or left(v_ctx -> 'memories' -> 0 ->> 'content', 3) <> '010'
    or left(v_ctx -> 'memories' -> 7 ->> 'content', 3) <> '003'
    or v_ctx::text like '%Archived memory%' then
    raise exception 'Context is not bounded to 4,000 characters newest first: % items, % chars', jsonb_array_length(v_ctx -> 'memories'), v_total;
  end if;

  -- An item that would overflow ends the list (items are never cut); a short newest memory leads.
  v_id := (public.mc_memory_add(v_e, 'decision', 'Short newest decision.') ->> 'id')::uuid;
  v_ctx := public.mc_worker_memory_context(v_key, v_a2);
  select coalesce(sum(length(m ->> 'content')), 0) into v_total from jsonb_array_elements(v_ctx -> 'memories') m;
  if v_ctx -> 'memories' -> 0 ->> 'content' <> 'Short newest decision.' or v_total > 4000
    or jsonb_array_length(v_ctx -> 'memories') <> 8 then
    raise exception 'Newest short memory should lead the bounded list: % items, % chars', jsonb_array_length(v_ctx -> 'memories'), v_total;
  end if;

  -- Another owner's active memory is invisible to this worker key.
  insert into public.mc_memories(owner, profile, kind, content, status, accepted_by)
  values (v_other, 'owner', 'fact', 'Another owner private memory text.', 'active', 'owner');
  v_ctx := public.mc_worker_memory_context(v_key, v_a3);
  if v_ctx::text like '%Another owner%' then raise exception 'Another owner memory reached the context'; end if;

  -- Reserved person/agent scope rows are never injected as engagement context or listed.
  insert into public.mc_memories(owner, engagement_id, subject_kind, subject_id, profile, kind, content, status, accepted_by)
  values (v_owner, v_e, 'person', 'ramon', 'owner', 'preference', 'Reserved person scope memory text.', 'active', 'owner');
  v_ctx := public.mc_worker_memory_context(v_key, v_a1);
  if v_ctx::text like '%Reserved person scope%' then raise exception 'A person-scoped memory reached engagement context'; end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if public.mc_memories_list(v_e, null)::text like '%Reserved person scope%' then
    raise exception 'A person-scoped memory appeared in the engagement list';
  end if;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Owner RPCs and row level security.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_e uuid := gen_random_uuid();
  v_eo uuid := gen_random_uuid();
  v_id uuid; v_oid uuid; v_seen integer;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.engagements(id, owner, client, project) values (v_e, v_owner, 'Mine', 'Build'), (v_eo, v_other, 'Theirs', 'Build');
  insert into public.mc_memories(owner, engagement_id, profile, kind, content, status, accepted_by)
  values (v_other, v_eo, 'owner', 'fact', 'The other owner private fact here.', 'active', 'owner')
  returning id into v_oid;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_id := (public.mc_memory_add(v_e, 'preference', '  Call before emailing about money.  ') ->> 'id')::uuid;
  if not exists (select 1 from public.mc_memories where id = v_id and status = 'active' and accepted_by = 'owner'
      and profile = 'owner' and content = 'Call before emailing about money.' and engagement_id = v_e) then
    raise exception 'Manual memory was not stored active';
  end if;

  -- Invalid input, duplicates and foreign engagements are refused.
  begin perform public.mc_memory_add(v_e, 'secret', 'A long enough sentence here.'); raise exception 'Bad kind accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_memory_add(v_e, 'fact', 'short'); raise exception 'Short text accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_memory_add(v_e, 'fact', repeat('x', 501)); raise exception 'Long text accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_memory_add(v_e, 'preference', 'call before emailing about money.'); raise exception 'Duplicate accepted';
  exception when sqlstate 'MC409' then null; end;
  begin perform public.mc_memory_add(v_eo, 'fact', 'A fact for someone elses client.'); raise exception 'Foreign engagement accepted';
  exception when sqlstate 'P0002' then null; end;

  -- Edit, then archive; the edit rules hold.
  perform public.mc_memory_update(v_id, 'Call before emailing about invoices.');
  if (select content from public.mc_memories where id = v_id) <> 'Call before emailing about invoices.' then
    raise exception 'Edit did not change the content';
  end if;
  begin perform public.mc_memory_update(v_id, 'tiny'); raise exception 'Short edit accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_memory_update(v_oid, 'Trying to edit another owners memory.'); raise exception 'Foreign edit accepted';
  exception when sqlstate 'P0002' then null; end;
  begin perform public.mc_memory_archive(v_oid); raise exception 'Foreign archive accepted';
  exception when sqlstate 'P0002' then null; end;
  perform public.mc_memory_archive(v_id);
  if (select status || (archived_at is not null)::text from public.mc_memories where id = v_id) <> 'archivedtrue' then
    raise exception 'Archive did not retire the memory';
  end if;
  begin perform public.mc_memory_archive(v_id); raise exception 'Double archive accepted';
  exception when sqlstate 'MC409' then null; end;
  begin perform public.mc_memory_update(v_id, 'Editing an archived memory fails.'); raise exception 'Archived edit accepted';
  exception when sqlstate 'MC409' then null; end;
  if (select content from public.mc_memories where id = v_oid) <> 'The other owner private fact here.' then
    raise exception 'Another owner memory was changed';
  end if;

  -- The list filters by status and never shows another owner's rows.
  if jsonb_array_length(public.mc_memories_list(null, 'archived')) <> 1
    or public.mc_memories_list(null, null)::text like '%other owner%' then
    raise exception 'Owner list is wrong';
  end if;
  begin perform public.mc_memories_list(null, 'bogus'); raise exception 'Bad status accepted';
  exception when sqlstate '22023' then null; end;

  -- Row level security: an authenticated session sees only its own rows and cannot write directly.
  set local role authenticated;
  select count(*) into v_seen from public.mc_memories;
  if v_seen <> 1 then raise exception 'Owner saw % rows, expected 1', v_seen; end if;
  begin
    insert into public.mc_memories(owner, profile, kind, content, status, accepted_by)
    values (v_owner, 'owner', 'fact', 'Direct insert must be refused.', 'active', 'owner');
    raise exception 'Direct insert allowed';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  set local role authenticated;
  select count(*) into v_seen from public.mc_memories;
  if v_seen <> 1 or exists (select 1 from public.mc_memories where owner = v_owner) then
    raise exception 'Other owner saw the wrong rows (%)', v_seen;
  end if;
  reset role;

  -- No session: the owner RPCs refuse.
  perform set_config('request.jwt.claim.sub', '', true);
  begin perform public.mc_memory_add(null, 'fact', 'No session should refuse this.'); raise exception 'Anonymous add accepted';
  exception when sqlstate '28000' then null; end;
  begin perform public.mc_memories_list(null, null); raise exception 'Anonymous list accepted';
  exception when insufficient_privilege then null; end;
end
$test$;

rollback;
