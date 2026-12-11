-- Run after the Mission Control migrations including 20261209000400. Test data is rolled back.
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
declare v_attempt uuid; v_prev text := current_setting('request.jwt.claim.sub', true);
begin
  perform set_config('request.jwt.claim.sub', '', true);
  update public.mc_assignments set status = 'in_progress', version = version + 1
  where id = p_assignment and status <> 'in_progress';
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id, purpose)
  select id, version, assignee, now() + interval '5 minutes', 'running', 'run_test', p_purpose
  from public.mc_assignments where id = p_assignment returning id into v_attempt;
  perform set_config('request.jwt.claim.sub', coalesce(v_prev, ''), true);
  return v_attempt;
end $f$;

-- A custom mission whose plan is auto-accepted into three ready steps (marketing, qa, sales-revenue-ops).
create function pg_temp.planned_mission(p_owner uuid, p_key text, p_title text) returns uuid
language plpgsql as $f$
declare v_m uuid; v_rp uuid; v_attempt uuid;
begin
  perform set_config('request.jwt.claim.sub', p_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'custom_mission',
    'requestId', gen_random_uuid(), 'title', p_title, 'objective', 'Plan it'));
  select id into strict v_m from public.mc_missions where owner = p_owner and title = p_title;
  perform pg_temp.nash_brief(v_m);
  select id into strict v_rp from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';
  v_attempt := pg_temp.lease(v_rp);
  if not public.mc_worker_finish(p_key, v_attempt,
    '{"steps":[{"profile":"marketing","title":"Draft positioning","instructions":"Draft it","dependsOn":[]},{"profile":"qa","title":"Check claims","instructions":"Check them","dependsOn":[]},{"profile":"sales-revenue-ops","title":"Size the deal","instructions":"Size it","dependsOn":[]}]}',
    null) then
    raise exception 'Plan finish refused';
  end if;
  return v_m;
end $f$;

create function pg_temp.step(p_mission uuid, p_key text) returns uuid
language sql as $f$ select id from public.mc_assignments where mission_id = p_mission and step_key = p_key $f$;

-- Lease a step by hand and finish it with an output; returns the attempt.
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

-- One real worker lease on the pool, with its run recorded so it can finish.
create function pg_temp.pool_lease(p_key text) returns jsonb
language plpgsql as $f$
declare v_lease jsonb; v_prev text := current_setting('request.jwt.claim.sub', true);
begin
  perform set_config('request.jwt.claim.sub', '', true);
  v_lease := public.mc_worker_lease(p_key,
    '{"t-1":"ready","t-2":"ready","t-3":"ready","t-4":"ready"}'::jsonb, false);
  if v_lease is not null then
    perform public.mc_worker_record_run(p_key, (v_lease ->> 'attemptId')::uuid, 'run_pool_' || substr(v_lease ->> 'attemptId', 1, 8));
  end if;
  perform set_config('request.jwt.claim.sub', coalesce(v_prev, ''), true);
  return v_lease;
end $f$;

create function pg_temp.run_status(p_assignment uuid) returns text
language sql as $f$ select status from public.mc_task_agent_runs where assignment_id = p_assignment $f$;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('c', 64);
  v_tool_key text := repeat('d', 64);
  v_nash uuid;
  v_t1 uuid;
  v_cap uuid; v_cap2 uuid; v_cap3 uuid; v_cap_other uuid;
  v_m uuid; v_m2 uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_s1 uuid; v_s2 uuid; v_s3 uuid; v_s4 uuid; v_s5 uuid; v_s6 uuid;
  v_a uuid; v_a2 uuid;
  v_run uuid; v_run2 uuid; v_run3 uuid;
  v_result jsonb; v_lease jsonb; v_lease2 jsonb; v_lease3 jsonb; v_lease4 jsonb;
  v_n integer;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest, max_concurrent) values (v_owner, sha256(convert_to(v_key, 'UTF8')), 5);
  insert into public.mc_tool_log_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_tool_key, 'UTF8')));
  select id into v_nash from public.mc_agents where owner = v_owner and slug = 'nash';
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);

  -- ---- The pool: four generic profiles per owner, kind task, draft until onboarded.
  if (select count(*) from public.mc_agents where owner = v_owner and kind = 'task') <> 4
    or (select array_agg(hermes_profile order by sort_order) from public.mc_agents where owner = v_owner and kind = 'task')
      is distinct from array['mc-t-1', 'mc-t-2', 'mc-t-3', 'mc-t-4']
    or exists (select 1 from public.mc_agents where owner = v_owner and kind = 'task'
      and (status <> 'draft' or tool_policy <> 'read_safe_write' or cardinality(tool_allowlist) <> 10 or allow_api_fallback))
    or (select count(*) from public.mc_agent_instructions i join public.mc_agents g on g.id = i.agent_id
      where g.owner = v_owner and g.kind = 'task' and i.version = 1) <> 4
    or (select count(*) from public.mc_agent_events where owner = v_owner and event = 'pool_seeded') <> 4 then
    raise exception 'The task pool was not seeded correctly';
  end if;
  perform public.mc_agent_seed(v_owner);
  if (select count(*) from public.mc_agents where owner = v_owner and kind = 'task') <> 4 then
    raise exception 'Reseeding changed the pool';
  end if;
  if (select count(*) from public.mc_agents where owner = v_other and kind = 'task') <> 4 then
    raise exception 'Every owner gets a pool';
  end if;

  -- Privileges: owner RPCs for the session, worker doors for the key, nothing internal for anyone.
  if has_function_privilege('anon', 'public.mc_capability_save(jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_capability_approve(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_capability_set_auto_accept(uuid,boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_task_agent_start(uuid,uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_task_agent_decide(uuid,boolean,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_capabilities_overview()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_capability_save(jsonb)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_task_agent_decide(uuid,boolean,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_capabilities_overview()', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_spawn(text,uuid,jsonb)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_capability_catalog(text)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_tool_allowed(uuid,text,uuid,text)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_tool_allowed_record(uuid,uuid,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_worker_spawn(text,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_tool_allowed(uuid,text,uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_task_materialize(uuid,text,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_task_materialize(uuid,text,boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_task_free_slot(uuid,jsonb)', 'EXECUTE') then
    raise exception 'Unexpected capability privileges';
  end if;

  -- ---- Catalog: draft, approve, immutable, versions, auto-accept.
  begin
    perform public.mc_capability_save('{"slug":"bad","title":"Bad","department":"HR","instructions":"Do the work carefully and report.","toolAllowlist":["gmail_send"]}');
    raise exception 'An unapproved tool was accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.mc_capability_save('{"slug":"qa","title":"Collides","department":"HR","instructions":"Do the work carefully and report."}');
    raise exception 'A capability named like an agent was accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.mc_capability_save('{"slug":"short","title":"Short","department":"HR","instructions":"Too short"}');
    raise exception 'Short instructions were accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.mc_capability_save('{"slug":"x","title":"X","department":"HR","instructions":"Do the work carefully and report.","unknown":1}');
    raise exception 'An unknown key was accepted';
  exception when sqlstate '22023' then null; end;

  v_result := public.mc_capability_save('{"slug":"hr-screen","title":"HR screening","department":"HR","instructions":"Screen the candidate notes against the role and report concerns.","toolAllowlist":["crm_lookup","drive_read"],"modelTier":"fast","defaultTokenBudget":50000}');
  v_cap := (v_result ->> 'id')::uuid;
  if v_result ->> 'status' <> 'draft' or (v_result ->> 'version')::integer <> 1 then raise exception 'Draft not created: %', v_result; end if;
  begin
    perform public.mc_capability_save('{"slug":"hr-screen","title":"Again","department":"HR","instructions":"Do the work carefully and report."}');
    raise exception 'A duplicate name was accepted';
  exception when sqlstate 'MC409' then null; end;
  v_result := public.mc_capability_save(jsonb_build_object('capabilityId', v_cap, 'title', 'HR screening v1', 'toolAllowlist', '["crm_lookup","drive_read","sheet_read"]'::jsonb));
  if (select title from public.mc_capabilities where id = v_cap) <> 'HR screening v1'
    or (select cardinality(tool_allowlist) from public.mc_capabilities where id = v_cap) <> 3 then
    raise exception 'The draft was not edited in place';
  end if;

  -- A draft cannot be spawned or started.
  begin perform public.mc_capability_set_auto_accept(v_cap, true); raise exception 'Auto-accept on a draft';
  exception when sqlstate 'MC409' then null; end;
  v_m := pg_temp.planned_mission(v_owner, v_key, 'Task agent mission');
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  begin perform public.mc_task_agent_start(v_m, v_cap, 'Screen the three candidate notes.'); raise exception 'A draft capability was started';
  exception when sqlstate 'MC409' then null; end;

  -- Another owner cannot see, approve or start it.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin perform public.mc_capability_approve(v_cap); raise exception 'Another owner approved my capability';
  exception when no_data_found then null; end;
  if jsonb_array_length(public.mc_capabilities_overview() -> 'capabilities') <> 0 then raise exception 'Cross-owner catalog leak'; end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  perform public.mc_capability_approve(v_cap);
  if (select status from public.mc_capabilities where id = v_cap) <> 'approved' then raise exception 'Not approved'; end if;
  begin perform public.mc_capability_approve(v_cap); raise exception 'Approved twice';
  exception when sqlstate 'MC409' then null; end;
  begin
    update public.mc_capabilities set instructions = 'Quietly changed instructions for the capability.' where id = v_cap;
    raise exception 'An approved capability was edited in place';
  exception when sqlstate 'MC409' then null; end;
  begin
    update public.mc_capabilities set tool_allowlist = array['gmail_create_draft'] where id = v_cap;
    raise exception 'An approved tool list was widened in place';
  exception when sqlstate 'MC409' then null; end;
  begin
    update public.mc_capabilities set tool_allowlist = array['send_email'] where id = v_cap;
    raise exception 'A tool outside the constant list was accepted';
  exception when check_violation or sqlstate 'MC409' then null; end;

  -- Editing an approved capability makes the next version a draft; the approved one keeps running.
  v_result := public.mc_capability_save(jsonb_build_object('capabilityId', v_cap, 'instructions', 'Screen the candidate notes and also draft a polite reply to the recruiter.', 'toolAllowlist', '["crm_lookup","gmail_create_draft"]'::jsonb));
  v_cap2 := (v_result ->> 'id')::uuid;
  if (v_result ->> 'version')::integer <> 2 or v_result ->> 'status' <> 'draft' or v_cap2 = v_cap
    or (select status from public.mc_capabilities where id = v_cap) <> 'approved' then
    raise exception 'The new version was not a draft next to the approved one: %', v_result;
  end if;
  begin perform public.mc_capability_save(jsonb_build_object('capabilityId', v_cap, 'title', 'Another')); raise exception 'A second draft was created';
  exception when sqlstate 'MC409' then null; end;

  -- Auto-accept is a per-capability setting, default off.
  if (select auto_accept from public.mc_capabilities where id = v_cap) then raise exception 'Auto-accept must default to off'; end if;

  -- ---- Owner start: an approved capability gives a ready task step, no further approval needed.
  v_result := public.mc_task_agent_start(v_m, v_cap, 'Screen the three candidate notes.');
  v_s1 := (v_result ->> 'assignmentId')::uuid;
  v_run := (v_result ->> 'runId')::uuid;
  if (select assignee || '/' || status || '/' || execution_mode || '/' || step_key from public.mc_assignments where id = v_s1) <> 'hr-screen/ready/worker/task_1'
    or pg_temp.run_status(v_s1) <> 'approved'
    or (select started_by from public.mc_task_agent_runs where id = v_run) <> 'owner'
    or (select token_budget from public.mc_task_agent_runs where id = v_run) <> 50000
    or (select agent_id from public.mc_assignments where id = v_s1) is not null
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_s1 and action = 'task_agent_approved') then
    raise exception 'Owner start did not create the task step: %', v_result;
  end if;
  begin perform public.mc_task_agent_start(v_m, v_cap, 'short'); raise exception 'A short task was accepted';
  exception when sqlstate '22023' then null; end;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin perform public.mc_task_agent_start(v_m, v_cap, 'Screen the three candidate notes.'); raise exception 'Another owner started a task agent';
  exception when no_data_found then null; end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- ---- Pool lease. Draft pool agents are never leased, whatever the worker reports.
  if pg_temp.pool_lease(v_key) is not null then raise exception 'A task step was leased with the pool still in draft'; end if;
  update public.mc_agents set status = 'active' where owner = v_owner and kind = 'task';

  v_lease := pg_temp.pool_lease(v_key);
  if v_lease is null or v_lease ->> 'profile' <> 't-1' or v_lease ->> 'stepKey' <> 'task_1'
    or v_lease #>> '{taskAgent,capability}' <> 'hr-screen'
    or v_lease #>> '{taskAgent,instructions}' <> (select instructions from public.mc_capabilities where id = v_cap)
    or (v_lease #> '{taskAgent,toolAllowlist}') <> '["crm_lookup","drive_read","sheet_read"]'::jsonb
    or v_lease #>> '{taskAgent,modelTier}' <> 'fast' or (v_lease #>> '{taskAgent,tokenBudget}')::bigint <> 50000 then
    raise exception 'The task lease is wrong: %', v_lease;
  end if;
  select id into v_t1 from public.mc_agents where owner = v_owner and slug = 't-1';
  if pg_temp.run_status(v_s1) <> 'open'
    or (select pool_agent_id from public.mc_task_agent_runs where id = v_run) <> v_t1
    or (select profile || '/' || agent_id::text from public.mc_hermes_attempts where id = (v_lease ->> 'attemptId')::uuid) <> 't-1/' || v_t1::text
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_s1 and action = 'task_agent_started' and actor = 't-1') then
    raise exception 'The run did not take pool slot t-1';
  end if;
  -- An ordinary lease carries no task agent.
  if v_lease ? 'taskAgent' is not true then raise exception 'Task lease lacks its capability'; end if;

  -- ---- Fleet cap: four steps fill the pool, the fifth waits for a free slot.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_s2 := (public.mc_task_agent_start(v_m, v_cap, 'Screen the second batch of notes.') ->> 'assignmentId')::uuid;
  v_s3 := (public.mc_task_agent_start(v_m, v_cap, 'Screen the third batch of notes.') ->> 'assignmentId')::uuid;
  v_s4 := (public.mc_task_agent_start(v_m, v_cap, 'Screen the fourth batch of notes.') ->> 'assignmentId')::uuid;
  v_s5 := (public.mc_task_agent_start(v_m, v_cap, 'Screen the fifth batch of notes.') ->> 'assignmentId')::uuid;
  v_lease2 := pg_temp.pool_lease(v_key);
  v_lease3 := pg_temp.pool_lease(v_key);
  v_lease4 := pg_temp.pool_lease(v_key);
  if array[v_lease2 ->> 'profile', v_lease3 ->> 'profile', v_lease4 ->> 'profile'] is distinct from array['t-2', 't-3', 't-4'] then
    raise exception 'The pool slots were not handed out in order';
  end if;
  if pg_temp.pool_lease(v_key) is not null then raise exception 'A fifth task agent ran with the pool full'; end if;
  if (select count(*) from public.mc_task_agent_runs where owner = v_owner and status = 'open') <> 4 then
    raise exception 'Exactly four task agents should be open';
  end if;
  begin
    update public.mc_task_agent_runs set pool_agent_id = v_t1 where assignment_id = v_s2 and status = 'open';
    raise exception 'Two open runs on one slot';
  exception when unique_violation then null; end;

  -- A mission may start eight task agents in total, then refuses with a reason.
  perform public.mc_task_agent_start(v_m, v_cap, 'Screen the sixth batch of notes.');
  perform public.mc_task_agent_start(v_m, v_cap, 'Screen the seventh batch of notes.');
  perform public.mc_task_agent_start(v_m, v_cap, 'Screen the eighth batch of notes.');
  begin perform public.mc_task_agent_start(v_m, v_cap, 'Screen the ninth batch of notes.'); raise exception 'A ninth task agent was started';
  exception when sqlstate 'MC409' then null; end;

  -- ---- Slot freed on close: submitting the step frees t-1 and the waiting step takes it.
  if not public.mc_worker_finish(v_key, (v_lease ->> 'attemptId')::uuid, 'Candidate notes screened; two concerns found.', null) then
    raise exception 'Task finish refused';
  end if;
  if pg_temp.run_status(v_s1) <> 'closed' or (select closed_at from public.mc_task_agent_runs where id = v_run) is null then
    raise exception 'Submitting the step did not close the run';
  end if;
  v_lease := pg_temp.pool_lease(v_key);
  if v_lease is null or v_lease ->> 'profile' <> 't-1' or v_lease ->> 'stepKey' <> 'task_5' then
    raise exception 'The freed slot was not reused: %', v_lease;
  end if;

  -- A blocked step fails its run and frees the slot too.
  if not public.mc_worker_finish(v_key, (v_lease2 ->> 'attemptId')::uuid, null, 'missing_evidence', 'The candidate notes were not supplied.') then
    raise exception 'Task block refused';
  end if;
  if pg_temp.run_status(v_s2) <> 'failed' then raise exception 'A blocked step did not fail its run'; end if;
  if (select count(*) from public.mc_task_agent_runs where owner = v_owner and status = 'open') <> 3 then
    raise exception 'Freed slots are still counted as open';
  end if;

  -- Owner returns a submitted step: its run asks for a slot again and gets one.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'return', 'missionId', v_m, 'assignmentId', v_s1,
    'expectedVersion', (select version from public.mc_assignments where id = v_s1), 'note', 'Please add the source.'));
  if pg_temp.run_status(v_s1) <> 'approved' or (select pool_agent_id from public.mc_task_agent_runs where assignment_id = v_s1) is not null then
    raise exception 'A returned step did not go back to waiting for a slot';
  end if;
  v_lease2 := pg_temp.pool_lease(v_key);
  if v_lease2 is null or v_lease2 ->> 'stepKey' not in ('task_1', 'task_6', 'task_7', 'task_8') or v_lease2 ->> 'profile' <> 't-2' then
    raise exception 'A free slot was not offered to a waiting step: %', v_lease2;
  end if;

  -- ---- Tool gate: a task step may only use its capability's subset.
  v_n := (select count(*) from public.mc_task_agent_runs where assignment_id = v_s3 and status = 'open');
  if v_n <> 1 then raise exception 'Fixture: task_3 should be open'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  if public.mc_tool_allowed(v_owner, v_tool_key, v_s3, 'crm_lookup') <> '{"allowed": true}'::jsonb then
    raise exception 'A tool inside the subset was refused';
  end if;
  v_result := public.mc_tool_allowed(v_owner, v_tool_key, v_s3, 'gmail_create_draft');
  if (v_result ->> 'allowed')::boolean is not false or v_result ->> 'reason' not like '%hr-screen%' then
    raise exception 'A tool outside the subset was allowed: %', v_result;
  end if;
  for v_n in 1..1 loop
    if (public.mc_tool_allowed(v_owner, v_tool_key, v_s3, 'send_email') ->> 'allowed')::boolean is not false
      or (public.mc_tool_allowed(v_owner, v_tool_key, v_s3, null) ->> 'allowed')::boolean is not false then
      raise exception 'An unknown tool was allowed';
    end if;
  end loop;
  -- A step whose run is not open (here failed) allows nothing; an unknown assignment allows nothing.
  if (public.mc_tool_allowed(v_owner, v_tool_key, v_s2, 'crm_lookup') ->> 'allowed')::boolean is not false then
    raise exception 'A step waiting for a slot may call tools';
  end if;
  if (public.mc_tool_allowed(v_owner, v_tool_key, gen_random_uuid(), 'crm_lookup') ->> 'allowed')::boolean is not false then
    raise exception 'An unknown assignment may call tools';
  end if;
  -- An ordinary specialist step is not narrowed by a capability.
  v_p2 := pg_temp.step(v_m, 'planned_2');
  if (public.mc_tool_allowed(v_owner, v_tool_key, v_p2, 'gmail_create_draft') ->> 'allowed')::boolean is not true then
    raise exception 'An ordinary step was narrowed';
  end if;
  -- The credential is the tool-log key, in the body or in the header wrapper.
  begin perform public.mc_tool_allowed(v_owner, repeat('e', 64), v_s3, 'crm_lookup'); raise exception 'A wrong key was accepted';
  exception when sqlstate '28000' then null; end;
  begin perform public.mc_tool_allowed(v_other, v_tool_key, v_s3, 'crm_lookup'); raise exception 'Another owner used my key';
  exception when sqlstate '28000' then null; end;
  perform set_config('request.headers', jsonb_build_object('x-mc-tool-log-key', v_tool_key)::text, true);
  if (public.mc_tool_allowed_record(v_owner, v_s3, 'crm_lookup') ->> 'allowed')::boolean is not true
    or (public.mc_tool_allowed_record(v_owner, v_s3, 'clickup_comment') ->> 'allowed')::boolean is not false then
    raise exception 'The header wrapper did not apply the same gate';
  end if;
  perform set_config('request.headers', '{}', true);
  begin perform public.mc_tool_allowed_record(v_owner, v_s3, 'crm_lookup'); raise exception 'No key in the header was accepted';
  exception when sqlstate '28000' then null; end;
  -- A pool profile running a step that has no run is refused everything.
  perform set_config('request.headers', jsonb_build_object('x-mc-tool-log-key', v_tool_key)::text, true);
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id)
  select id, version, 't-3', now() + interval '5 minutes', 'running', 'run_orphan' from public.mc_assignments where id = v_p2;
  if (public.mc_tool_allowed_record(v_owner, v_p2, 'crm_lookup') ->> 'allowed')::boolean is not false then
    raise exception 'A pool profile worked on a step without a capability';
  end if;
  delete from public.mc_hermes_attempts where run_id = 'run_orphan';

  -- ---- Spawn requests from a worker agent: approved capabilities only, owner approves each one.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_m2 := pg_temp.planned_mission(v_owner, v_key, 'Spawn mission');
  v_p1 := pg_temp.step(v_m2, 'planned_1');
  v_p2 := pg_temp.step(v_m2, 'planned_2');
  v_p3 := pg_temp.step(v_m2, 'planned_3');
  update public.mc_assignments set assignee = 'nash' where id = v_p1;
  update public.mc_assignments set assignee = 'miku' where id = v_p3;
  v_cap3 := (public.mc_capability_save('{"slug":"hr-draft","title":"HR drafting","department":"Workforce","instructions":"Draft the HR document asked for and list every assumption.","toolAllowlist":[]}') ->> 'id')::uuid;

  v_a := pg_temp.submit(v_key, v_p1);
  v_result := public.mc_worker_spawn(v_key, v_a, '[{"capability":"hr-draft","instruction":"Draft the onboarding letter."}]');
  if (v_result ->> 'created')::integer <> 0 or not (v_result -> 'skipped') ? 'capability_not_approved' then
    raise exception 'A draft capability was requested: %', v_result;
  end if;
  v_result := public.mc_worker_spawn(v_key, v_a, '[{"capability":"nope","instruction":"Draft the onboarding letter."}]');
  if (v_result ->> 'created')::integer <> 0 then raise exception 'An unknown capability was requested'; end if;
  v_result := public.mc_worker_spawn(v_key, v_a, '[{"capability":"hr-screen","instruction":"Screen the notes for the role."},{"capability":"hr-screen","instruction":"Too short"}]');
  if (v_result ->> 'created')::integer <> 1 or not (v_result -> 'skipped') ? 'invalid_request' then
    raise exception 'A short instruction was accepted or the good one lost: %', v_result;
  end if;
  -- Idempotent per attempt: a repeated call returns what it already recorded and adds nothing.
  if (public.mc_worker_spawn(v_key, v_a, '[{"capability":"hr-screen","instruction":"Screen the notes yet again."}]') ->> 'created')::integer <> 1
    or (select count(*) from public.mc_task_agent_runs where parent_assignment_id = v_p1) <> 1 then
    raise exception 'A repeated call created more requests';
  end if;
  select id into v_run from public.mc_task_agent_runs where parent_assignment_id = v_p1;
  if (select status || '/' || started_by || '/' || started_by_agent::text || '/' || coalesce(assignment_id::text, 'none')
      from public.mc_task_agent_runs where id = v_run) <> 'requested/nash/' || v_nash::text || '/none'
    or exists (select 1 from public.mc_assignments where mission_id = v_m2 and assignee = 'hr-screen')
    or not exists (select 1 from public.mc_mission_events where mission_id = v_m2 and action = 'task_agent_requested') then
    raise exception 'A worker request must wait for the owner';
  end if;
  -- It cannot be leased while it is only a request.
  if pg_temp.pool_lease(v_key) is not null and exists (select 1 from public.mc_assignments where mission_id = v_m2 and step_key like 'task_%') then
    raise exception 'A pending request ran';
  end if;

  -- Step limit: two requests per step in total; the limit is a refusal reason, not an error.
  v_a2 := pg_temp.submit(v_key, v_p3);
  v_result := public.mc_worker_spawn(v_key, v_a2, '[{"capability":"hr-screen","instruction":"First request from Miku."},{"capability":"hr-screen","instruction":"Second request from Miku."}]');
  if (v_result ->> 'created')::integer <> 2 or (select started_by from public.mc_task_agent_runs where parent_assignment_id = v_p3 limit 1) <> 'worker_agent'
    or public.mc_task_request_refusal(v_m2, v_p3) is null then
    raise exception 'Miku requests were not recorded as worker_agent or the step limit is missing: %', v_result;
  end if;
  if (public.mc_worker_spawn(v_key, v_a2, '[{"capability":"hr-screen","instruction":"Third request from Miku."}]') ->> 'created')::integer <> 2 then
    raise exception 'Repeated call must stay idempotent';
  end if;

  -- Specialists, planning steps, review runs and consult children cannot spawn.
  v_a := pg_temp.submit(v_key, v_p2);
  v_result := public.mc_worker_spawn(v_key, v_a, '[{"capability":"hr-screen","instruction":"A specialist asks for help."}]');
  if v_result ->> 'reason' <> 'only_worker_agents_can_spawn' then raise exception 'A specialist spawned: %', v_result; end if;
  v_result := public.mc_worker_spawn(v_key, (select id from public.mc_hermes_attempts where assignment_id = pg_temp.step(v_m2, 'route_plan') limit 1),
    '[{"capability":"hr-screen","instruction":"The planner asks for help."}]');
  if v_result ->> 'reason' not in ('planning_steps_cannot_spawn', 'only_worker_agents_can_spawn') then raise exception 'A planning step spawned: %', v_result; end if;
  v_result := public.mc_worker_spawn(v_key, v_a, '{"capability":"hr-screen"}');
  if v_result ->> 'ok' <> 'false' then raise exception 'A malformed list was accepted'; end if;
  begin
    perform public.mc_worker_spawn('f' || repeat('0', 63), v_a, '[]');
    raise exception 'An invalid worker key was accepted';
  exception when sqlstate '42501' then null; end;
end;
$test$;

-- The second block continues with fresh variables inside the same transaction (pg_temp helpers persist).
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('b', 64);
  v_cap uuid; v_cap_auto uuid;
  v_m uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_a uuid; v_a2 uuid;
  v_run uuid; v_run2 uuid; v_s uuid;
  v_result jsonb; v_lease jsonb; v_overview jsonb;
  v_version integer;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest, max_concurrent) values (v_owner, sha256(convert_to(v_key, 'UTF8')), 5);
  update public.mc_agents set status = 'active' where owner = v_owner and kind = 'task';
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_hermes_routing_save(true);
  v_cap := (public.mc_capability_save('{"slug":"hr-screen","title":"HR screening","department":"HR","instructions":"Screen the candidate notes against the role and report concerns.","toolAllowlist":["crm_lookup"]}') ->> 'id')::uuid;
  perform public.mc_capability_approve(v_cap);
  v_cap_auto := (public.mc_capability_save('{"slug":"systems-check","title":"Systems check","department":"Systems","instructions":"Check the system notes supplied and list anything that looks wrong."}') ->> 'id')::uuid;
  perform public.mc_capability_approve(v_cap_auto);

  v_m := pg_temp.planned_mission(v_owner, v_key, 'Approval mission');
  v_p1 := pg_temp.step(v_m, 'planned_1');
  update public.mc_assignments set assignee = 'nash' where id = v_p1;
  v_a := pg_temp.submit(v_key, v_p1);

  -- Request, then owner approves: the step appears and the run can lease.
  v_result := public.mc_worker_spawn(v_key, v_a, '[{"capability":"hr-screen","instruction":"Screen the notes for the role."}]');
  if (v_result ->> 'created')::integer <> 1 or (v_result ->> 'autoAccepted')::integer <> 0 then raise exception 'Request not recorded: %', v_result; end if;
  select id into v_run from public.mc_task_agent_runs where parent_assignment_id = v_p1;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_overview := public.mc_capabilities_overview();
  if jsonb_array_length(v_overview -> 'requests') <> 1 or v_overview #>> '{requests,0,id}' <> v_run::text
    or v_overview #>> '{requests,0,capabilitySlug}' <> 'hr-screen' or v_overview #>> '{requests,0,requestedBy}' <> 'Nash'
    or jsonb_array_length(v_overview -> 'pool') <> 4 or (v_overview #>> '{limits,poolSize}')::integer <> 4
    or (v_overview #>> '{limits,missionTotal}')::integer <> 8
    or jsonb_array_length(v_overview -> 'capabilities') <> 2 then
    raise exception 'Overview is wrong: %', v_overview;
  end if;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin perform public.mc_task_agent_decide(v_run, true); raise exception 'Another owner approved my request';
  exception when no_data_found then null; end;
  if jsonb_array_length(public.mc_capabilities_overview() -> 'requests') <> 0 then raise exception 'Cross-owner request leak'; end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  v_result := public.mc_task_agent_decide(v_run, true);
  v_s := (v_result ->> 'assignmentId')::uuid;
  if pg_temp.run_status(v_s) <> 'approved' or (select status || '/' || assignee from public.mc_assignments where id = v_s) <> 'ready/hr-screen'
    or (select auto_accepted from public.mc_task_agent_runs where id = v_run) then
    raise exception 'Approval did not create a manual task step: %', v_result;
  end if;
  begin perform public.mc_task_agent_decide(v_run, true); raise exception 'Decided twice';
  exception when sqlstate 'MC409' then null; end;
  begin perform public.mc_task_agent_decide(v_run, false); raise exception 'Declined after approving';
  exception when sqlstate 'MC409' then null; end;
  v_lease := pg_temp.pool_lease(v_key);
  if v_lease is null or v_lease ->> 'stepKey' <> 'task_1' or v_lease ->> 'profile' <> 't-1' then raise exception 'The approved run did not lease: %', v_lease; end if;

  -- Depth one: the running task agent cannot spawn.
  update public.mc_assignments set status = 'submitted', version = version + 1,
    artifact = '{"kind":"note","reference":"x","summary":"done"}'::jsonb where id = v_s;
  update public.mc_hermes_attempts set status = 'submitted' where id = (v_lease ->> 'attemptId')::uuid;
  v_result := public.mc_worker_spawn(v_key, (v_lease ->> 'attemptId')::uuid, '[{"capability":"hr-screen","instruction":"A task agent asks for another."}]');
  if v_result ->> 'reason' <> 'task_agents_cannot_spawn' or (v_result ->> 'ok')::boolean then raise exception 'A task agent spawned: %', v_result; end if;
  if exists (select 1 from public.mc_task_agent_runs where parent_assignment_id = v_s) then raise exception 'A task agent created a child run'; end if;
  -- A task step cannot consult either.
  update public.mc_assignments set status = 'in_progress', version = version + 1 where id = v_s;
  update public.mc_hermes_attempts set status = 'running', lease_until = now() + interval '5 minutes',
    assignment_version = (select version from public.mc_assignments where id = v_s) where id = (v_lease ->> 'attemptId')::uuid;
  begin
    perform public.mc_worker_consult(v_key, (v_lease ->> 'attemptId')::uuid, 'qa', 'Is this claim supportable from the notes?');
    raise exception 'A task step opened a consult';
  exception when sqlstate '22023' then null; end;

  -- Decline records the reason and creates nothing (a second step of the same mission, with its own attempt).
  v_p2 := pg_temp.step(v_m, 'planned_2');
  update public.mc_assignments set assignee = 'nash' where id = v_p2;
  v_a2 := pg_temp.submit(v_key, v_p2);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_result := public.mc_worker_spawn(v_key, v_a2, '[{"capability":"hr-screen","instruction":"A second, unneeded request."}]');
  select id into v_run2 from public.mc_task_agent_runs where parent_assignment_id = v_p2 and status = 'requested';
  if v_run2 is null then raise exception 'Second request not recorded: %', v_result; end if;
  v_result := public.mc_task_agent_decide(v_run2, false, 'Not needed right now.');
  if (select status || '/' || decline_reason from public.mc_task_agent_runs where id = v_run2) <> 'declined/Not needed right now.'
    or exists (select 1 from public.mc_assignments where mission_id = v_m and step_key = 'task_2')
    or not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'task_agent_declined') then
    raise exception 'Decline did not record its reason';
  end if;

  -- ---- Auto-accept: off by default; on for one capability it approves a worker request at once.
  v_p3 := pg_temp.step(v_m, 'planned_3');
  update public.mc_assignments set assignee = 'nash' where id = v_p3;
  v_a2 := pg_temp.submit(v_key, v_p3);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_capability_set_auto_accept(v_cap_auto, true);
  if not (select auto_accept from public.mc_capabilities where id = v_cap_auto) or (select auto_accept from public.mc_capabilities where id = v_cap) then
    raise exception 'Auto-accept is per capability';
  end if;
  v_result := public.mc_worker_spawn(v_key, v_a2, '[{"capability":"systems-check","instruction":"Check the system notes from the last incident."}]');
  if (v_result ->> 'created')::integer <> 1 or (v_result ->> 'autoAccepted')::integer <> 1
    or not exists (select 1 from public.mc_task_agent_runs where parent_assignment_id = v_p3 and auto_accepted and status = 'approved' and assignment_id is not null)
    or not exists (select 1 from public.mc_mission_events where mission_id = v_m and action = 'task_agent_auto_accepted') then
    raise exception 'Auto-accept did not approve the request: %', v_result;
  end if;
  -- Retiring a capability switches auto-accept off and a run of a retired capability is not leasable.
  perform public.mc_capability_retire(v_cap_auto);
  if (select auto_accept from public.mc_capabilities where id = v_cap_auto) or (select status from public.mc_capabilities where id = v_cap_auto) <> 'retired' then
    raise exception 'Retire left auto-accept on';
  end if;
  begin perform public.mc_capability_set_auto_accept(v_cap_auto, true); raise exception 'Auto-accept on a retired capability';
  exception when sqlstate 'MC409' then null; end;

  -- ---- A canceled mission cancels its runs and frees their slots.
  select version into v_version from public.mc_missions where id = v_m;
  v_result := public.mc_task_agent_start(v_m, v_cap, 'Screen one more batch of notes.');
  v_s := (v_result ->> 'assignmentId')::uuid;
  update public.mc_assignments set status = 'blocked', version = version + 1 where mission_id = v_m and status = 'in_progress';
  select version into v_version from public.mc_missions where id = v_m;
  perform public.mc_mission_apply(jsonb_build_object('action', 'cancel', 'missionId', v_m, 'expectedVersion', v_version, 'note', 'Fixture cancellation'));
  if pg_temp.run_status(v_s) <> 'canceled' or exists (
    select 1 from public.mc_task_agent_runs where mission_id = v_m and status in ('requested', 'approved', 'open')) then
    raise exception 'A canceled mission left runs alive';
  end if;
  if exists (select 1 from public.mc_task_agent_runs where owner = v_owner and status = 'open') then
    raise exception 'A canceled mission still holds a pool slot';
  end if;
end;
$test$;

rollback;
