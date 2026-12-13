-- Always-on build, phase 3: approvals that pause and resume. Rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_worker text := repeat('8', 64);
  v_sales jsonb := '{"sales-revenue-ops":"ready"}';
  v_mission uuid;
  v_second uuid;
  v_step uuid;
  v_version integer;
  v_lease jsonb;
  v_attempt uuid;
  v_out jsonb;
  v_request uuid;
  v_action uuid;
  v_ok boolean;
begin
  if not has_function_privilege('anon', 'public.mc_worker_ask_owner(text,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_owner_answer(uuid,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_owner_answer(uuid,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_waiting_on_you()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_owner_requests_expire(uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.mc_owner_requests', 'UPDATE') then
    raise exception 'Unexpected approval privileges';
  end if;

  insert into auth.users (id) values (v_owner), (v_other);
  perform public.mc_agent_seed(v_owner);
  insert into public.mc_worker_keys (owner, key_digest) values (v_owner, sha256(convert_to(v_worker, 'UTF8')));

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'lead_triage',
    'requestId', gen_random_uuid(), 'title', 'Lead triage · Delta', 'objective', 'Qualify Delta'));
  select id into strict v_mission from public.mc_missions where owner = v_owner and title = 'Lead triage · Delta';
  select id into strict v_step from public.mc_assignments where mission_id = v_mission;
  perform set_config('request.jwt.claim.sub', '', true);

  v_lease := public.mc_worker_lease(v_worker, v_sales, false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  perform public.mc_worker_record_run(v_worker, v_attempt, 'run_delta_1');

  begin
    perform public.mc_worker_ask_owner(v_worker, v_attempt, '{"question":"Which?","options":["a","b","c","d","e"]}');
    raise exception 'Five options were accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.mc_worker_ask_owner(repeat('0', 64), v_attempt, '{"question":"Which offer?"}');
    raise exception 'A bad key asked the owner';
  exception when sqlstate '28000' then null;
  end;

  -- Asking ends the attempt and parks the step with its draft.
  select version into v_version from public.mc_assignments where id = v_step;
  v_out := public.mc_worker_ask_owner(v_worker, v_attempt,
    '{"question":"Which offer should I lead with?","options":["Audit","Retainer"],"context":"Delta asked about both.","draft":"Hi Delta, thanks for reaching out."}');
  v_request := (v_out ->> 'requestId')::uuid;
  if v_request is null
    or (select status from public.mc_assignments where id = v_step) <> 'waiting_owner'
    or (select version from public.mc_assignments where id = v_step) <> v_version + 1
    or (select artifact ->> 'summary' from public.mc_assignments where id = v_step) <> 'Hi Delta, thanks for reaching out.'
    or not exists (select 1 from public.mc_hermes_attempts where id = v_attempt and status = 'submitted' and finished_at is not null)
    or not exists (select 1 from public.mc_owner_requests where id = v_request and status = 'open' and kind = 'choose'
      and options = array['Audit', 'Retainer'] and assignment_id = v_step and attempt_id = v_attempt)
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_step and action = 'asked_owner') then
    raise exception 'Asking the owner did not park the step: %', v_out;
  end if;

  -- The stale attempt cannot finish the step, and a waiting step is never leased.
  v_ok := public.mc_worker_finish(v_worker, v_attempt, 'Late output', null);
  if (select status from public.mc_assignments where id = v_step) <> 'waiting_owner' then
    raise exception 'A stale attempt finished a waiting step';
  end if;
  if public.mc_worker_lease(v_worker, v_sales, false) is not null then
    raise exception 'A waiting step was leased';
  end if;

  -- Waiting on you lists the question; the mission still reads as in progress.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_out := public.mc_waiting_on_you();
  if (v_out ->> 'count')::integer <> 1 or v_out #>> '{items,0,kind}' <> 'question'
    or v_out #>> '{items,0,id}' <> v_request::text or v_out #>> '{items,0,options,1}' <> 'Retainer'
    or v_out #>> '{items,0,assignee}' <> 'sales-revenue-ops' then
    raise exception 'Waiting on you is wrong: %', v_out;
  end if;
  if (select m ->> 'status' from jsonb_array_elements(public.mc_missions_snapshot() -> 'missions') m
      where (m ->> 'id')::uuid = v_mission) <> 'in_progress' then
    raise exception 'A waiting mission did not read as in progress';
  end if;

  -- Only the owner answers; the answer goes through the inbox and resumes the step.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_owner_answer(v_request, 'Audit');
    raise exception 'Another owner answered';
  exception when sqlstate 'P0002' then null;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  begin
    perform public.mc_owner_answer(v_request, '');
    raise exception 'An empty answer was accepted';
  exception when sqlstate '22023' then null;
  end;
  v_out := public.mc_owner_answer(v_request, 'Lead with the audit.');
  if not exists (select 1 from public.mc_inbox where id = (v_out ->> 'inboxId')::uuid and kind = 'owner.answer'
      and status = 'pending' and session_key = 'mission:' || v_mission) then
    raise exception 'The answer did not reach the inbox: %', v_out;
  end if;
  begin
    perform public.mc_owner_answer(v_request, 'Again');
    raise exception 'A question was answered twice';
  exception when sqlstate 'MC409' then null;
  end;
  perform set_config('request.jwt.claim.sub', '', true);

  perform public.mc_worker_process_inbox(v_worker, 10);
  if (select status from public.mc_assignments where id = v_step) <> 'returned'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_step and action = 'return'
      and note like 'Ramon answered your question. Question: Which offer should I lead with?%Answer: Lead with the audit.') then
    raise exception 'The answer did not resume the step';
  end if;

  v_lease := public.mc_worker_lease(v_worker, v_sales, false);
  if (v_lease ->> 'attemptId') is null or v_lease ->> 'reviewFeedback' not like '%Answer: Lead with the audit.'
    or v_lease #>> '{priorArtifact,summary}' <> 'Hi Delta, thanks for reaching out.' then
    raise exception 'The next attempt did not get the draft and the answer: %', v_lease;
  end if;

  -- Two questions per step at most.
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  v_request := (public.mc_worker_ask_owner(v_worker, v_attempt, '{"question":"Send this week or next?"}') ->> 'requestId')::uuid;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_owner_answer(v_request, 'This week.');
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.mc_worker_process_inbox(v_worker, 10);
  v_attempt := (public.mc_worker_lease(v_worker, v_sales, false) ->> 'attemptId')::uuid;
  begin
    perform public.mc_worker_ask_owner(v_worker, v_attempt, '{"question":"One more thing?"}');
    raise exception 'A third question was accepted';
  exception when sqlstate 'MC409' then null;
  end;
  perform public.mc_worker_record_run(v_worker, v_attempt, 'run_delta_3');
  if not public.mc_worker_finish(v_worker, v_attempt, 'Qualified; draft ready.', null) then
    raise exception 'The resumed step could not finish';
  end if;

  -- Canceling a mission cancels its open question.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'lead_triage',
    'requestId', gen_random_uuid(), 'title', 'Lead triage · Echo', 'objective', 'Qualify Echo'));
  select id into strict v_second from public.mc_missions where owner = v_owner and title = 'Lead triage · Echo';
  perform set_config('request.jwt.claim.sub', '', true);
  v_attempt := (public.mc_worker_lease(v_worker, v_sales, false) ->> 'attemptId')::uuid;
  v_request := (public.mc_worker_ask_owner(v_worker, v_attempt, '{"question":"Is Echo a partner or a client?"}') ->> 'requestId')::uuid;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'cancel', 'missionId', v_second,
    'expectedVersion', (select version from public.mc_missions where id = v_second), 'note', 'Not a fit.'));
  if (select status from public.mc_owner_requests where id = v_request) <> 'canceled'
    or exists (select 1 from public.mc_assignments where mission_id = v_second and status = 'waiting_owner') then
    raise exception 'Canceling the mission left its question open';
  end if;
  begin
    perform public.mc_owner_answer(v_request, 'Client');
    raise exception 'A canceled question was answered';
  exception when sqlstate 'MC409' then null;
  end;

  -- A pending action opens an approve_action request; the decision closes it and is recorded.
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.mc_actions (mission_id, owner, revision, title, checklist, list_id, action_type, destination)
  values (v_mission, v_owner, 1, 'Send intro to Delta', array['Send intro to Delta'], 'external', 'email_draft', 'delta@example.com')
  returning id into v_action;
  select id into strict v_request from public.mc_owner_requests where action_id = v_action and kind = 'approve_action' and status = 'open';
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_out := public.mc_waiting_on_you();
  if not exists (select 1 from jsonb_array_elements(v_out -> 'items') i where i ->> 'kind' = 'action'
      and i ->> 'id' = v_action::text and i ->> 'actionType' = 'email_draft')
    or not exists (select 1 from jsonb_array_elements(v_out -> 'items') i where i ->> 'kind' = 'review')
    or exists (select 1 from jsonb_array_elements(v_out -> 'items') i where i ->> 'id' = v_request::text) then
    raise exception 'Waiting on you did not list the action and the review once: %', v_out;
  end if;
  begin
    perform public.mc_owner_answer(v_request, 'yes');
    raise exception 'An action request was answered as a question';
  exception when sqlstate 'MC409' then null;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  update public.mc_actions set status = 'rejected', reason = 'Wrong tone' where id = v_action;
  if (select status from public.mc_owner_requests where id = v_request) <> 'answered'
    or (select answer from public.mc_owner_requests where id = v_request) <> 'Rejected: Wrong tone'
    or not exists (select 1 from public.mc_inbox where owner = v_owner and kind = 'owner.answer' and status = 'done'
      and source_event_id = v_request::text and payload ->> 'decision' = 'rejected') then
    raise exception 'The action decision did not close its request';
  end if;

  -- An unanswered question expires after its deadline and blocks the step.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'lead_triage',
    'requestId', gen_random_uuid(), 'title', 'Lead triage · Foxtrot', 'objective', 'Qualify Foxtrot'));
  select id into strict v_second from public.mc_missions where owner = v_owner and title = 'Lead triage · Foxtrot';
  perform set_config('request.jwt.claim.sub', '', true);
  v_attempt := (public.mc_worker_lease(v_worker, v_sales, false) ->> 'attemptId')::uuid;
  v_request := (public.mc_worker_ask_owner(v_worker, v_attempt, '{"question":"Budget known?"}') ->> 'requestId')::uuid;
  update public.mc_owner_requests set expires_at = now() - interval '1 minute' where id = v_request;
  perform public.mc_worker_process_inbox(v_worker, 10);
  if (select status from public.mc_owner_requests where id = v_request) <> 'expired'
    or not exists (select 1 from public.mc_assignments where mission_id = v_second and status = 'blocked') then
    raise exception 'An overdue question did not expire';
  end if;
end;
$test$;

rollback;
