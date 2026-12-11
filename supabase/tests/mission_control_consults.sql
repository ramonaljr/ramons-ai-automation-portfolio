-- Run after the Mission Control migrations including 20261208000300. Test data is rolled back.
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


-- Simulates the worker leasing an assignment: the assignment goes in progress (unless it already is)
-- and a running attempt with a run id exists for its current version.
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

-- A custom mission whose plan (auto-accepted) has three independent ready steps:
-- planned_1 marketing, planned_2 qa, planned_3 sales-revenue-ops. Returns the mission id.
create function pg_temp.planned_mission(p_owner uuid, p_key text, p_title text) returns uuid
language plpgsql as $f$
declare v_m uuid; v_rp uuid; v_attempt uuid;
begin
  v_m := pg_temp.new_mission(p_owner, p_title);
  perform pg_temp.nash_brief(v_m);
  select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
  v_attempt := pg_temp.lease(v_rp);
  if not public.mc_worker_finish(p_key, v_attempt,
    '{"steps":[{"profile":"marketing","title":"Draft positioning","instructions":"Draft it","dependsOn":[]},{"profile":"qa","title":"Check claims","instructions":"Check them","dependsOn":[]},{"profile":"sales-revenue-ops","title":"Size the deal","instructions":"Size it","dependsOn":[]}]}',
    null) then
    raise exception 'Plan finish refused';
  end if;
  if (select status from public.mc_assignments where id = v_rp) <> 'accepted'
    or (select count(*) from public.mc_assignments where mission_id = v_m and step_key like 'planned_%' and status = 'ready') <> 3 then
    raise exception 'Auto-accepted plan did not create three ready steps';
  end if;
  return v_m;
end $f$;

create function pg_temp.step(p_mission uuid, p_key text) returns uuid
language sql as $f$ select id from public.mc_assignments where mission_id = p_mission and step_key = p_key $f$;

-- ---------------------------------------------------------------------------------------------
-- Privileges, then the happy path including everything a consult child may not do.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('a', 64);
  v_m uuid; v_p uuid; v_a uuid; v_child uuid; v_cattempt uuid; v_consult uuid; v_result jsonb;
  v_version integer; v_ctx jsonb; v_count integer;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);

  if has_function_privilege('authenticated', 'public.mc_worker_consult(text,uuid,text,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_worker_consult_context(text,uuid)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_consult(text,uuid,text,text)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_consult_context(text,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_consult_cancel(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_consult_cancel(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_consults_list(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_consults_list(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_consult_resolve()', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.mc_consults', 'INSERT')
    or has_table_privilege('authenticated', 'public.mc_consults', 'UPDATE')
    or has_table_privilege('anon', 'public.mc_consults', 'SELECT') then
    raise exception 'Invalid consult grants';
  end if;

  -- An invalid worker credential is refused outright.
  begin
    perform public.mc_worker_consult(repeat('b', 64), gen_random_uuid(), 'qa', 'Is this claim supported?');
    raise exception 'Invalid key opened a consult';
  exception when sqlstate '42501' then null; end;

  v_m := pg_temp.planned_mission(v_owner, v_key, 'Happy path');
  v_p := pg_temp.step(v_m, 'planned_1');
  v_a := pg_temp.lease(v_p);

  v_result := public.mc_worker_consult(v_key, v_a, 'qa', '  Does the 40 percent claim hold against the supplied study?  ');
  if (v_result ->> 'ok')::boolean is not true then raise exception 'Valid consult refused: %', v_result; end if;
  v_consult := (v_result ->> 'consultId')::uuid;
  select child_assignment_id into strict v_child from public.mc_consults where id = v_consult;

  if (select status from public.mc_consults where id = v_consult) <> 'open'
    or (select question from public.mc_consults where id = v_consult) <> 'Does the 40 percent claim hold against the supplied study?'
    or (select status from public.mc_assignments where id = v_p) <> 'in_progress'
    or (select status from public.mc_hermes_attempts where id = v_a) <> 'submitted'
    or (select step_key || '/' || assignee || '/' || execution_mode || '/' || status from public.mc_assignments where id = v_child)
      <> 'consult_1/qa/worker/ready'
    or (select department from public.mc_assignments where id = v_child) <> 'Quality Assurance'
    or (select instructions from public.mc_assignments where id = v_child) not like '%40 percent claim%'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_p and action = 'consult_requested' and actor = 'marketing')
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_child and action = 'consult_opened') then
    raise exception 'Consult did not create an open consult, a ready child and a waiting parent';
  end if;

  -- Repeating the call for the same attempt is idempotent.
  v_result := public.mc_worker_consult(v_key, v_a, 'qa', 'Does the 40 percent claim hold against the supplied study?');
  if (v_result ->> 'ok')::boolean is not true or (v_result ->> 'consultId')::uuid <> v_consult
    or (select count(*) from public.mc_consults where mission_id = v_m) <> 1
    or (select count(*) from public.mc_assignments where mission_id = v_m and step_key like 'consult_%') <> 1 then
    raise exception 'Repeated consult call was not idempotent';
  end if;

  -- The parent is not leasable while waiting, and the owner sees the consult in the list.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if jsonb_array_length(public.mc_consults_list(v_m)) <> 1
    or public.mc_consults_list(v_m) -> 0 ->> 'status' <> 'open'
    or public.mc_consults_list(v_m) -> 0 ->> 'targetProfile' <> 'qa' then
    raise exception 'Owner consult list is wrong';
  end if;

  -- The consult child is a normal lease and receives who asked and what.
  v_cattempt := pg_temp.lease(v_child);
  v_ctx := public.mc_worker_consult_context(v_key, v_cattempt);
  if v_ctx -> 'consultFor' ->> 'from' <> 'marketing'
    or v_ctx -> 'consultFor' ->> 'question' not like 'Does the 40 percent%' or v_ctx ? 'consultAnswers' then
    raise exception 'Consult child context is wrong: %', v_ctx;
  end if;

  -- The child answers and tries to stage an action and a library entry: both are discarded, the
  -- answer is accepted without owner review, and the parent is ready again.
  if not public.mc_worker_finish(v_key, v_cattempt, 'The study supports 31 percent, not 40.', null, null, null,
    '[{"actionType":"email_draft","title":"Send the claim to the client"}]'::jsonb,
    '{"title":"Claim check","kind":"sop","content":"Always recompute"}'::jsonb) then
    raise exception 'Consult child finish refused';
  end if;
  if (select status from public.mc_consults where id = v_consult) <> 'answered'
    or (select answer from public.mc_consults where id = v_consult) <> 'The study supports 31 percent, not 40.'
    or (select status from public.mc_assignments where id = v_child) <> 'accepted'
    or (select proposed_library_entry from public.mc_assignments where id = v_child) is not null
    or exists (select 1 from public.mc_actions where mission_id = v_m)
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_child and action = 'consult_actions_dropped')
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_child and action = 'consult_accepted')
    or exists (select 1 from public.mc_mission_events where assignment_id = v_child and action = 'action_pending')
    or (select status from public.mc_assignments where id = v_p) <> 'ready'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_p and action = 'consult_answered') then
    raise exception 'Consult answer was not recorded correctly';
  end if;

  -- The parent's next lease carries the answer, bounded; the child never appears in its evidence.
  v_a := pg_temp.lease(v_p);
  v_ctx := public.mc_worker_consult_context(v_key, v_a);
  if jsonb_array_length(v_ctx -> 'consultAnswers') <> 1
    or v_ctx -> 'consultAnswers' -> 0 ->> 'profile' <> 'qa'
    or v_ctx -> 'consultAnswers' -> 0 ->> 'status' <> 'answered'
    or v_ctx -> 'consultAnswers' -> 0 ->> 'answer' <> 'The study supports 31 percent, not 40.'
    or v_ctx ? 'consultFor' then
    raise exception 'Parent consult answers are wrong: %', v_ctx;
  end if;

  -- A normal step still stages its actions: the drop applies only to a consult child.
  if not public.mc_worker_finish(v_key, v_a, 'Positioning draft using 31 percent.', null, null, null,
    '[{"actionType":"email_draft","title":"Draft the positioning email"}]'::jsonb) then
    raise exception 'Parent finish refused';
  end if;
  if (select count(*) from public.mc_actions where mission_id = v_m) <> 1 then
    raise exception 'A normal step lost its proposed action';
  end if;

  -- Another step with no consult gets no consult context.
  if public.mc_worker_consult_context(v_key, pg_temp.lease(pg_temp.step(v_m, 'planned_3'))) is not null then
    raise exception 'Context returned for a step with no consults';
  end if;

  -- A long answer is bounded to 8,000 characters in total with its question.
  declare v_m2 uuid; v_p2 uuid; v_c2 uuid; v_att uuid; v_catt uuid; v_len integer;
  begin
    v_m2 := pg_temp.planned_mission(v_owner, v_key, 'Bounded answers');
    v_p2 := pg_temp.step(v_m2, 'planned_1');
    v_att := pg_temp.lease(v_p2);
    v_result := public.mc_worker_consult(v_key, v_att, 'qa', repeat('q', 1500));
    select child_assignment_id into strict v_c2 from public.mc_consults where id = (v_result ->> 'consultId')::uuid;
    v_catt := pg_temp.lease(v_c2);
    if not public.mc_worker_finish(v_key, v_catt, repeat('a', 16000), null) then raise exception 'Long answer refused'; end if;
    v_ctx := public.mc_worker_consult_context(v_key, pg_temp.lease(v_p2));
    v_len := length(v_ctx -> 'consultAnswers' -> 0 ->> 'question') + length(v_ctx -> 'consultAnswers' -> 0 ->> 'answer');
    if v_len > 8000 or length(v_ctx -> 'consultAnswers' -> 0 ->> 'answer') = 0 then
      raise exception 'Consult answers were not bounded (% characters)', v_len;
    end if;
  end;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Limits: self, roster, question size, reviews, planning steps, one open, three per mission, depth.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('c', 64);
  v_m uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid; v_a uuid; v_result jsonb; v_child uuid; v_reason text;
  v_q constant text := 'Please confirm the numbers behind this claim.';
  v_rp uuid; v_review uuid;
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);

  v_m := pg_temp.planned_mission(v_owner, v_key, 'Limits');
  v_p1 := pg_temp.step(v_m, 'planned_1');
  v_p2 := pg_temp.step(v_m, 'planned_2');
  v_p3 := pg_temp.step(v_m, 'planned_3');
  v_a := pg_temp.lease(v_p1);

  -- Refusals that never open anything.
  for v_reason, v_result in
    select * from (values
      ('self_consult', public.mc_worker_consult(v_key, v_a, 'marketing', v_q)),
      ('profile_not_allowed', public.mc_worker_consult(v_key, v_a, 'nash', v_q)),
      ('profile_not_allowed', public.mc_worker_consult(v_key, v_a, 'miku', v_q)),
      ('profile_not_allowed', public.mc_worker_consult(v_key, v_a, 'evil', v_q)),
      ('invalid_question', public.mc_worker_consult(v_key, v_a, 'qa', 'too short')),
      ('invalid_question', public.mc_worker_consult(v_key, v_a, 'qa', repeat('q', 1501))),
      ('invalid_question', public.mc_worker_consult(v_key, v_a, 'qa', E'Is the claim\u0007 supported?')),
      ('attempt_not_found', public.mc_worker_consult(v_key, gen_random_uuid(), 'qa', v_q))
    ) t(reason, result)
  loop
    if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> v_reason then
      raise exception 'Expected refusal %, got %', v_reason, v_result;
    end if;
  end loop;
  if exists (select 1 from public.mc_consults where mission_id = v_m)
    or exists (select 1 from public.mc_assignments where mission_id = v_m and step_key like 'consult_%')
    or (select status from public.mc_assignments where id = v_p1) <> 'in_progress'
    or (select status from public.mc_hermes_attempts where id = v_a) <> 'running' then
    raise exception 'A refused consult changed state';
  end if;

  -- A review run can never consult.
  v_review := pg_temp.lease(v_p1, 'review');
  v_result := public.mc_worker_consult(v_key, v_review, 'qa', v_q);
  if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'review_runs_cannot_consult' then
    raise exception 'Review run opened a consult: %', v_result;
  end if;

  -- route_plan and replan steps cannot consult (plan materialization needs them alone).
  declare v_m2 uuid; v_rp2 uuid;
  begin
    v_m2 := pg_temp.new_mission(v_owner, 'Planning step');
    perform pg_temp.nash_brief(v_m2);
    select id into strict v_rp2 from public.mc_assignments where mission_id = v_m2 and step_key = 'route_plan';
    v_result := public.mc_worker_consult(v_key, pg_temp.lease(v_rp2), 'qa', v_q);
    if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'planning_steps_cannot_consult' then
      raise exception 'route_plan opened a consult: %', v_result;
    end if;
  end;

  -- p2 takes a consult and gets its answer, so it is ready again. An attempt that belonged to the
  -- earlier lease (the assignment moved on) can no longer open another consult.
  v_a := pg_temp.lease(v_p2);
  v_result := public.mc_worker_consult(v_key, v_a, 'marketing', v_q);
  if (v_result ->> 'ok')::boolean is not true then raise exception 'Current attempt refused: %', v_result; end if;
  select child_assignment_id into strict v_child from public.mc_consults where mission_id = v_m and parent_assignment_id = v_p2;
  if not public.mc_worker_finish(v_key, pg_temp.lease(v_child), 'Marketing says the claim is fine.', null) then
    raise exception 'Child finish refused';
  end if;
  if (select status from public.mc_assignments where id = v_p2) <> 'ready' then raise exception 'Parent did not resume'; end if;
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id)
  select id, version, assignee, now() + interval '5 minutes', 'running', 'run_stale'
  from public.mc_assignments where id = v_p2 returning id into v_a;
  v_result := public.mc_worker_consult(v_key, v_a, 'marketing', v_q);
  if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'attempt_not_current' then
    raise exception 'A superseded attempt opened a consult: %', v_result;
  end if;

  -- One open consult per assignment: p1 opens one, a second attempt on p1 is refused.
  v_a := (select id from public.mc_hermes_attempts where assignment_id = v_p1 and purpose = 'assignment');
  v_result := public.mc_worker_consult(v_key, v_a, 'qa', v_q);
  if (v_result ->> 'ok')::boolean is not true then raise exception 'First consult refused: %', v_result; end if;
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id)
  select id, version, assignee, now() + interval '5 minutes', 'running', 'run_second'
  from public.mc_assignments where id = v_p1 returning id into v_a;
  v_result := public.mc_worker_consult(v_key, v_a, 'sales-revenue-ops', v_q);
  if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'open_consult' then
    raise exception 'Second open consult was allowed: %', v_result;
  end if;

  -- Depth one: the open consult's child cannot consult.
  select child_assignment_id into strict v_child from public.mc_consults where mission_id = v_m and parent_assignment_id = v_p1;
  v_result := public.mc_worker_consult(v_key, pg_temp.lease(v_child), 'marketing', v_q);
  if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'consult_depth' then
    raise exception 'A consult consulted: %', v_result;
  end if;

  -- Three per mission: p3 takes the third, then a fourth from the resumed p2 is refused.
  v_result := public.mc_worker_consult(v_key, pg_temp.lease(v_p3), 'qa', v_q);
  if (v_result ->> 'ok')::boolean is not true then raise exception 'Third consult refused: %', v_result; end if;
  if (select count(*) from public.mc_consults where mission_id = v_m) <> 3 then raise exception 'Expected three consults'; end if;
  v_result := public.mc_worker_consult(v_key, pg_temp.lease(v_p2), 'sales-revenue-ops', v_q);
  if (v_result ->> 'ok')::boolean is not false or v_result ->> 'reason' <> 'mission_limit' then
    raise exception 'Fourth consult in a mission was allowed: %', v_result;
  end if;
  if (select count(*) from public.mc_consults where mission_id = v_m) <> 3
    or (select count(*) from public.mc_assignments where mission_id = v_m and step_key like 'consult_%') <> 3 then
    raise exception 'Fourth consult left rows behind';
  end if;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- A blocked child resumes the parent with the reason; so does an owner block; an unusable answer
-- is treated as declined.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('d', 64);
  v_q constant text := 'Please confirm the numbers behind this claim.';
  v_m uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid; v_a uuid; v_child uuid; v_consult uuid; v_ctx jsonb;
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);
  v_m := pg_temp.planned_mission(v_owner, v_key, 'Blocked child');
  v_p1 := pg_temp.step(v_m, 'planned_1');
  v_p2 := pg_temp.step(v_m, 'planned_2');
  v_p3 := pg_temp.step(v_m, 'planned_3');

  -- Worker block for missing evidence.
  v_consult := (public.mc_worker_consult(v_key, pg_temp.lease(v_p1), 'qa', v_q) ->> 'consultId')::uuid;
  select child_assignment_id into strict v_child from public.mc_consults where id = v_consult;
  if not public.mc_worker_finish(v_key, pg_temp.lease(v_child), null, 'missing_evidence', 'No study was attached') then
    raise exception 'Child block refused';
  end if;
  if (select status from public.mc_consults where id = v_consult) <> 'declined'
    or (select decline_reason from public.mc_consults where id = v_consult) <> 'Missing evidence: No study was attached'
    or (select answer from public.mc_consults where id = v_consult) is not null
    or (select status from public.mc_assignments where id = v_child) <> 'blocked'
    or (select status from public.mc_assignments where id = v_p1) <> 'ready'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_p1 and action = 'consult_declined'
      and note like '%No study was attached%') then
    raise exception 'A blocked consult child did not resume the parent with its reason';
  end if;
  v_ctx := public.mc_worker_consult_context(v_key, pg_temp.lease(v_p1));
  if v_ctx -> 'consultAnswers' -> 0 ->> 'status' <> 'declined'
    or v_ctx -> 'consultAnswers' -> 0 ->> 'reason' <> 'Missing evidence: No study was attached'
    or v_ctx -> 'consultAnswers' -> 0 ? 'answer' then
    raise exception 'Declined consult context is wrong: %', v_ctx;
  end if;

  -- Owner blocks a waiting child.
  v_consult := (public.mc_worker_consult(v_key, pg_temp.lease(v_p2), 'marketing', v_q) ->> 'consultId')::uuid;
  select child_assignment_id into strict v_child from public.mc_consults where id = v_consult;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'block', 'missionId', v_m, 'assignmentId', v_child,
    'expectedVersion', (select version from public.mc_assignments where id = v_child), 'note', 'Not worth the spend'));
  if (select status from public.mc_consults where id = v_consult) <> 'declined'
    or (select decline_reason from public.mc_consults where id = v_consult) <> 'Not worth the spend'
    or (select status from public.mc_assignments where id = v_p2) <> 'ready' then
    raise exception 'Owner block of a consult child did not decline the consult';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- An expired child lease (the worker reconciliation path) declines the consult too.
  v_consult := (public.mc_worker_consult(v_key, pg_temp.lease(v_p3), 'marketing', v_q) ->> 'consultId')::uuid;
  select child_assignment_id into strict v_child from public.mc_consults where id = v_consult;
  v_a := pg_temp.lease(v_child);
  update public.mc_hermes_attempts set lease_until = now() - interval '1 minute' where id = v_a;
  perform public.mc_worker_lease(v_key, '{"nash":"ready"}'::jsonb, false);
  if (select status from public.mc_consults where id = v_consult) <> 'declined'
    or (select status from public.mc_assignments where id = v_p3) <> 'ready'
    or (select status from public.mc_assignments where id = v_child) <> 'blocked' then
    raise exception 'An expired consult child did not decline the consult';
  end if;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Owner cancel, ownership, and a late child result after cancel.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('e', 64);
  v_q constant text := 'Please confirm the numbers behind this claim.';
  v_m uuid; v_p uuid; v_child uuid; v_consult uuid; v_cattempt uuid;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);
  v_m := pg_temp.planned_mission(v_owner, v_key, 'Cancel');
  v_p := pg_temp.step(v_m, 'planned_1');
  v_consult := (public.mc_worker_consult(v_key, pg_temp.lease(v_p), 'qa', v_q) ->> 'consultId')::uuid;
  select child_assignment_id into strict v_child from public.mc_consults where id = v_consult;
  v_cattempt := pg_temp.lease(v_child);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_consult_cancel(v_consult);
    raise exception 'Another owner cancelled the consult';
  exception when sqlstate 'P0002' then null; end;
  if jsonb_array_length(public.mc_consults_list(null)) <> 0 then raise exception 'Cross-owner consult leak'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.mc_consult_cancel(v_consult);
    raise exception 'Anonymous caller cancelled the consult';
  exception when sqlstate '28000' then null; end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_consult_cancel(v_consult);
  if (select status from public.mc_consults where id = v_consult) <> 'declined'
    or (select decline_reason from public.mc_consults where id = v_consult) <> 'Cancelled by the owner.'
    or (select status from public.mc_assignments where id = v_child) <> 'blocked'
    or (select status from public.mc_assignments where id = v_p) <> 'ready'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_p and action = 'consult_cancelled') then
    raise exception 'Owner cancel did not decline the consult and resume the parent';
  end if;
  begin
    perform public.mc_consult_cancel(v_consult);
    raise exception 'A closed consult was cancelled twice';
  exception when sqlstate 'MC409' then null; end;

  -- The child's late result cannot record an answer after the cancel.
  perform set_config('request.jwt.claim.sub', '', true);
  if public.mc_worker_finish(v_key, v_cattempt, 'Too late.', null) then raise exception 'Late child result was accepted'; end if;
  if (select status from public.mc_consults where id = v_consult) <> 'declined'
    or (select answer from public.mc_consults where id = v_consult) is not null then
    raise exception 'A late result changed a cancelled consult';
  end if;

  -- Row level security: the owner reads their consults directly, others see nothing, anon nothing.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if (select count(*) from public.mc_consults) <> 1 then raise exception 'Owner cannot read their consult'; end if;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  if (select count(*) from public.mc_consults) <> 0 then raise exception 'Consult visible to another owner'; end if;
  reset role;
end
$test$;

-- ---------------------------------------------------------------------------------------------
-- Existing behaviours still work next to consults: route_plan auto-accept (the trigger chain) and a
-- consulting step is never removed by a replan.
-- ---------------------------------------------------------------------------------------------
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('f', 64);
  v_q constant text := 'Please confirm the numbers behind this claim.';
  v_m uuid; v_p1 uuid; v_p2 uuid; v_replan uuid; v_attempt uuid;
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);

  v_m := pg_temp.planned_mission(v_owner, v_key, 'Replan next to a consult');
  if not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'auto_accepted_plan') then
    raise exception 'route_plan auto-accept stopped working';
  end if;
  v_p1 := pg_temp.step(v_m, 'planned_1');
  v_p2 := pg_temp.step(v_m, 'planned_2');
  perform public.mc_worker_consult(v_key, pg_temp.lease(v_p1), 'qa', v_q);
  -- planned_2 blocks for missing evidence: auto-replan opens, Nash revises, the plan is auto-accepted.
  if not public.mc_worker_finish(v_key, pg_temp.lease(v_p2), null, 'missing_evidence', 'The export is missing') then
    raise exception 'Block refused';
  end if;
  select id into v_replan from public.mc_assignments where mission_id = v_m and step_key = 'replan';
  if v_replan is null then raise exception 'Auto-replan did not open next to a consult'; end if;
  v_attempt := pg_temp.lease(v_replan);
  if not public.mc_worker_finish(v_key, v_attempt,
    '{"steps":[{"profile":"operations","title":"Get the export another way","instructions":"Find it","dependsOn":[]}]}', null) then
    raise exception 'Replan finish refused';
  end if;
  if (select status from public.mc_assignments where id = v_replan) <> 'accepted' then
    raise exception 'Replan was not auto-accepted';
  end if;
  -- The consulting step (in progress, waiting for its answer) survived the replan with its consult.
  if (select status from public.mc_assignments where id = v_p1) <> 'in_progress'
    or (select count(*) from public.mc_consults where mission_id = v_m and status = 'open') <> 1 then
    raise exception 'A replan removed or changed a consulting step';
  end if;
end
$test$;

rollback;
