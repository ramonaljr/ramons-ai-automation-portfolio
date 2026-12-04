-- Run against a disposable database with the Mission Control migrations applied.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_engagement uuid := gen_random_uuid();
  v_outside_engagement uuid := gen_random_uuid();
  v_key text := repeat('a', 64);
  v_other_key text := repeat('b', 64);
  v_mission uuid;
  v_assignment uuid;
  v_lease jsonb;
  v_attempt uuid;
  v_output text := 'The fixture contains a confirmed start date and an approved budget.';
  v_profiles jsonb := '{"sales-revenue-ops":"ready","nash":"ready","miku":"ready","delivery-client-ops":"ready","finance-back-office":"ready"}';
begin
  if has_function_privilege('anon', 'public.mc_hermes_runtime_snapshot()', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_worker_lease_review(uuid,jsonb)', 'EXECUTE')
    or has_table_privilege('anon', 'public.mc_worker_keys', 'SELECT') then
    raise exception 'Worker diagnostics or internal privileges exposed';
  end if;

  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner,key_digest)
  values (v_owner, sha256(convert_to(v_key,'UTF8'))), (v_other, sha256(convert_to(v_other_key,'UTF8')));
  insert into public.engagements(id,owner,client,project)
    values (v_engagement,v_owner,'Fixture client','Fixture project'),
      (v_outside_engagement,v_owner,'Outside client','Outside project');
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform public.mc_library_apply('{"action":"create","kind":"sop","title":"Different owner","content":"Outside owner SOP"}');
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_library_apply('{"action":"create","kind":"sop","title":"Global SOP","content":"Match lead volume to capacity."}');
  perform public.mc_library_apply('{"action":"create","kind":"artifact","title":"Owner artifact","content":"Keep this artifact in the library."}');
  perform public.mc_library_apply(jsonb_build_object('action','create','kind','sop','title','Current engagement SOP',
    'content','Confirm the stated budget before scoring.','engagementId',v_engagement));
  perform public.mc_library_apply(jsonb_build_object('action','create','kind','sop','title','Outside engagement SOP',
    'content','This SOP is out of scope.','engagementId',v_outside_engagement));
  v_mission := (public.mc_mission_apply(jsonb_build_object('action','create',
    'requestId', gen_random_uuid(), 'template', 'lead_review', 'sourceContext', v_output,
    'engagementId',v_engagement)) #>> '{missions,0,id}')::uuid;
  select id into v_assignment from public.mc_assignments where mission_id = v_mission and step_key = 'qualification';

  if public.mc_worker_lease(v_other_key, v_profiles, true) is not null then
    raise exception 'Another owner leased work from the fixture mission';
  end if;

  v_lease := public.mc_worker_lease(v_key, v_profiles, true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_attempt is null or v_lease ->> 'profile' <> 'sales-revenue-ops' or v_lease ->> 'sourceContext' <> v_output
    or v_lease ->> 'purpose' <> 'assignment' then
    raise exception 'Invalid worker lease';
  end if;
  if jsonb_array_length(v_lease #> '{operatingContext,library}') is distinct from 2
    or not exists (
      select 1 from jsonb_array_elements(v_lease #> '{operatingContext,library}') as document
      where document ->> 'content' = 'Confirm the stated budget before scoring.'
        and document ->> 'scope' = 'engagement'
    )
    or not exists (
      select 1 from jsonb_array_elements(v_lease #> '{operatingContext,library}') as document
      where document ->> 'content' = 'Match lead volume to capacity.'
        and document ->> 'scope' = 'general'
    ) then
    raise exception 'Worker lease missed approved SOP content or included out-of-scope material';
  end if;
  if public.mc_worker_lease(v_key, v_profiles, true) is not null then
    raise exception 'Worker dispatched a duplicate or unready assignment';
  end if;
  if public.mc_worker_finish(v_key, v_attempt, v_output, null) then
    raise exception 'Worker submitted a draft without a native run';
  end if;
  if public.mc_worker_record_run(v_other_key, v_attempt, 'run_other') then
    raise exception 'Worker updated another owner run';
  end if;
  if not public.mc_worker_record_run(v_key, v_attempt, 'run_producer', '{"input_tokens":17,"output_tokens":7}')
    or not public.mc_worker_finish(v_key, v_attempt, v_output, null) then
    raise exception 'Worker could not record and submit the actual native output';
  end if;
  if (select status from public.mc_assignments where id = v_assignment) <> 'submitted'
    or public.mc_worker_lease(v_key, v_profiles, false) is not null then
    raise exception 'Worker self-accepted or review lacked opt-in';
  end if;

  v_lease := public.mc_worker_lease(v_key, v_profiles, true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_attempt is null or v_lease ->> 'purpose' <> 'review' or v_lease ->> 'profile' <> 'nash' then
    raise exception 'Worker did not pick the independent receiving profile';
  end if;
  if not public.mc_worker_record_run(v_key, v_attempt, 'run_reviewer')
    or not public.mc_worker_review_finish(v_key, v_attempt,
      jsonb_build_object('decision','accept','quote',v_output,'reason','The draft matches the supplied source.')) then
    raise exception 'Independent review write failed';
  end if;
  if (select status from public.mc_assignments where id = v_assignment) <> 'accepted' then
    raise exception 'Independent verified review did not accept the draft';
  end if;

  v_lease := public.mc_worker_lease(v_key, v_profiles, true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_attempt is null or v_lease ->> 'purpose' <> 'assignment' or v_lease ->> 'profile' <> 'nash'
    or v_lease #>> '{prerequisites,0,artifact,summary}' is distinct from v_output then
    raise exception 'Receiving assignment did not receive accepted evidence';
  end if;

  update public.mc_hermes_attempts set lease_until = now() - interval '1 minute' where id = v_attempt;
  if public.mc_worker_record_run(v_key, v_attempt, 'run_expired')
    or public.mc_worker_finish(v_key, v_attempt, v_output, null) then
    raise exception 'Expired worker output was accepted';
  end if;
  if public.mc_worker_lease(v_key, v_profiles, true) is not null then
    raise exception 'Expired worker execution was transparently retried';
  end if;
  if not exists (select 1 from public.mc_hermes_attempts where id = v_attempt and status = 'expired') then
    raise exception 'Expired worker execution was not reconciled';
  end if;

  perform public.mc_mission_apply(jsonb_build_object('action','create',
    'requestId', gen_random_uuid(), 'template', 'client_kickoff','priority','urgent'));
  select id into strict v_mission from public.mc_missions where owner = v_owner and template = 'client_kickoff';
  update public.mc_assignments set status = 'accepted',
    artifact = jsonb_build_object('kind','note','reference','fixture','summary',v_output)
  where mission_id = v_mission and step_key in ('scope','checklist','billing');
  update public.mc_assignments set status = 'ready' where mission_id = v_mission and step_key = 'kickoff_receipt';

  if public.mc_worker_lease(v_key, v_profiles, true) is not null then
    raise exception 'Worker attempted to lease a governed external receipt';
  end if;
  perform public.mc_mission_apply(jsonb_build_object('action','create',
    'requestId', gen_random_uuid(), 'template', 'founder_brief','priority','urgent'));
  update public.mc_worker_keys set dispatch_paused = true where owner = v_owner;
  if public.mc_worker_lease(v_key, v_profiles, false) is not null then
    raise exception 'Paused worker dispatched assignments';
  end if;
  update public.mc_worker_keys set dispatch_paused = false, daily_token_budget = 20 where owner = v_owner;
  if public.mc_worker_lease(v_key, v_profiles, false) is not null then
    raise exception 'Worker ignored UTC daily token budget or missing usage';
  end if;
  update public.mc_worker_keys set daily_token_budget = null, max_concurrent = 1 where owner = v_owner;
  v_lease := public.mc_worker_lease(v_key, v_profiles, false);
  if v_lease ->> 'profile' is distinct from 'nash'
    or v_lease #>> '{operatingContext,missionFacts,0,title}' is null then
    raise exception 'Worker failed to resume or provide bounded founder evidence';
  end if;
  perform public.mc_mission_apply(jsonb_build_object('action','create',
    'requestId', gen_random_uuid(), 'template', 'client_issue','priority','urgent'));
  if public.mc_worker_lease(v_key, v_profiles || '{"client-success":"ready"}', false) is not null then
    raise exception 'Worker ignored max concurrency across profiles';
  end if;

  if public.mc_hermes_runtime_snapshot() ->> 'lastPollAt' is null then
    raise exception 'Worker polling did not update runtime diagnostics';
  end if;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  if exists (
    select 1 from jsonb_array_elements(public.mc_hermes_runtime_snapshot() -> 'profiles') profile
    where jsonb_typeof(profile -> 'latest') <> 'null'
  ) then
    raise exception 'Worker diagnostics crossed owner scope';
  end if;
end;
$test$;

rollback;
