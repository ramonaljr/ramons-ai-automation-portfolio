-- Run after the Mission Control migrations including 20261209000200. Test data is rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('e', 64);
  v_good jsonb;
  v_draft jsonb;
  v_id uuid;
  v_result jsonb;
  v_n integer;
  v_text text := 'You are the Research Desk. Gather evidence and answer only from supplied sources.';
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));

  -- Privileges: the owner RPCs are authenticated only; the worker may only report a check.
  if has_function_privilege('anon', 'public.mc_agent_save(jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_agent_activate(uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_agent_pack_source(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_agent_save(jsonb)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_agent_activate(uuid,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_agent_pack_source(uuid)', 'EXECUTE') then
    raise exception 'Onboarding owner RPC privileges are wrong';
  end if;
  if has_function_privilege('authenticated', 'public.mc_worker_agent_check(text,text,jsonb)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_agent_check(text,text,jsonb)', 'EXECUTE') then
    raise exception 'Worker check privileges are wrong';
  end if;
  if has_table_privilege('authenticated', 'public.mc_agent_instructions', 'INSERT')
    or has_table_privilege('authenticated', 'public.mc_agent_instructions', 'UPDATE')
    or has_table_privilege('authenticated', 'public.mc_agent_instructions', 'DELETE')
    or has_table_privilege('anon', 'public.mc_agent_instructions', 'SELECT') then
    raise exception 'Instruction versions are writable outside the RPC';
  end if;

  -- An owner session is required.
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.mc_agent_save('{"slug":"research-desk"}'::jsonb);
    raise exception 'A draft was saved without a session';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- Validation: unknown keys, bad slugs, reserved slugs, unapproved tools, short instructions.
  v_good := jsonb_build_object('slug', 'research-desk', 'displayName', 'Research Desk', 'department', 'Research',
    'instructions', v_text);
  begin perform public.mc_agent_save(v_good || '{"extra":1}'); raise exception 'An unknown key was accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(v_good || '{"slug":"Bad Slug"}'); raise exception 'A bad slug was accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(v_good || '{"slug":"default"}'); raise exception 'default was accepted as a slug';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(v_good || '{"slug":"nash"}'); raise exception 'nash was accepted as a slug';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(v_good || '{"toolAllowlist":["gmail_send"]}'); raise exception 'An unapproved tool was accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(v_good || '{"toolAllowlist":"drive_read"}'); raise exception 'A tool string was accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(v_good || '{"instructions":"too short"}'); raise exception 'Short instructions were accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(v_good || '{"modelTier":"huge"}'); raise exception 'An unknown model tier was accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(v_good || '{"dailyTokenBudget":0}'); raise exception 'A zero token budget was accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(v_good - 'instructions'); raise exception 'A draft without instructions was accepted';
  exception when invalid_parameter_value then null; end;
  -- A slug used by a seeded agent is taken.
  begin perform public.mc_agent_save(v_good || '{"slug":"qa"}'); raise exception 'A taken slug was accepted';
  exception when sqlstate 'MC409' then null; end;

  -- Create a draft: prefixed profile, derived policy, instruction version 1, one audit event.
  v_draft := public.mc_agent_save(v_good);
  v_id := (v_draft ->> 'id')::uuid;
  if v_draft ->> 'status' <> 'draft' or v_draft ->> 'hermesProfile' <> 'mc-research-desk'
    or v_draft ->> 'toolPolicy' <> 'inference_only' or (v_draft ->> 'instructionVersion')::integer <> 1
    or (v_draft ->> 'configVersion')::integer <> 1 then
    raise exception 'Unexpected draft: %', v_draft;
  end if;
  if not exists (select 1 from public.mc_agent_events where agent_id = v_id and event = 'draft_created' and to_status = 'draft') then
    raise exception 'Draft creation wrote no audit event';
  end if;
  if (select pg_catalog.count(*) from public.mc_agents where owner = v_owner) <> 15 then
    raise exception 'The ten seeds, the four task pool agents and the draft were expected';
  end if;
  begin perform public.mc_agent_save(v_good); raise exception 'A duplicate slug was accepted';
  exception when sqlstate 'MC409' then null; end;

  -- The roster carries the new fields and a draft is not leased (only active agents are).
  if (select e ->> 'configVersion' from jsonb_array_elements(public.mc_agent_roster()) e where e ->> 'slug' = 'research-desk') <> '1' then
    raise exception 'Roster is missing the configuration version';
  end if;
  -- Drafts are not on the worker's expectations list yet; the dispatch roster stays unchanged.
  if exists (select 1 from jsonb_array_elements(public.mc_worker_agent_expectations(v_key)) e where e ->> 'slug' = 'research-desk') then
    raise exception 'A draft is on the worker expectations list';
  end if;
  if public.mc_worker_agent_roster(v_key) -> 0 ? 'toolAllowlist' then
    raise exception 'The dispatch roster leaked the allowlist';
  end if;

  -- Another owner can neither edit it nor read its pack.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin perform public.mc_agent_save(jsonb_build_object('agentId', v_id, 'displayName', 'Hijack')); raise exception 'Another owner edited the draft';
  exception when no_data_found then null; end;
  begin perform public.mc_agent_pack_source(v_id); raise exception 'Another owner read the pack source';
  exception when no_data_found then null; end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- Editing: tools move the policy, a new instruction text adds a version, a no-op writes nothing.
  v_result := public.mc_agent_save(jsonb_build_object('agentId', v_id, 'toolAllowlist', '["drive_read","crm_lookup"]'::jsonb,
    'instructions', v_text || ' Cite the document you read.', 'modelTier', 'fast', 'dailyTokenBudget', 50000));
  if v_result ->> 'toolPolicy' <> 'read_safe_write' or (v_result ->> 'instructionVersion')::integer <> 2
    or (v_result ->> 'configVersion')::integer <> 2 or v_result -> 'toolAllowlist' <> '["crm_lookup","drive_read"]'::jsonb then
    raise exception 'Unexpected edit: %', v_result;
  end if;
  select pg_catalog.count(*) into v_n from public.mc_agent_events where agent_id = v_id and event = 'config_edit';
  v_result := public.mc_agent_save(jsonb_build_object('agentId', v_id, 'toolAllowlist', '["crm_lookup","drive_read"]'::jsonb));
  if (v_result ->> 'configVersion')::integer <> 2 or v_result -> 'changed' <> '[]'::jsonb
    or (select pg_catalog.count(*) from public.mc_agent_events where agent_id = v_id and event = 'config_edit') <> v_n then
    raise exception 'A no-op edit changed the agent';
  end if;
  if (select pg_catalog.count(*) from public.mc_agent_instructions where agent_id = v_id) <> 2 then
    raise exception 'Instruction versions were not kept';
  end if;
  if public.mc_agent_pack_source(v_id) ->> 'instructions' <> v_text || ' Cite the document you read.'
    or (public.mc_agent_pack_source(v_id) ->> 'instructionVersion')::integer <> 2 then
    raise exception 'The pack source is not the latest instruction version';
  end if;
  begin perform public.mc_agent_save(jsonb_build_object('agentId', v_id, 'slug', 'other-slug')); raise exception 'The slug changed';
  exception when invalid_parameter_value then null; end;
  begin perform public.mc_agent_save(jsonb_build_object('agentId', v_id, 'displayName', 'X', 'expectedStatus', 'onboarding')); raise exception 'A stale edit was accepted';
  exception when sqlstate 'MC409' then null; end;

  -- A seeded (active) agent cannot be edited through the draft RPC.
  begin
    perform public.mc_agent_save(jsonb_build_object('agentId', (select id from public.mc_agents where owner = v_owner and slug = 'qa'), 'displayName', 'Changed'));
    raise exception 'An active agent was edited';
  exception when sqlstate 'MC409' then null; end;

  -- Activation needs onboarding first, and a draft cannot be activated, with or without a check.
  begin perform public.mc_agent_activate(v_id); raise exception 'A draft was activated';
  exception when sqlstate 'MC409' then null; end;
  perform public.mc_agent_transition(v_id, 'onboarding');

  -- The worker now learns what this profile must look like, and can only read it.
  v_result := (select e from jsonb_array_elements(public.mc_worker_agent_expectations(v_key)) e where e ->> 'slug' = 'research-desk');
  if v_result -> 'toolAllowlist' <> '["crm_lookup","drive_read"]'::jsonb or (v_result ->> 'configVersion')::integer <> 2
    or v_result ->> 'status' <> 'onboarding' or v_result ->> 'modelTier' <> 'fast' then
    raise exception 'Unexpected worker expectations: %', v_result;
  end if;
  begin perform public.mc_worker_agent_expectations(repeat('0', 64)); raise exception 'A bad key read expectations';
  exception when insufficient_privilege then null; end;
  if has_function_privilege('authenticated', 'public.mc_worker_agent_expectations(text)', 'EXECUTE') then
    raise exception 'Expectations are readable by authenticated';
  end if;

  -- Activation fails without any check.
  begin perform public.mc_agent_activate(v_id); raise exception 'Activated without a check';
  exception when sqlstate 'MC409' then
    if sqlerrm not like 'Run the check%' then raise exception 'Wrong refusal: %', sqlerrm; end if;
  end;

  -- The worker reports a check. Worker key and shape are validated; the database computes "passed".
  begin
    perform public.mc_worker_agent_check(repeat('0', 64), 'research-desk', '{"reachable":true}'::jsonb);
    raise exception 'A bad worker key reported a check';
  exception when insufficient_privilege then null; end;
  begin
    perform public.mc_worker_agent_check(v_key, 'research-desk', '{"reachable":true}'::jsonb);
    raise exception 'An incomplete check was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.mc_worker_agent_check(v_key, 'research-desk', '{"reachable":"yes","toolsetsOk":true,"toolPolicyOk":true,"allowlistMatches":true}'::jsonb);
    raise exception 'A non-boolean check was accepted';
  exception when invalid_parameter_value then null; end;
  if (public.mc_worker_agent_check(v_key, 'no-such-agent',
    '{"reachable":true,"toolsetsOk":true,"toolPolicyOk":true,"allowlistMatches":true}'::jsonb) ->> 'recorded')::boolean then
    raise exception 'A check was recorded for an unknown agent';
  end if;

  -- A failing check is recorded and does not open the gate.
  v_result := public.mc_worker_agent_check(v_key, 'research-desk',
    '{"reachable":true,"toolsetsOk":true,"toolPolicyOk":false,"allowlistMatches":true,"configVersion":2,"model":"openrouter/free","passed":true}'::jsonb);
  if (v_result ->> 'passed')::boolean then raise exception 'The worker verdict was trusted'; end if;
  begin perform public.mc_agent_activate(v_id); raise exception 'Activated on a failing check';
  exception when sqlstate 'MC409' then
    if sqlerrm not like 'The last check did not pass%' then raise exception 'Wrong refusal: %', sqlerrm; end if;
  end;
  if not exists (select 1 from public.mc_agent_events where agent_id = v_id and event = 'check_failed') then
    raise exception 'A failing check wrote no audit event';
  end if;

  -- A check for an older configuration never passes, even when every probe is green.
  v_result := public.mc_worker_agent_check(v_key, 'research-desk',
    '{"reachable":true,"toolsetsOk":true,"toolPolicyOk":true,"allowlistMatches":true,"configVersion":1}'::jsonb);
  if (v_result ->> 'passed')::boolean or not (select (check_result ->> 'stale')::boolean from public.mc_agents where id = v_id) then
    raise exception 'A stale configuration check passed';
  end if;

  -- The worker credential cannot touch status, policy, allowlist or budget through the check.
  if (select status || tool_policy || daily_token_budget::text from public.mc_agents where id = v_id) <> 'onboardingread_safe_write50000' then
    raise exception 'The check report changed the agent';
  end if;

  -- A passing check for the current configuration opens the gate.
  v_result := public.mc_worker_agent_check(v_key, 'research-desk',
    '{"reachable":true,"toolsetsOk":true,"toolPolicyOk":true,"allowlistMatches":true,"configVersion":2,"model":"openrouter/free"}'::jsonb);
  if not (v_result ->> 'passed')::boolean then raise exception 'A passing check did not pass: %', v_result; end if;
  if (select check_result ->> 'model' from public.mc_agents where id = v_id) <> 'openrouter/free'
    or (select check_result ->> 'reportedAt' from public.mc_agents where id = v_id) is null then
    raise exception 'The check result was not stored with a timestamp';
  end if;
  select pg_catalog.count(*) into v_n from public.mc_agent_events where agent_id = v_id and event like 'check_%';

  -- Repeating the same outcome does not flood the audit log.
  perform public.mc_worker_agent_check(v_key, 'research-desk',
    '{"reachable":true,"toolsetsOk":true,"toolPolicyOk":true,"allowlistMatches":true,"configVersion":2}'::jsonb);
  if (select pg_catalog.count(*) from public.mc_agent_events where agent_id = v_id and event like 'check_%') <> v_n then
    raise exception 'A repeated check flooded the audit log';
  end if;

  -- A stale check (older than 24 hours) is refused.
  update public.mc_agents set check_result = jsonb_set(check_result, '{reportedAt}',
    to_jsonb(clock_timestamp() - interval '25 hours')) where id = v_id;
  begin perform public.mc_agent_activate(v_id); raise exception 'Activated on a 25 hour old check';
  exception when sqlstate 'MC409' then
    if sqlerrm not like 'The last check is older than 24 hours%' then raise exception 'Wrong refusal: %', sqlerrm; end if;
  end;

  -- A fresh passing check followed by a configuration edit is stale again.
  perform public.mc_worker_agent_check(v_key, 'research-desk',
    '{"reachable":true,"toolsetsOk":true,"toolPolicyOk":true,"allowlistMatches":true,"configVersion":2}'::jsonb);
  perform public.mc_agent_save(jsonb_build_object('agentId', v_id, 'dailyTokenBudget', 60000));
  begin perform public.mc_agent_activate(v_id); raise exception 'Activated on a check from before an edit';
  exception when sqlstate 'MC409' then
    if sqlerrm not like 'The configuration changed after the last check%' then raise exception 'Wrong refusal: %', sqlerrm; end if;
  end;

  -- Expected status is honoured.
  begin perform public.mc_agent_activate(v_id, 'draft'); raise exception 'A stale activate was accepted';
  exception when sqlstate 'MC409' then null; end;

  -- A fresh passing check for the current configuration activates the agent, once.
  perform public.mc_worker_agent_check(v_key, 'research-desk',
    '{"reachable":true,"toolsetsOk":true,"toolPolicyOk":true,"allowlistMatches":true,"configVersion":3}'::jsonb);
  begin perform public.mc_agent_activate(v_id); exception when others then raise exception 'Activation failed: %', sqlerrm; end;
  if (select status from public.mc_agents where id = v_id) <> 'active' then
    raise exception 'The agent is not active';
  end if;
  if not exists (select 1 from public.mc_agent_events where agent_id = v_id and event = 'status_change'
    and from_status = 'onboarding' and to_status = 'active') then
    raise exception 'Activation wrote no audit event';
  end if;
  begin perform public.mc_agent_activate(v_id); raise exception 'An active agent was activated again';
  exception when sqlstate 'MC409' then null; end;

  -- Once active it is on the worker roster as active, and can no longer be edited as a draft.
  if (select e ->> 'status' from jsonb_array_elements(public.mc_worker_agent_roster(v_key)) e where e ->> 'slug' = 'research-desk') <> 'active' then
    raise exception 'The worker roster does not show the active agent';
  end if;
  begin perform public.mc_agent_save(jsonb_build_object('agentId', v_id, 'displayName', 'Renamed')); raise exception 'An active agent was edited';
  exception when sqlstate 'MC409' then null; end;
  begin perform public.mc_agent_pack_source(v_id); raise exception 'A pack was issued for an active agent';
  exception when sqlstate 'MC409' then null; end;

  -- A tool-less agent activates with an inference_only policy; an inconsistent row never does.
  v_draft := public.mc_agent_save(jsonb_build_object('slug', 'plain-writer', 'displayName', 'Plain Writer',
    'department', 'Marketing', 'instructions', v_text));
  v_id := (v_draft ->> 'id')::uuid;
  perform public.mc_agent_transition(v_id, 'onboarding');
  perform public.mc_worker_agent_check(v_key, 'plain-writer',
    '{"reachable":true,"toolsetsOk":true,"toolPolicyOk":true,"allowlistMatches":true,"configVersion":1}'::jsonb);
  update public.mc_agents set tool_policy = 'read_safe_write' where id = v_id;
  begin perform public.mc_agent_activate(v_id); raise exception 'Activated with a policy that does not match the tool list';
  exception when sqlstate 'MC409' then null; end;
  update public.mc_agents set tool_policy = 'inference_only' where id = v_id;
  perform public.mc_agent_activate(v_id);
  if (select status from public.mc_agents where id = v_id) <> 'active' then raise exception 'plain-writer is not active'; end if;

  -- The ten seeded agents are untouched: all active, all prefixed.
  if (select pg_catalog.count(*) from public.mc_agents where owner = v_owner and status = 'active'
      and slug not in ('research-desk', 'plain-writer')) <> 10
    or exists (select 1 from public.mc_agents where owner = v_owner and hermes_profile not like 'mc-%') then
    raise exception 'The seeded roster changed';
  end if;
end;
$test$;

rollback;
