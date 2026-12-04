-- Run on a disposable database with Mission Control migrations applied.
begin;
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('d', 64);
  v_profiles jsonb := '{"sales-revenue-ops":"ready","nash":"ready","miku":"ready","delivery-client-ops":"ready","finance-back-office":"ready"}';
  v_mission uuid;
  v_step text;
  v_lease jsonb;
  v_attempt uuid;
  v_assignee text;
  v_draft text := 'Confirmed scope evidence is available in the fixture agreement.';
  v_handoff text := 'The confirmed scope and checklist are available at https://app.clickup.com/t/fixture.';
  v_receipt text := 'Confirmed the authorized task and checklist in the target ClickUp List.';
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner,key_digest) values (v_owner,sha256(convert_to(v_key,'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action','create','requestId',gen_random_uuid(),'template','client_kickoff'));
  select id into strict v_mission from public.mc_missions where owner = v_owner;

  v_lease := public.mc_worker_lease(v_key,v_profiles,true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'stepKey' is distinct from 'scope'
    or not public.mc_worker_record_run(v_key,v_attempt,'run_missing')
    or not public.mc_worker_finish(v_key,v_attempt,null,'missing_evidence','A signed scope and client start date are missing.') then
    raise exception 'Structured missing evidence did not block the kickoff';
  end if;
  if not exists (select 1 from public.mc_assignments
    where mission_id = v_mission and step_key = 'scope' and status = 'blocked' and artifact is null)
    or not exists (select 1 from public.mc_mission_events where mission_id = v_mission and action = 'hermes_blocked'
      and note = 'Missing evidence: A signed scope and client start date are missing.') then
    raise exception 'Blocking created an artifact or lost the specific exception';
  end if;

  update public.mc_assignments set status = 'returned', version = version + 1 where mission_id = v_mission and step_key = 'scope';
  foreach v_step in array array['scope','checklist','billing'] loop
    v_lease := public.mc_worker_lease(v_key,v_profiles,true);
    v_attempt := (v_lease ->> 'attemptId')::uuid;
    v_assignee := case v_step when 'scope' then 'sales-revenue-ops' when 'checklist' then 'delivery-client-ops'
      else 'finance-back-office' end;
    if v_lease ->> 'profile' is distinct from v_assignee or v_lease ->> 'stepKey' is distinct from v_step
      or v_lease ->> 'purpose' is distinct from 'assignment'
      or not public.mc_worker_record_run(v_key,v_attempt,'run_' || v_step)
      or not public.mc_worker_finish(v_key,v_attempt,v_draft,null) then
      raise exception 'Worker did not submit kickoff step %', v_step;
    end if;

    v_lease := public.mc_worker_lease(v_key,v_profiles,true);
    v_attempt := (v_lease ->> 'attemptId')::uuid;
    if v_lease ->> 'profile' is distinct from 'nash' or v_lease ->> 'purpose' is distinct from 'review'
      or v_lease ->> 'stepKey' is distinct from v_step
      or not public.mc_worker_record_run(v_key,v_attempt,'run_review_' || v_step)
      or not public.mc_worker_review_finish(v_key,v_attempt,jsonb_build_object(
        'decision','accept','quote',v_draft,'reason','The draft matches the authorized evidence.')) then
      raise exception 'Independent review did not advance kickoff step %', v_step;
    end if;
  end loop;

  if public.mc_worker_lease(v_key,v_profiles,true) is not null
    or not exists (select 1 from public.mc_assignments
      where mission_id = v_mission and step_key = 'kickoff_receipt' and status = 'ready') then
    raise exception 'Worker dispatched the externally governed task or did not release it';
  end if;

  -- An arbitrary submitted note cannot substitute for the action service receipt.
  update public.mc_assignments set status = 'submitted',
    artifact = jsonb_build_object('kind','note','reference','https://app.clickup.com/t/fixture','summary',v_receipt)
  where mission_id = v_mission and step_key = 'kickoff_receipt';
  if public.mc_worker_lease(v_key,v_profiles,true) is not null then
    raise exception 'Worker acknowledged an unverified ClickUp receipt';
  end if;
  update public.mc_assignments set status = 'ready', artifact = null where mission_id = v_mission and step_key = 'kickoff_receipt';

  perform public.mc_record_external_receipt(v_mission,'kickoff_receipt','ClickUp','https://app.clickup.com/t/fixture',v_receipt);
  v_lease := public.mc_worker_lease(v_key,v_profiles,true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'profile' is distinct from 'nash' or v_lease ->> 'purpose' is distinct from 'review'
    or v_lease #>> '{priorArtifact,kind}' is distinct from 'receipt'
    or not public.mc_worker_record_run(v_key,v_attempt,'run_acknowledge')
    or not public.mc_worker_review_finish(v_key,v_attempt,jsonb_build_object(
      'decision','accept','quote',v_receipt,'reason','Acknowledging the recorded ClickUp evidence.')) then
    raise exception 'Receiving profile failed to acknowledge the verified receipt';
  end if;

  v_lease := public.mc_worker_lease(v_key,v_profiles,true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'profile' is distinct from 'nash' or v_lease ->> 'stepKey' is distinct from 'handoff'
    or not public.mc_worker_record_run(v_key,v_attempt,'run_handoff')
    or not public.mc_worker_finish(v_key,v_attempt,v_handoff,null) then
    raise exception 'The final internal handoff was not produced';
  end if;

  update public.mc_assignments set artifact = jsonb_set(artifact, '{summary}', to_jsonb(v_draft))
    where mission_id = v_mission and step_key = 'handoff';
  if public.mc_worker_lease(v_key,v_profiles,true) is not null then
    raise exception 'Worker reviewed a final handoff that omitted the exact receipt link';
  end if;
  update public.mc_assignments set artifact = jsonb_set(artifact, '{summary}', to_jsonb(v_handoff))
    where mission_id = v_mission and step_key = 'handoff';

  v_lease := public.mc_worker_lease(v_key,v_profiles,true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'profile' is distinct from 'miku' or v_lease #>> '{prerequisites,0,artifact,kind}' is distinct from 'receipt'
    or not public.mc_worker_record_run(v_key,v_attempt,'run_final_review')
    or not public.mc_worker_review_finish(v_key,v_attempt,jsonb_build_object(
      'decision','accept','quote','This quote is absent from the draft.','reason','The quote is fabricated.')) then
    raise exception 'Final independent review did not receive the verified evidence';
  end if;
  if not exists (select 1 from public.mc_assignments
    where mission_id = v_mission and step_key = 'handoff' and status = 'submitted') then
    raise exception 'The worker accepted final output with a fabricated quote';
  end if;

  update public.mc_assignments set version = version + 1
    where mission_id = v_mission and step_key = 'handoff';
  v_lease := public.mc_worker_lease(v_key,v_profiles,true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'profile' is distinct from 'miku' or v_lease ->> 'purpose' is distinct from 'review'
    or not public.mc_worker_record_run(v_key,v_attempt,'run_final_revised')
    or not public.mc_worker_review_finish(v_key,v_attempt,jsonb_build_object(
      'decision','accept','quote',v_handoff,'reason','The internal handoff is grounded in the accepted receipt.')) then
    raise exception 'Miku did not accept the grounded internal handoff';
  end if;
  if exists (select 1 from public.mc_assignments where mission_id = v_mission and status <> 'accepted') then
    raise exception 'One or more kickoff assignments did not reach accepted';
  end if;
end $test$;
rollback;
