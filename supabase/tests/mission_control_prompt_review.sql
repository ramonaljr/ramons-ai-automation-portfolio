-- Run after the Mission Control migrations including 20261211000800. Test data is rolled back.
-- Agent names, and the hand-off where Nash (Chief of Staff) refines the request before Miku
-- (Orchestrator) plans the mission.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('e', 64);
  v_all jsonb := '{"nash":"ready","miku":"ready","sales-revenue-ops":"ready","delivery-client-ops":"ready",
    "finance-back-office":"ready","marketing":"ready","qa":"ready","engineering-data":"ready",
    "client-success":"ready","operations":"ready"}';
  v_m uuid; v_old uuid; v_review uuid; v_plan uuid; v_lease jsonb; v_version integer; v_names text;
  v_brief constant text := 'Goal: a launch plan for the spring offer. Deliverables: positioning and a QA check.';
  v_plan_ok constant text := '{"steps":[{"profile":"marketing","title":"Research","instructions":"Draft positioning","dependsOn":[]},{"profile":"qa","title":"Review","instructions":"Review the draft","dependsOn":[1]}]}';
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform public.mc_agent_seed(v_owner);

  -- Names and positions for a new owner: people's names, slugs and profiles unchanged.
  select string_agg(slug || '=' || display_name || '/' || department, ', ' order by sort_order) into v_names
  from public.mc_agents where owner = v_owner;
  if v_names <> 'nash=Nash/Chief of Staff, miku=Miku/Orchestrator, sales-revenue-ops=Nami/Sales & Revenue Ops, '
      || 'delivery-client-ops=Eren/Delivery & Client Operations, finance-back-office=Mikasa/Finance & Back Office, '
      || 'marketing=Gojo/Marketing, client-success=Luffy/Client Success, engineering-data=Hange/Engineering & Data, '
      || 'qa=Levi/Quality Assurance, operations=Erwin/Operations, t-1=Kurono/Task agents, t-2=Kato/Task agents, '
      || 't-3=Reika/Task agents, t-4=Nishi/Task agents' then
    raise exception 'Unexpected roster: %', v_names;
  end if;
  if exists (select 1 from public.mc_agents where owner = v_owner and hermes_profile <> 'mc-' || slug) then
    raise exception 'Hermes profiles changed';
  end if;

  -- A custom mission starts with Nash's review; Miku's plan waits for it.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'custom_mission',
    'requestId', gen_random_uuid(), 'title', 'Spring launch', 'objective', 'launch plan for spring offer pls'));
  select id into strict v_m from public.mc_missions where owner = v_owner and title = 'Spring launch';
  select id into strict v_review from public.mc_assignments where mission_id = v_m and step_key = 'prompt_review';
  select id into strict v_plan from public.mc_assignments where mission_id = v_m and step_key = 'route_plan';

  -- The worker leases Nash first (Miku has nothing ready yet).
  perform set_config('request.jwt.claim.sub', '', true);
  v_lease := public.mc_worker_lease(v_key, v_all, false);
  if v_lease ->> 'profile' <> 'nash' or v_lease ->> 'stepKey' <> 'prompt_review' then
    raise exception 'Nash was not leased the prompt review: %', v_lease;
  end if;
  if public.mc_worker_lease(v_key, v_all, false) is not null then
    raise exception 'Miku was leased before Nash finished';
  end if;
  perform public.mc_worker_record_run(v_key, (v_lease ->> 'attemptId')::uuid, 'run_nash_brief');
  if not public.mc_worker_finish(v_key, (v_lease ->> 'attemptId')::uuid, v_brief, null) then
    raise exception 'Nash finish refused';
  end if;

  -- Nash's brief is accepted without an owner stop and releases Miku's plan.
  if (select status from public.mc_assignments where id = v_review) <> 'accepted'
    or (select status from public.mc_assignments where id = v_plan) <> 'ready'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_review and action = 'prompt_reviewed')
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_plan and action = 'dependencies_accepted') then
    raise exception 'Nash''s brief did not hand off to Miku';
  end if;

  -- Miku is leased the plan with Nash's brief as accepted evidence.
  v_lease := public.mc_worker_lease(v_key, v_all, false);
  if v_lease ->> 'profile' <> 'miku' or v_lease ->> 'stepKey' <> 'route_plan'
    or v_lease #>> '{prerequisites,0,key}' <> 'prompt_review'
    or v_lease #>> '{prerequisites,0,artifact,summary}' <> v_brief then
    raise exception 'Miku did not get Nash''s brief: %', v_lease;
  end if;
  perform public.mc_worker_record_run(v_key, (v_lease ->> 'attemptId')::uuid, 'run_miku_plan');
  if not public.mc_worker_finish(v_key, (v_lease ->> 'attemptId')::uuid, v_plan_ok, null) then
    raise exception 'Miku finish refused';
  end if;

  -- Auto-accept is off: the plan waits for the owner, then materializes after both planning steps.
  if (select status from public.mc_assignments where id = v_plan) <> 'submitted' then
    raise exception 'Miku''s plan did not wait for the owner';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  select version into v_version from public.mc_assignments where id = v_plan;
  perform public.mc_mission_apply(jsonb_build_object('action', 'accept', 'missionId', v_m, 'assignmentId', v_plan,
    'expectedVersion', v_version));
  if (select string_agg(step_key || ':' || position || ':' || assignee, ',' order by position)
      from public.mc_assignments where mission_id = v_m)
      <> 'prompt_review:1:nash,route_plan:2:miku,planned_1:3:marketing,planned_2:4:qa,final_report:5:miku' then
    raise exception 'Unexpected plan layout';
  end if;

  -- A mission created before this change (route_plan alone, position 1) still materializes.
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'custom_mission',
    'requestId', gen_random_uuid(), 'title', 'Older mission', 'objective', 'Plan it'));
  select id into strict v_old from public.mc_missions where owner = v_owner and title = 'Older mission';
  delete from public.mc_assignments where mission_id = v_old and step_key = 'prompt_review';
  update public.mc_assignments set position = 1, status = 'submitted', assignee = 'nash',
    artifact = jsonb_build_object('kind', 'note', 'reference', 'plan', 'summary', v_plan_ok)
  where mission_id = v_old and step_key = 'route_plan' returning version into v_version;
  perform public.mc_mission_apply(jsonb_build_object('action', 'accept', 'missionId', v_old,
    'assignmentId', (select id from public.mc_assignments where mission_id = v_old and step_key = 'route_plan'),
    'expectedVersion', v_version));
  if (select string_agg(step_key || ':' || position, ',' order by position)
      from public.mc_assignments where mission_id = v_old)
      <> 'route_plan:1,planned_1:2,planned_2:3,final_report:4' then
    raise exception 'An older mission did not materialize as before';
  end if;
end;
$test$;

rollback;
