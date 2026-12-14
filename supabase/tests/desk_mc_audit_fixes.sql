-- Regression tests for 20261214000100_desk_mc_audit_fixes.sql. Rolled back.
\set ON_ERROR_STOP 1
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_worker text := repeat('7', 64);
  v_tool_key text := repeat('6', 64);
  v_outbox_key text := repeat('5', 64);
  v_incident_key text := repeat('4', 64);
  v_cd_key text := repeat('3', 64);
  v_sales jsonb := '{"sales-revenue-ops":"ready"}';

  v_mission uuid;
  v_mission2 uuid;
  v_step uuid;
  v_step_manual uuid;
  v_attempt uuid;
  v_cap_id uuid;
  v_spawn_id uuid;
  v_eng uuid;
  v_eng2 uuid;
  v_out jsonb;
  v_claim jsonb;
  v_ids uuid[];
  v_hour integer;
  v_local_now timestamp;

  v_prop_id uuid;
  v_dup_prop_id uuid;
  v_accepted_mem jsonb;
  v_lib_id uuid;
  v_lib_snap jsonb;

  v_lead_id uuid;
  v_outreach_id uuid;
  v_upwork_id uuid;
  v_cd_snap jsonb;
  v_ingest jsonb;
  v_ingest_dup jsonb;
  v_inbox_lead_mission uuid;
  v_inbox_id uuid;

  v_timer_follow uuid;
  v_timer_sched uuid;
  v_timer_fired uuid;
  v_inc_inbox_mission uuid;

  v_proj_id uuid;
  v_spend1_id uuid;
  v_spend2_id uuid;
begin
  -- Verify privilege grants
  if not has_function_privilege('authenticated', 'public.mc_memory_accept_proposal(uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_memory_accept_proposal(uuid,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_library_archive(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_library_archive(uuid)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.cd_lead_ingest(text,jsonb)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_suite_spend_update(uuid,integer,text,date)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_suite_spend_delete(uuid)', 'EXECUTE') then
    raise exception 'Unexpected function privileges in audit fixes';
  end if;

  insert into auth.users (id) values (v_owner), (v_other);
  perform public.mc_agent_seed(v_owner);
  perform public.mc_agent_seed(v_other);
  insert into public.mc_worker_keys (owner, key_digest) values (v_owner, sha256(convert_to(v_worker, 'UTF8')));
  insert into public.mc_tool_log_keys (owner, key_digest) values (v_owner, sha256(convert_to(v_tool_key, 'UTF8')));
  insert into public.mc_event_credentials (owner, source, key_digest) values
    (v_owner, 'outbox', sha256(convert_to(v_outbox_key, 'UTF8'))),
    (v_owner, 'incident', sha256(convert_to(v_incident_key, 'UTF8')));

  -- =========================================================================
  -- 1. Tool switches enforcement in mc_tool_allowed & mc_tool_allowed_record
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'template', 'lead_triage', 'requestId', gen_random_uuid(),
    'title', 'Tool switch test', 'objective', 'Test tool switches'));
  select id into strict v_mission from public.mc_missions where owner = v_owner and title = 'Tool switch test';
  select id into strict v_step from public.mc_assignments where mission_id = v_mission;

  if (public.mc_tool_allowed(v_owner, v_tool_key, v_step, 'crm_lookup') ->> 'allowed')::boolean is not true then
    raise exception 'Enabled tool should be allowed by default';
  end if;

  perform public.mc_tool_switch_set('crm_lookup', false);
  v_out := public.mc_tool_allowed(v_owner, v_tool_key, v_step, 'crm_lookup');
  if (v_out ->> 'allowed')::boolean is not false or v_out ->> 'reason' <> 'Tool disabled by owner' then
    raise exception 'Disabled tool switch was not enforced in mc_tool_allowed: %', v_out;
  end if;

  perform set_config('request.headers', jsonb_build_object('x-mc-tool-log-key', v_tool_key)::text, true);
  v_out := public.mc_tool_allowed_record(v_owner, v_step, 'crm_lookup');
  if (v_out ->> 'allowed')::boolean is not false or v_out ->> 'reason' <> 'Tool disabled by owner' then
    raise exception 'Disabled tool switch was not enforced in mc_tool_allowed_record: %', v_out;
  end if;
  perform set_config('request.headers', '{}', true);

  perform public.mc_tool_switch_set('crm_lookup', true);
  if (public.mc_tool_allowed(v_owner, v_tool_key, v_step, 'crm_lookup') ->> 'allowed')::boolean is not true then
    raise exception 'Re-enabled tool should be allowed';
  end if;

  -- Submit v_step so it becomes a pending review (and no longer blocks leasing v_mission2)
  perform set_config('request.jwt.claim.sub', '', true);
  v_attempt := (public.mc_worker_lease(v_worker, v_sales, false) ->> 'attemptId')::uuid;
  perform public.mc_worker_record_run(v_worker, v_attempt, 'run_audit_1');
  if not public.mc_worker_finish(v_worker, v_attempt, 'Lead triage draft ready for owner review.', null) then
    raise exception 'mc_worker_finish failed to submit v_step';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- =========================================================================
  -- 2. Unified mc_waiting_on_you(): blocked, returned, spawn, counts
  -- =========================================================================
  insert into public.engagements (owner, client, project)
  values (v_owner, 'Acme Corp', 'Retainer')
  returning id into v_eng;

  -- Blocked worker step
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'template', 'client_kickoff', 'requestId', gen_random_uuid(),
    'engagementId', v_eng, 'title', 'Blocked kickoff', 'objective', 'Kickoff Acme'));
  select id into strict v_mission2 from public.mc_missions where owner = v_owner and title = 'Blocked kickoff';
  select id into strict v_step_manual from public.mc_assignments where mission_id = v_mission2 and step_key = 'scope';

  perform set_config('request.jwt.claim.sub', '', true);
  v_attempt := (public.mc_worker_lease(v_worker, v_sales, false) ->> 'attemptId')::uuid;
  perform public.mc_worker_record_run(v_worker, v_attempt, 'run_audit_2');
  -- Block the worker step via mc_worker_finish(null, 'missing_evidence', reason)
  if not public.mc_worker_finish(v_worker, v_attempt, null, 'missing_evidence', 'CRM credentials expired') then
    raise exception 'mc_worker_finish failed to block v_step_manual';
  end if;
  -- Create a returned manual step on the same mission? Make checklist returned for test coverage
  update public.mc_assignments
  set status = 'returned', execution_mode = 'manual', updated_at = clock_timestamp()
  where mission_id = v_mission2 and step_key = 'checklist';
  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
  values (v_mission2, (select id from public.mc_assignments where mission_id = v_mission2 and step_key = 'checklist'),
    'return', 'owner', 'Add onboarding dates');

  -- Pending spawn request (mc_task_agent_runs status = 'requested')
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_cap_id := (public.mc_capability_save('{"slug":"crm-enrichment","title":"CRM Enrichment","department":"sales-revenue-ops","instructions":"Enrich company domain and decision makers.","toolAllowlist":["crm_lookup"]}') ->> 'id')::uuid;
  perform public.mc_capability_approve(v_cap_id);
  insert into public.mc_task_agent_runs (
    owner, mission_id, parent_assignment_id, capability_id, started_by, started_by_agent, instruction, status
  ) values (
    v_owner, v_mission, v_step, v_cap_id, 'worker_agent',
    (select id from public.mc_agents where owner = v_owner and slug = 'sales-revenue-ops'),
    'Look up Acme decision maker in CRM.', 'requested'
  ) returning id into v_spawn_id;

  v_out := public.mc_waiting_on_you();
  if (v_out #>> '{counts,reviews}')::integer <> 1
    or (v_out #>> '{counts,blocked}')::integer <> 2
    or (v_out #>> '{counts,spawns}')::integer <> 1
    or (v_out #>> '{counts,total}')::integer <> 4
    or (v_out ->> 'count')::integer <> 4 then
    raise exception 'Unexpected mc_waiting_on_you counts: %', v_out;
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_out -> 'items') i
    where i ->> 'kind' = 'blocked'
      and i ->> 'assignmentId' = v_step_manual::text
      and i ->> 'stepTitle' = 'Confirm deal scope'
      and i ->> 'reason' = 'Missing evidence: CRM credentials expired'
      and i ->> 'lastError' = 'Missing evidence: CRM credentials expired'
      and (i ->> 'canRetry')::boolean is true
      and i ->> 'engagementId' = v_eng::text
  ) then
    raise exception 'Blocked worker step missing or malformed in mc_waiting_on_you: %', v_out;
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_out -> 'items') i
    where i ->> 'kind' = 'blocked'
      and i ->> 'reason' = 'Add onboarding dates'
      and (i ->> 'canRetry')::boolean is false
  ) then
    raise exception 'Returned step missing or malformed in mc_waiting_on_you: %', v_out;
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_out -> 'items') i
    where i ->> 'kind' = 'spawn'
      and i ->> 'requestId' = v_spawn_id::text
      and i ->> 'capabilityId' = v_cap_id::text
      and i ->> 'capabilityName' = 'CRM Enrichment'
      and i ->> 'missionId' = v_mission::text
      and i ->> 'reason' = 'Look up Acme decision maker in CRM.'
  ) then
    raise exception 'Spawn request missing or malformed in mc_waiting_on_you: %', v_out;
  end if;

  -- =========================================================================
  -- 3 & 4. Settings quietStart/quietEnd pairing, Outbox digest mute/quiet, mark MC409 & multiline error, control chars
  -- =========================================================================
  begin
    perform public.mc_always_on_settings_save('{"quietStart":"22:00"}');
    raise exception 'quietStart without quietEnd was accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.mc_always_on_settings_save('{"quietEnd":"07:00"}');
    raise exception 'quietEnd without quietStart was accepted';
  exception when sqlstate '22023' then null;
  end;
  perform public.mc_always_on_settings_save('{"outboxEnabled":true,"timezone":"UTC","digestTime":"00:00","quietStart":"22:00","quietEnd":"07:00"}');
  begin
    perform public.mc_always_on_settings_save('{"quietStart":null}');
    raise exception 'Clearing quietStart alone was accepted';
  exception when sqlstate '22023' then null;
  end;

  -- Control-char consistency: allow \n \r \t, reject \x07 in mc_owner_rule_apply, mc_worker_ask_owner, mc_worker_progress, mc_worker_outbox
  perform public.mc_owner_rule_apply(jsonb_build_object('action', 'add', 'content', E'Line 1\tcol\r\nLine 2'));
  begin
    perform public.mc_owner_rule_apply(jsonb_build_object('action', 'add', 'content', E'Bad\x07rule'));
    raise exception 'Control char in rule accepted';
  exception when sqlstate '22023' then null;
  end;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'template', 'lead_triage', 'requestId', gen_random_uuid(),
    'title', 'Ctrl test', 'objective', 'Test control chars'));
  perform set_config('request.jwt.claim.sub', '', true);
  v_attempt := (public.mc_worker_lease(v_worker, v_sales, false) ->> 'attemptId')::uuid;

  if not public.mc_worker_progress(v_worker, v_attempt, jsonb_build_object('done', E'Step 1\tOK\r\nStep 2')) then
    raise exception 'mc_worker_progress rejected valid \n\r\t';
  end if;
  begin
    perform public.mc_worker_progress(v_worker, v_attempt, jsonb_build_object('done', E'Bad\x07char'));
    raise exception 'mc_worker_progress accepted \x07';
  exception when sqlstate '22023' then null;
  end;

  v_out := public.mc_worker_outbox(v_worker, v_attempt, jsonb_build_object('priority', 'normal', 'title', 'Digest note', 'body', E'Line 1\tindented\r\nLine 2'));
  if v_out ->> 'outboxId' is null then
    raise exception 'mc_worker_outbox rejected valid \n\r\t body: %', v_out;
  end if;
  begin
    perform public.mc_worker_outbox(v_worker, v_attempt, jsonb_build_object('priority', 'normal', 'title', 'Bad', 'body', E'Bad\x07body'));
    raise exception 'mc_worker_outbox accepted \x07 body';
  exception when sqlstate '22023' then null;
  end;

  v_out := public.mc_worker_ask_owner(v_worker, v_attempt, jsonb_build_object('question', E'Approve\toption?\r\nNext?', 'context', E'Ctx\t1\r\n2'));
  if v_out ->> 'requestId' is null then
    raise exception 'mc_worker_ask_owner rejected valid \n\r\t';
  end if;

  -- Outbox digest mode checks quiet hours & muted_until
  v_local_now := clock_timestamp() at time zone 'UTC';
  v_hour := extract(hour from v_local_now)::integer;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_always_on_settings_save(jsonb_build_object(
    'quietStart', lpad(v_hour::text, 2, '0') || ':00',
    'quietEnd', lpad(((v_hour + 1) % 24)::text, 2, '0') || ':00'
  ));
  perform set_config('request.jwt.claim.sub', '', true);
  v_claim := public.mc_outbox_claim(v_owner, v_outbox_key, 'digest');
  if jsonb_array_length(v_claim -> 'items') <> 0 then
    raise exception 'Digest claimed during quiet hours: %', v_claim;
  end if;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_always_on_settings_save('{"quietStart":null,"quietEnd":null}');
  perform public.mc_outbox_mute(30);
  perform set_config('request.jwt.claim.sub', '', true);
  v_claim := public.mc_outbox_claim(v_owner, v_outbox_key, 'digest');
  if jsonb_array_length(v_claim -> 'items') <> 0 then
    raise exception 'Digest claimed while muted: %', v_claim;
  end if;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_outbox_mute(0);
  perform set_config('request.jwt.claim.sub', '', true);
  v_claim := public.mc_outbox_claim(v_owner, v_outbox_key, 'digest');
  if jsonb_array_length(v_claim -> 'items') = 0 then
    raise exception 'Digest did not claim after unmute/outside quiet hours: %', v_claim;
  end if;

  select array_agg((x ->> 'id')::uuid) into v_ids from jsonb_array_elements(v_claim -> 'items') x;
  -- Invalid claim raises MC409
  begin
    perform public.mc_outbox_mark(v_owner, v_outbox_key, gen_random_uuid(), v_ids, 'sent', null);
    raise exception 'Invalid claim did not raise MC409';
  exception when sqlstate 'MC409' then null;
  end;

  -- Multiline error with \n \r \t allowed; \x07 rejected
  begin
    perform public.mc_outbox_mark(v_owner, v_outbox_key, (v_claim ->> 'claimToken')::uuid, v_ids, 'failed', E'Bad\x07err');
    raise exception 'Control char \x07 in p_error was accepted';
  exception when sqlstate '22023' then null;
  end;
  v_out := public.mc_outbox_mark(v_owner, v_outbox_key, (v_claim ->> 'claimToken')::uuid, v_ids, 'failed', E'Slack 503\tretry\r\nlater');
  if (v_out ->> 'updated')::integer <> array_length(v_ids, 1) then
    raise exception 'Multiline p_error failed to mark outbox items: %', v_out;
  end if;

  -- =========================================================================
  -- 5. Atomic client note acceptance (mc_memory_accept_proposal)
  -- =========================================================================
  insert into public.mc_memories (owner, engagement_id, profile, kind, content, source_mission_id, status)
  values (v_owner, v_eng, 'sales-revenue-ops', 'fact', 'Client prefers weekly Tuesday async Loom updates.', v_mission2, 'proposed')
  returning id into v_prop_id;

  insert into public.mc_memories (owner, engagement_id, profile, kind, content, source_mission_id, status)
  values (v_owner, v_eng, 'sales-revenue-ops', 'fact', 'Client prefers weekly Tuesday async Loom updates. (dup)', v_mission2, 'proposed')
  returning id into v_dup_prop_id;

  -- Other owner cannot accept
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_memory_accept_proposal(v_prop_id, null);
    raise exception 'Other owner accepted proposal';
  exception when sqlstate 'P0002' then null;
  end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_accepted_mem := public.mc_memory_accept_proposal(v_prop_id, 'Client prefers weekly Tuesday Loom updates.');
  if v_accepted_mem ->> 'status' <> 'active'
    or v_accepted_mem ->> 'acceptedBy' <> 'owner'
    or v_accepted_mem ->> 'content' <> 'Client prefers weekly Tuesday Loom updates.'
    or (select status from public.mc_memories where id = v_prop_id) <> 'archived' then
    raise exception 'mc_memory_accept_proposal did not atomically accept & archive: %', v_accepted_mem;
  end if;

  -- Accepting a duplicate text fails with MC409 and does NOT archive the second proposal
  begin
    perform public.mc_memory_accept_proposal(v_dup_prop_id, 'Client prefers weekly Tuesday Loom updates.');
    raise exception 'Duplicate accept succeeded';
  exception when sqlstate 'MC409' then null;
  end;
  if (select status from public.mc_memories where id = v_dup_prop_id) <> 'proposed' then
    raise exception 'Failed duplicate accept still archived the proposal!';
  end if;

  -- =========================================================================
  -- 6. Content library real archive (mc_library_archive)
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_lib_snap := public.mc_library_apply(jsonb_build_object(
    'action', 'create', 'engagementId', v_eng, 'kind', 'sop',
    'title', 'Acme Intake SOP', 'content', 'Always check Acme billing contact first.'));
  v_lib_id := (v_lib_snap #>> '{items,0,id}')::uuid;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_library_archive(v_lib_id);
    raise exception 'Other owner archived library item';
  exception when sqlstate 'P0002' then null;
  end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_lib_snap := public.mc_library_archive(v_lib_id);
  if exists (select 1 from jsonb_array_elements(v_lib_snap -> 'items') i where (i ->> 'id')::uuid = v_lib_id) then
    raise exception 'Archived library item still in snapshot: %', v_lib_snap;
  end if;
  if (public.mc_library_snapshot() -> 'items') @> jsonb_build_array(jsonb_build_object('id', v_lib_id)) then
    raise exception 'Archived library item reappeared on reload';
  end if;
  begin
    perform public.mc_library_apply(jsonb_build_object('action', 'save', 'id', v_lib_id, 'expectedVersion', 1, 'kind', 'sop', 'title', 'X', 'content', 'Y'));
    raise exception 'Saved archived library item';
  exception when sqlstate 'P0002' then null;
  end;

  -- =========================================================================
  -- 7. Client Desk: cd_lead_ingest, lead_edit, upwork_edit, deletes, back-link, cd_snapshot
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.cd_apply(jsonb_build_object('action', 'set_ingest_key', 'key', v_cd_key));

  -- cd_lead_ingest (as anon) returns { accepted, duplicate, leadId }
  set local role anon;
  v_ingest := public.cd_lead_ingest(v_cd_key, '{"leadKey":"audit-lead-1","name":"Cara","company":"Cara Co","email":"cara@example.com","note":"Needs automation"}');
  v_lead_id := (v_ingest ->> 'leadId')::uuid;
  if (v_ingest ->> 'accepted')::boolean is not true
    or (v_ingest ->> 'duplicate')::boolean is not false
    or v_lead_id is null then
    raise exception 'cd_lead_ingest first response wrong: %', v_ingest;
  end if;
  v_ingest_dup := public.cd_lead_ingest(v_cd_key, '{"leadKey":"audit-lead-1","name":"Cara"}');
  if (v_ingest_dup ->> 'accepted')::boolean is not false
    or (v_ingest_dup ->> 'duplicate')::boolean is not true
    or (v_ingest_dup ->> 'leadId')::uuid <> v_lead_id then
    raise exception 'cd_lead_ingest duplicate response wrong: %', v_ingest_dup;
  end if;
  reset role;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- Create an mc_inbox -> mc_missions row referencing leadId with null engagement_id
  insert into public.mc_missions (owner, request_id, template, title, objective, definition_of_done)
  values (v_owner, gen_random_uuid(), 'lead_triage', 'Lead triage · Cara', 'Triage Cara', 'Done')
  returning id into v_inbox_lead_mission;
  insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload, status, mission_id, done_at)
  values (v_owner, 'lead', 'lead:' || v_lead_id::text, 'lead.received', 'lead:' || v_lead_id::text, 'Cara lead',
    jsonb_build_object('leadId', v_lead_id::text, 'name', 'Cara'), 'done', v_inbox_lead_mission, clock_timestamp())
  returning id into v_inbox_id;

  -- lead_edit
  v_cd_snap := public.cd_apply(jsonb_build_object(
    'action', 'lead_edit', 'id', v_lead_id, 'name', 'Cara Lee', 'company', 'Cara Ops', 'channel', 'Email'));
  if not exists (
    select 1 from jsonb_array_elements(v_cd_snap -> 'leads') l
    where (l ->> 'id')::uuid = v_lead_id and l ->> 'name' = 'Cara Lee' and l ->> 'company' = 'Cara Ops'
  ) then
    raise exception 'lead_edit did not update lead: %', v_cd_snap;
  end if;

  -- lead_to_outreach -> outreach_to_client -> lead_to_client: single engagement + mission back-link
  v_cd_snap := public.cd_apply(jsonb_build_object('action', 'lead_to_outreach', 'id', v_lead_id));
  select (o ->> 'id')::uuid into strict v_outreach_id
  from jsonb_array_elements(v_cd_snap -> 'outreach') o where (o ->> 'leadId')::uuid = v_lead_id;

  v_cd_snap := public.cd_apply(jsonb_build_object('action', 'outreach_to_client', 'id', v_outreach_id));
  select (l ->> 'engagementId')::uuid into strict v_eng2
  from jsonb_array_elements(v_cd_snap -> 'leads') l where (l ->> 'id')::uuid = v_lead_id;
  if v_eng2 is null then
    raise exception 'outreach_to_client did not link lead';
  end if;
  if (select engagement_id from public.mc_missions where id = v_inbox_lead_mission) <> v_eng2 then
    raise exception 'outreach_to_client did not back-link mc_missions via mc_inbox leadId';
  end if;

  -- Calling lead_to_client afterwards reuses v_eng2 without creating a duplicate engagement
  v_cd_snap := public.cd_apply(jsonb_build_object('action', 'lead_to_client', 'id', v_lead_id));
  if (select count(*) from public.engagements where owner = v_owner and client = 'Cara Ops') <> 1 then
    raise exception 'Duplicate engagement created by lead_to_client';
  end if;

  -- lead_to_outreach copies existing lead.engagement_id onto the new cd_outreach row
  v_cd_snap := public.cd_apply('{"action":"lead_add","name":"Dan","company":"Dan LLC"}');
  select (l ->> 'id')::uuid into strict v_lead_id
  from jsonb_array_elements(v_cd_snap -> 'leads') l where l ->> 'name' = 'Dan';
  v_cd_snap := public.cd_apply(jsonb_build_object('action', 'lead_to_client', 'id', v_lead_id));
  v_cd_snap := public.cd_apply(jsonb_build_object('action', 'lead_to_outreach', 'id', v_lead_id));
  if not exists (
    select 1 from jsonb_array_elements(v_cd_snap -> 'outreach') o
    where (o ->> 'leadId')::uuid = v_lead_id
      and (o ->> 'engagementId')::uuid = (
        select (l ->> 'engagementId')::uuid from jsonb_array_elements(v_cd_snap -> 'leads') l where (l ->> 'id')::uuid = v_lead_id
      )
  ) then
    raise exception 'lead_to_outreach did not copy engagement_id: %', v_cd_snap -> 'outreach';
  end if;

  -- Verify cd_snapshot includes engagements with kickoffMissionId (for Acme Corp's open kickoff)
  if not exists (
    select 1 from jsonb_array_elements(v_cd_snap -> 'engagements') e
    where (e ->> 'id')::uuid = v_eng and (e ->> 'kickoffMissionId')::uuid = v_mission2
  ) then
    raise exception 'cd_snapshot engagements missing open kickoffMissionId: %', v_cd_snap -> 'engagements';
  end if;

  -- upwork_edit & delete P0002 checks
  v_cd_snap := public.cd_apply('{"action":"upwork_save","jobTitle":"Zapier migration","connects":8}');
  v_upwork_id := (v_cd_snap #>> '{upwork,0,id}')::uuid;
  v_cd_snap := public.cd_apply(jsonb_build_object('action', 'upwork_edit', 'id', v_upwork_id, 'jobTitle', 'n8n migration', 'status', 'interview'));
  if (v_cd_snap #>> '{upwork,0,jobTitle}') <> 'n8n migration' or (v_cd_snap #>> '{upwork,0,status}') <> 'interview' then
    raise exception 'upwork_edit failed: %', v_cd_snap -> 'upwork';
  end if;
  begin
    perform public.cd_apply(jsonb_build_object('action', 'outreach_delete', 'id', gen_random_uuid()));
    raise exception 'outreach_delete missing id did not raise P0002';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    perform public.cd_apply(jsonb_build_object('action', 'upwork_delete', 'id', gen_random_uuid()));
    raise exception 'upwork_delete missing id did not raise P0002';
  exception when sqlstate 'P0002' then null;
  end;

  -- =========================================================================
  -- 8. Trigger mc_timers_mission_cancel
  -- =========================================================================
  insert into public.mc_timers (owner, kind, due_at, recurrence, session_key, template, title, status, created_by, mission_id)
  values
    (v_owner, 'follow_up', clock_timestamp() + interval '2 days', 'none', 'mission:' || v_mission2, 'follow_up', 'Pending FU', 'pending', 'agent', v_mission2),
    (v_owner, 'follow_up', clock_timestamp() - interval '1 day', 'none', 'mission:' || v_mission2 || ':old', 'follow_up', 'Fired FU', 'fired', 'agent', v_mission2),
    (v_owner, 'schedule', clock_timestamp() + interval '7 days', 'weekly', 'timer:sched-keep', 'founder_brief', 'Founder brief', 'pending', 'owner', v_mission2);
  select id into v_timer_follow from public.mc_timers where owner = v_owner and title = 'Pending FU';
  select id into v_timer_fired from public.mc_timers where owner = v_owner and title = 'Fired FU';
  select id into v_timer_sched from public.mc_timers where owner = v_owner and title = 'Founder brief';

  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'cancel', 'missionId', v_mission2,
    'expectedVersion', (select version from public.mc_missions where id = v_mission2),
    'note', 'Canceled in test'));
  if (select status from public.mc_timers where id = v_timer_follow) <> 'canceled'
    or (select status from public.mc_timers where id = v_timer_fired) <> 'fired'
    or (select status from public.mc_timers where id = v_timer_sched) <> 'pending' then
    raise exception 'mc_timers_mission_cancel did not cancel only pending follow_up timers';
  end if;

  -- =========================================================================
  -- 9. Legacy mc_ingest_business_event checks mc_inbox & appends source_context
  -- =========================================================================
  insert into public.mc_missions (owner, request_id, template, title, objective, definition_of_done, source_context)
  values (v_owner, gen_random_uuid(), 'automation_recovery', 'Automation recovery · WF-INBOX', 'Recover', 'Done', 'Initial inbox context')
  returning id into v_inc_inbox_mission;
  perform public.mc_seed_assignments(v_inc_inbox_mission, (select steps from public.mc_mission_templates where key = 'automation_recovery'));
  insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload, status, mission_id, done_at)
  values (v_owner, 'n8n', 'inbox-inc-1', 'n8n.failed', 'workflow:WF-INBOX', 'First inbox failure',
    '{"workflowId":"WF-INBOX"}'::jsonb, 'done', v_inc_inbox_mission, clock_timestamp());

  v_out := public.mc_ingest_business_event(v_owner, v_incident_key, '{
    "type":"incident.workflow_failed",
    "eventId":"legacy-inc-2",
    "occurredAt":"2026-12-14T01:00:00Z",
    "summary":"Second failure from legacy path",
    "references":["n8n-exec:99","n8n-wf:WF-INBOX"]
  }');
  if (v_out ->> 'missionId')::uuid <> v_inc_inbox_mission or (v_out ->> 'merged')::boolean is not true then
    raise exception 'mc_ingest_business_event did not merge into mc_inbox recovery mission: %', v_out;
  end if;
  if (select source_context from public.mc_missions where id = v_inc_inbox_mission) not like '%Second failure from legacy path%' then
    raise exception 'mc_ingest_business_event did not append failure facts to source_context';
  end if;

  -- =========================================================================
  -- 10. 30-day cadence & Product Suite spend edit/delete
  -- =========================================================================
  perform public.mc_schedule_save('weekly_review', 30, clock_timestamp() + interval '30 days', true);
  if (select cadence_days from public.mc_schedules where owner = v_owner and template = 'weekly_review') <> 30 then
    raise exception '30-day schedule was not saved';
  end if;
  -- Adopt into mc_timers as monthly
  perform public.mc_always_on_settings_save('{"timersEnabled":true}');
  if (select recurrence from public.mc_timers where owner = v_owner and kind = 'schedule' and template = 'weekly_review') <> 'monthly' then
    raise exception '30-day schedule was not adopted as monthly timer';
  end if;

  v_proj_id := (public.mc_suite_project_save('{"name":"Audit Kit","offer":"SOPs","currency":"USD","stage":"build","spendCapMinor":10000}') ->> 'id')::uuid;
  perform public.mc_suite_spend_add(v_proj_id, 4000, 'Design');
  perform public.mc_suite_spend_add(v_proj_id, 3000, 'Ads');
  select id into v_spend1_id from public.mc_suite_spend where project_id = v_proj_id and note = 'Design';
  select id into v_spend2_id from public.mc_suite_spend where project_id = v_proj_id and note = 'Ads';

  -- Over cap update refused
  begin
    perform public.mc_suite_spend_update(v_spend1_id, 8000, 'Too big', null);
    raise exception 'Over-cap spend update succeeded';
  exception when sqlstate 'P0001' then null;
  end;

  v_out := public.mc_suite_spend_update(v_spend1_id, 5500, 'Design v2', date '2026-12-10');
  if (v_out ->> 'spentMinor')::bigint <> 8500 then
    raise exception 'Spend update did not recompute spentMinor: %', v_out;
  end if;

  -- Other owner cannot update or delete
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_suite_spend_delete(v_spend2_id);
    raise exception 'Other owner deleted spend';
  exception when sqlstate 'P0002' then null;
  end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_out := public.mc_suite_spend_delete(v_spend2_id);
  if (v_out ->> 'spentMinor')::bigint <> 5500 or (v_out ->> 'deleted')::boolean is not true then
    raise exception 'Spend delete did not recompute spentMinor: %', v_out;
  end if;
  v_out := public.mc_suite_get();
  if (v_out -> 0 ->> 'spentMinor')::bigint <> 5500
    or jsonb_array_length(v_out -> 0 -> 'spend') <> 1
    or (v_out -> 0 -> 'spend' -> 0 ->> 'amountMinor')::bigint <> 5500
    or (v_out -> 0 -> 'spend' -> 0 ->> 'note') <> 'Design v2'
    or (v_out -> 0 -> 'spend' -> 0 ->> 'spentOn') <> '2026-12-10' then
    raise exception 'mc_suite_get did not reflect spend update/delete: %', v_out;
  end if;
end;
$test$;

rollback;
