-- Run after the Mission Control migrations including 20261208000100. Test data is rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_worker_key text := repeat('d', 64);
  v_log_key text := repeat('e', 64);
  v_mission uuid := gen_random_uuid();
  v_assignment uuid := gen_random_uuid();
  v_attempt uuid := gen_random_uuid();
  v_call jsonb;
  v_rows jsonb;
  v_count integer;
begin
  if has_table_privilege('anon', 'public.mc_tool_calls', 'SELECT')
    or has_table_privilege('authenticated', 'public.mc_tool_calls', 'INSERT')
    or has_table_privilege('authenticated', 'public.mc_tool_log_keys', 'SELECT')
    or not has_function_privilege('anon', 'public.mc_tool_log_insert(uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_tool_log_insert(uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_tool_calls_for_assignment(uuid)', 'EXECUTE') then
    raise exception 'Invalid tool call grants';
  end if;

  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_worker_key, 'UTF8')));
  insert into public.mc_tool_log_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_log_key, 'UTF8')));

  insert into public.mc_missions(id, owner, request_id, template, title, objective, definition_of_done)
  values (v_mission, v_owner, gen_random_uuid(), 'lead_review', 'Tool fixture', 'Objective', 'Done');
  insert into public.mc_assignments(id, mission_id, step_key, position, department, assignee, title, instructions,
    execution_mode, status)
  values (v_assignment, v_mission, 'qualification', 1, 'Sales', 'sales-revenue-ops', 'Qualify', 'Do it', 'worker', 'in_progress');
  insert into public.mc_hermes_attempts(id, assignment_id, assignment_version, profile, lease_until, status)
  values (v_attempt, v_assignment, 1, 'sales-revenue-ops', now() + interval '5 minutes', 'leased');

  v_call := jsonb_build_object('missionId', v_mission, 'assignmentId', v_assignment, 'profile', 'mc-sales-revenue-ops',
    'tool', 'crm_lookup', 'argsDigest', repeat('a', 64), 'outcome', 'ok', 'detail', repeat('x', 400));

  -- A wrong or revoked credential never writes.
  begin
    perform public.mc_tool_log_insert(v_owner, repeat('f', 64), v_call);
    raise exception 'Wrong tool log key was accepted';
  exception when sqlstate '28000' then null;
  end;
  begin
    perform public.mc_tool_log_insert(v_owner, v_worker_key, v_call);
    raise exception 'Worker key was accepted as a tool log key';
  exception when sqlstate '28000' then null;
  end;

  -- A valid insert truncates the detail to 300 characters.
  perform public.mc_tool_log_insert(v_owner, v_log_key, v_call);
  perform public.mc_tool_log_insert(v_owner, v_log_key,
    (v_call - 'detail') || jsonb_build_object('tool', 'gmail_create_draft', 'outcome', 'refused'));

  select count(*) into v_count from public.mc_tool_calls where assignment_id = v_assignment and char_length(detail) = 300;
  if v_count <> 1 then raise exception 'Detail was not capped at 300 characters'; end if;

  -- The logged profile is the assignee, not the agent's self-reported profile.
  select count(*) into v_count from public.mc_tool_calls where assignment_id = v_assignment and profile <> 'sales-revenue-ops';
  if v_count <> 0 then raise exception 'Tool log trusted a self-reported profile'; end if;

  -- Unknown tools, extra keys, bad outcomes and foreign assignments are rejected.
  foreach v_rows in array array[
    v_call || '{"tool":"gmail_send"}',
    v_call || '{"outcome":"maybe"}',
    v_call || '{"args":{"to":"x"}}',
    v_call || jsonb_build_object('assignmentId', gen_random_uuid()),
    v_call || '{"argsDigest":"not-a-digest"}'
  ] loop
    begin
      perform public.mc_tool_log_insert(v_owner, v_log_key, v_rows);
      raise exception 'Invalid tool call record was accepted: %', v_rows;
    exception when sqlstate '22023' then null;
    end;
  end loop;

  -- A key for another owner cannot log against this owner's assignment.
  insert into public.mc_tool_log_keys(owner, key_digest) values (v_other, sha256(convert_to(repeat('9', 64), 'UTF8')));
  begin
    perform public.mc_tool_log_insert(v_other, repeat('9', 64), v_call);
    raise exception 'Cross-owner tool call was accepted';
  exception when sqlstate '22023' then null;
  end;

  -- A revoked key stops working.
  update public.mc_tool_log_keys set revoked_at = now() where owner = v_other;
  begin
    perform public.mc_tool_log_insert(v_other, repeat('9', 64), v_call);
    raise exception 'Revoked tool log key was accepted';
  exception when sqlstate '28000' then null;
  end;

  -- Worker reads by assignment and resolves ids from its attempt.
  v_rows := public.mc_worker_tool_calls(v_worker_key, v_assignment);
  if jsonb_array_length(v_rows) <> 2 or v_rows -> 0 ->> 'tool' <> 'crm_lookup' or v_rows -> 0 ? 'args' then
    raise exception 'Worker tool call read is wrong';
  end if;
  if public.mc_worker_attempt_ids(v_worker_key, v_attempt) is distinct from
    jsonb_build_object('missionId', v_mission, 'assignmentId', v_assignment) then
    raise exception 'Attempt ids were not resolved';
  end if;
  begin
    perform public.mc_worker_tool_calls(repeat('0', 64), v_assignment);
    raise exception 'Bad worker key read tool calls';
  exception when sqlstate '28000' then null;
  end;

  -- Owner read is scoped; another owner sees nothing.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if jsonb_array_length(public.mc_tool_calls_for_assignment(v_assignment)) <> 2 then
    raise exception 'Owner cannot read own tool calls';
  end if;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  if jsonb_array_length(public.mc_tool_calls_for_assignment(v_assignment)) <> 0 then
    raise exception 'Cross-owner tool call leak';
  end if;

  -- Header path (20261208000500): the key comes only from x-mc-tool-log-key.
  if not has_function_privilege('anon', 'public.mc_tool_log_record(uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_tool_log_record(uuid,jsonb)', 'EXECUTE') then
    raise exception 'Invalid header-path grants';
  end if;
  perform set_config('request.headers', '{}', true);
  begin
    perform public.mc_tool_log_record(v_owner, v_call);
    raise exception 'Header path accepted a missing key';
  exception when sqlstate '28000' then null;
  end;
  perform set_config('request.headers', jsonb_build_object('x-mc-tool-log-key', repeat('f', 64))::text, true);
  begin
    perform public.mc_tool_log_record(v_owner, v_call);
    raise exception 'Header path accepted a wrong key';
  exception when sqlstate '28000' then null;
  end;
  perform set_config('request.headers', jsonb_build_object('x-mc-tool-log-key', v_log_key)::text, true);
  perform public.mc_tool_log_record(v_owner, v_call);
  select count(*) into v_count from public.mc_tool_calls where assignment_id = v_assignment;
  if v_count <> 3 then raise exception 'Header path did not log the call'; end if;
end;
$test$;

rollback;
