-- Always-on build, phase 4: memory in layers. Rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_worker text := repeat('9', 64);
  v_mission uuid;
  v_step uuid;
  v_lease jsonb;
  v_attempt uuid;
  v_out jsonb;
  v_rule uuid;
  v_ctx jsonb;
  v_ok boolean;
begin
  if not has_function_privilege('anon', 'public.mc_worker_layered_context(text,uuid)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_progress(text,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_owner_rule_apply(jsonb)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_memory_layers()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_reported_record(uuid,text,text,text,text,uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.mc_owner_rules', 'INSERT')
    or has_table_privilege('anon', 'public.mc_reported', 'SELECT') then
    raise exception 'Unexpected memory layer privileges';
  end if;

  insert into auth.users (id) values (v_owner), (v_other);
  perform public.mc_agent_seed(v_owner);
  insert into public.mc_worker_keys (owner, key_digest) values (v_owner, sha256(convert_to(v_worker, 'UTF8')));
  insert into public.engagements (owner, client, project)
  select v_owner, 'Client ' || n, repeat('p', 100) from generate_series(1, 10) n;

  -- Rules: only the owner edits them.
  begin
    perform public.mc_owner_rule_apply('{"action":"add","content":"No session"}');
    raise exception 'A rule was added without a session';
  exception when sqlstate '28000' then null;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  begin
    perform public.mc_owner_rule_apply('{"action":"add","content":""}');
    raise exception 'An empty rule was added';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.mc_owner_rule_apply('{"action":"drop","id":"00000000-0000-4000-a000-000000000001"}');
    raise exception 'An unknown rule action was accepted';
  exception when sqlstate '22023' then null;
  end;
  perform public.mc_owner_rule_apply(jsonb_build_object('action', 'add', 'content', 'A' || repeat('a', 499)));
  perform public.mc_owner_rule_apply(jsonb_build_object('action', 'add', 'content', 'B' || repeat('b', 499)));
  perform public.mc_owner_rule_apply(jsonb_build_object('action', 'add', 'content', 'C' || repeat('c', 499)));
  perform public.mc_owner_rule_apply(jsonb_build_object('action', 'add', 'content', 'D' || repeat('d', 499)));
  perform public.mc_owner_rule_apply(jsonb_build_object('action', 'add', 'content', 'E' || repeat('e', 499)));
  v_out := public.mc_owner_rule_apply('{"action":"add","content":"Always reply in plain English."}');
  if jsonb_array_length(v_out -> 'rules') <> 6 or v_out #>> '{rules,5,position}' <> '6' then
    raise exception 'Rules were not added in order: %', v_out -> 'rules';
  end if;
  select id into strict v_rule from public.mc_owner_rules where owner = v_owner and content = 'Always reply in plain English.';

  -- Move the short rule to the top; disable the B rule; delete the E rule.
  v_out := public.mc_owner_rule_apply(jsonb_build_object('action', 'move', 'id', v_rule, 'position', 1));
  if v_out #>> '{rules,0,content}' <> 'Always reply in plain English.' or v_out #>> '{rules,1,content}' not like 'A%'
    or (select string_agg(position::text, ',' order by position) from public.mc_owner_rules where owner = v_owner) <> '1,2,3,4,5,6' then
    raise exception 'Move did not reorder: %', v_out -> 'rules';
  end if;
  perform public.mc_owner_rule_apply(jsonb_build_object('action', 'update', 'enabled', false,
    'id', (select id from public.mc_owner_rules where owner = v_owner and content like 'B%')));
  perform public.mc_owner_rule_apply(jsonb_build_object('action', 'delete',
    'id', (select id from public.mc_owner_rules where owner = v_owner and content like 'E%')));
  if (select string_agg(left(content, 1) || position, ',' order by position) from public.mc_owner_rules where owner = v_owner) <> 'A1,A2,B3,C4,D5' then
    raise exception 'Delete did not keep positions contiguous: %',
      (select string_agg(left(content, 1) || position, ',' order by position) from public.mc_owner_rules where owner = v_owner);
  end if;
  -- A sixth rule would pass the 2,000-character budget, so the worker does not get it.
  perform public.mc_owner_rule_apply(jsonb_build_object('action', 'add', 'content', 'F' || repeat('f', 499)));
  begin
    perform public.mc_owner_rule_apply(jsonb_build_object('action', 'move', 'id', v_rule, 'position', 9));
    raise exception 'A move past the end was accepted';
  exception when sqlstate '22023' then null;
  end;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_owner_rule_apply(jsonb_build_object('action', 'update', 'id', v_rule, 'content', 'Hijack'));
    raise exception 'Another owner edited a rule';
  exception when sqlstate 'P0002' then null;
  end;
  if jsonb_array_length(public.mc_memory_layers() -> 'rules') <> 0 then
    raise exception 'Another owner saw rules';
  end if;

  -- Reported items and memories for the budgets.
  insert into public.mc_reported (owner, session_key, summary, channel, reported_at)
  select v_owner, 'hub', left(n || repeat('r', 199), 200), 'slack', clock_timestamp() - make_interval(mins => n)
  from generate_series(1, 10) n;
  insert into public.mc_reported (owner, summary, channel, reported_at)
  values (v_owner, 'Too old to matter', 'slack', now() - interval '15 days');
  insert into public.mc_memories (owner, profile, kind, content, status, accepted_by)
  select v_owner, 'nash', 'fact', left(n || repeat('m', 499), 500), 'active', 'owner' from generate_series(1, 10) n;

  -- A step leaves a progress note; the next step gets the layers and the note.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'client_reply',
    'requestId', gen_random_uuid(), 'title', 'Client reply · Hotel', 'objective', 'Reply to Hotel'));
  select id into strict v_mission from public.mc_missions where owner = v_owner and title = 'Client reply · Hotel';
  perform set_config('request.jwt.claim.sub', '', true);

  v_lease := public.mc_worker_lease(v_worker, '{"client-success":"ready"}', false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if public.mc_worker_layered_context(v_worker, gen_random_uuid()) is not null then
    raise exception 'A made-up attempt got context';
  end if;
  begin
    perform public.mc_worker_layered_context(repeat('0', 64), v_attempt);
    raise exception 'A bad key got context';
  exception when sqlstate '28000' then null;
  end;
  begin
    perform public.mc_worker_progress(v_worker, v_attempt, '{"done":"x","extra":"y"}');
    raise exception 'An unknown progress key was accepted';
  exception when sqlstate '22023' then null;
  end;
  perform public.mc_worker_record_run(v_worker, v_attempt, 'run_hotel_1');
  if not public.mc_worker_finish(v_worker, v_attempt, 'Hotel wants the report by Friday.', null) then
    raise exception 'Finish refused';
  end if;
  v_ok := public.mc_worker_progress(v_worker, v_attempt,
    '{"done":"Triaged the email.","remaining":"Draft the reply.","nextStep":"Nash drafts the reply."}');
  if not v_ok or public.mc_worker_progress(v_worker, gen_random_uuid(), '{"done":"x"}') then
    raise exception 'Progress was not saved for the finished attempt only';
  end if;

  select id into strict v_step from public.mc_assignments where mission_id = v_mission and step_key = 'triage';
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'accept', 'missionId', v_mission, 'assignmentId', v_step,
    'expectedVersion', (select version from public.mc_assignments where id = v_step)));
  perform set_config('request.jwt.claim.sub', '', true);

  v_lease := public.mc_worker_lease(v_worker, '{"nash":"ready"}', false);
  v_ctx := public.mc_worker_layered_context(v_worker, (v_lease ->> 'attemptId')::uuid);
  if v_lease ->> 'stepKey' <> 'reply' or v_ctx is null then
    raise exception 'No layered context for the reply step: %', v_lease;
  end if;
  if jsonb_array_length(v_ctx -> 'rules') <> 4 or v_ctx #>> '{rules,0}' <> 'Always reply in plain English.'
    or exists (select 1 from jsonb_array_elements_text(v_ctx -> 'rules') r where r like 'B%' or r like 'F%') then
    raise exception 'Rules were not first, enabled-only and within 2,000 characters: %', v_ctx -> 'rules';
  end if;
  if jsonb_array_length(v_ctx -> 'reported') <> 7 or v_ctx #>> '{reported,0,summary}' not like '1r%' then
    raise exception 'Reported items were not newest first within 1,500 characters: %', jsonb_array_length(v_ctx -> 'reported');
  end if;
  if jsonb_array_length(v_ctx -> 'memories') <> 8 then
    raise exception 'Memories did not respect 4,000 characters: %', jsonb_array_length(v_ctx -> 'memories');
  end if;
  if jsonb_array_length(v_ctx -> 'index') <> 6 or v_ctx #>> '{index,0,client}' <> 'Client 1' then
    raise exception 'The index did not respect 800 characters: %', v_ctx -> 'index';
  end if;
  if v_ctx #>> '{progress,nextStep}' <> 'Nash drafts the reply.' or v_ctx #>> '{progress,done}' <> 'Triaged the email.' then
    raise exception 'The progress note was not returned: %', v_ctx -> 'progress';
  end if;

  -- The owner snapshot.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_out := public.mc_memory_layers();
  if jsonb_array_length(v_out -> 'rules') <> 6 or jsonb_array_length(v_out -> 'index') <> 10
    or jsonb_array_length(v_out -> 'reported') <> 10
    or v_out #>> '{progress,0,missionTitle}' <> 'Client reply · Hotel' or v_out #>> '{progress,0,remaining}' <> 'Draft the reply.' then
    raise exception 'Unexpected memory layers: %', v_out;
  end if;
end;
$test$;

rollback;
