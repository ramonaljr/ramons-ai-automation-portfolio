-- Regression tests for reliability/retry, error_code/model_served, expanded mc_worker_reviewer,
-- department-scoped library + engagementHistory continuity, and typed mc_actions.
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


do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_engagement uuid := gen_random_uuid();
  v_worker_key text := repeat('c', 64);
  v_action_key text := repeat('e', 64);
  v_profiles jsonb := '{"nash":"ready","miku":"ready","sales-revenue-ops":"ready","delivery-client-ops":"ready","finance-back-office":"ready","marketing":"ready","qa":"ready","operations":"ready"}';
  v_mission_1 uuid;
  v_mission_2 uuid;
  v_mission_custom uuid;
  v_assignment uuid;
  v_assignment_2 uuid;
  v_lease jsonb;
  v_attempt uuid;
  v_runtime jsonb;
  v_continuity jsonb;
  v_library jsonb;
  v_item_id uuid;
  v_action_res jsonb;
  v_action_id uuid;
  v_claim uuid;
begin
  insert into auth.users(id) values (v_owner);
  insert into public.engagements(id, owner, client, project)
  values (v_engagement, v_owner, 'Acme Corp', 'Autonomy Rollout');
  insert into public.mc_worker_keys(owner, key_digest)
  values (v_owner, sha256(convert_to(v_worker_key, 'UTF8')));
  insert into public.mc_kickoff_control_key(key_digest)
  values (sha256(convert_to(v_action_key, 'UTF8')))
  on conflict (singleton) do update set key_digest = excluded.key_digest;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- 1. Library departments validation + snapshot + continuity + engagementHistory
  v_library := public.mc_library_apply(jsonb_build_object(
    'action', 'create',
    'kind', 'sop',
    'title', 'Marketing Campaign Guide',
    'content', 'Always include target audience and messaging pillars in campaign briefs.',
    'engagementId', v_engagement,
    'departments', jsonb_build_array('marketing', 'qa')
  ));
  if not exists (
    select 1 from jsonb_array_elements(v_library -> 'items') item
    where item -> 'departments' @> '["marketing","qa"]'::jsonb
  ) then
    raise exception 'Library snapshot missing departments';
  end if;

  select id into v_item_id from public.mc_library_items where owner = v_owner limit 1;
  perform public.mc_library_apply(jsonb_build_object(
    'action', 'create',
    'kind', 'artifact',
    'title', 'Ops Audit Checklist',
    'content', 'Check SLA compliance and incident logs.',
    'departments', jsonb_build_array('operations')
  ));

  -- Reject invalid department id
  begin
    perform public.mc_library_apply(jsonb_build_object(
      'action', 'create',
      'kind', 'sop',
      'title', 'Bad Dept',
      'content', 'Should fail',
      'departments', jsonb_build_array('invalid-dept')
    ));
    raise exception 'Expected invalid department to fail';
  exception when sqlstate '22023' then null;
  end;

  -- Create a completed prior mission on the same engagement to test engagementHistory
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create',
    'requestId', gen_random_uuid(),
    'template', 'content_campaign',
    'engagementId', v_engagement,
    'title', 'Q4 Campaign'
  ));
  select id into strict v_mission_1 from public.mc_missions where owner = v_owner and title = 'Q4 Campaign';

  -- Lease, record run with p_model, finish with rate_limited error_code, then retry
  if (public.mc_worker_dispatch_settings(v_worker_key) ->> 'maxConcurrent')::integer <> 2 then
    raise exception 'Expected mc_worker_dispatch_settings maxConcurrent = 2';
  end if;

  v_lease := public.mc_worker_lease(v_worker_key, v_profiles, false);
  if (v_lease ->> 'maxConcurrent')::integer <> 2 then
    raise exception 'Expected mc_worker_lease maxConcurrent = 2';
  end if;
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'profile' <> 'marketing' then
    raise exception 'Expected marketing profile for content_campaign brief, got %', v_lease ->> 'profile';
  end if;
  -- Continuity should include Marketing Campaign Guide (for marketing) and exclude Ops Audit Checklist (operations only)
  if jsonb_array_length(v_lease #> '{operatingContext,library}') <> 1 then
    raise exception 'Expected 1 department-filtered library item for marketing, got %', v_lease #> '{operatingContext,library}';
  end if;

  if not public.mc_worker_record_run(v_worker_key, v_attempt, 'run_rate_limit_1', '{"total_tokens":100,"cost_usd":0.01}'::jsonb, 'google/gemini-2.5-pro') then
    raise exception 'Expected mc_worker_record_run with p_model to succeed';
  end if;

  if not public.mc_worker_finish(v_worker_key, v_attempt, null, 'rate_limited', null, 'rate_limited') then
    raise exception 'Expected mc_worker_finish with rate_limited to succeed';
  end if;

  v_runtime := public.mc_hermes_runtime_snapshot();
  if not exists (
    select 1 from jsonb_array_elements(v_runtime -> 'profiles') p
    where p ->> 'profile' = 'marketing'
      and p #>> '{latest,errorCode}' = 'rate_limited'
      and p #>> '{latest,modelServed}' = 'google/gemini-2.5-pro'
  ) then
    raise exception 'Runtime snapshot missing errorCode or modelServed: %', v_runtime;
  end if;

  select id into v_assignment from public.mc_assignments where mission_id = v_mission_1 and step_key = 'brief';
  if not exists (
    select 1 from public.mc_mission_events
    where assignment_id = v_assignment and action = 'hermes_blocked' and note = 'Hermes provider rate limit reached.'
  ) then
    raise exception 'Expected safe rate_limited note';
  end if;

  -- Owner retries blocked worker assignment
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'retry',
    'missionId', v_mission_1,
    'assignmentId', v_assignment,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment),
    'note', 'Retry after backoff'
  ));
  if (select status from public.mc_assignments where id = v_assignment) <> 'ready' then
    raise exception 'Expected retry to transition blocked worker assignment to ready';
  end if;

  -- Re-lease, submit, and test mc_worker_reviewer on content_campaign
  v_lease := public.mc_worker_lease(v_worker_key, v_profiles, false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  perform public.mc_worker_record_run(v_worker_key, v_attempt, 'run_campaign_2', '{"total_tokens":150,"cost_usd":0.02}'::jsonb);
  perform public.mc_worker_finish(v_worker_key, v_attempt, 'Campaign brief covering target audience and Q4 launch channels.', null);

  if public.mc_worker_reviewer(v_assignment) is distinct from 'qa' then
    raise exception 'Expected qa to review content_campaign brief';
  end if;

  -- Accept brief so it appears in engagementHistory for another mission
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'accept',
    'missionId', v_mission_1,
    'assignmentId', v_assignment,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment)
  ));

  -- 2. Second mission on same engagement sees engagementHistory
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create',
    'requestId', gen_random_uuid(),
    'template', 'ops_audit',
    'engagementId', v_engagement,
    'title', 'Q4 Ops Audit'
  ));
  select id into strict v_mission_2 from public.mc_missions where owner = v_owner and title = 'Q4 Ops Audit';

  v_continuity := public.mc_worker_continuity(v_mission_2, 'operations');
  if jsonb_array_length(v_continuity -> 'engagementHistory') <> 1
    or v_continuity #>> '{engagementHistory,0,missionTitle}' <> 'Q4 Campaign'
    or v_continuity #>> '{engagementHistory,0,stepKey}' <> 'brief' then
    raise exception 'Expected engagementHistory from Q4 Campaign, got %', v_continuity;
  end if;

  -- 3. Custom mission reviewer coverage (planned_* -> qa/nash, final_report -> miku)
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create',
    'requestId', gen_random_uuid(),
    'template', 'custom_mission',
    'title', 'Custom Check'
  ));
  select id into strict v_mission_custom from public.mc_missions where owner = v_owner and title = 'Custom Check';

  perform pg_temp.nash_brief(v_mission_custom);

  select id into v_assignment_2 from public.mc_assignments where mission_id = v_mission_custom and step_key = 'route_plan';
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'submit',
    'missionId', v_mission_custom,
    'assignmentId', v_assignment_2,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment_2),
    'artifact', jsonb_build_object('kind','note','reference','plan','summary','{"steps":[{"profile":"marketing","title":"Draft copy","instructions":"Write draft","dependsOn":[]}]}')
  ));
  if public.mc_worker_reviewer(v_assignment_2) is not null then
    raise exception 'route_plan must never be auto-reviewed';
  end if;
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'accept',
    'missionId', v_mission_custom,
    'assignmentId', v_assignment_2,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment_2)
  ));

  select id into v_assignment_2 from public.mc_assignments where mission_id = v_mission_custom and step_key = 'planned_1';
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'submit',
    'missionId', v_mission_custom,
    'assignmentId', v_assignment_2,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment_2),
    'artifact', jsonb_build_object('kind','note','reference','draft','summary','Draft copy ready for QA review.')
  ));
  if public.mc_worker_reviewer(v_assignment_2) is distinct from 'qa' then
    raise exception 'Expected qa reviewer for planned_1, got %', public.mc_worker_reviewer(v_assignment_2);
  end if;

  -- 4. Typed mc_actions (email_draft)
  v_action_res := public.mc_action_decide(
    v_action_key,
    v_mission_1,
    'propose',
    null,
    'Send Q4 launch update',
    null,
    null,
    null,
    null,
    'email_draft',
    '{"subject":"Q4 Launch","body":"Draft ready"}'::jsonb,
    'client@acme.example'
  );
  v_action_id := (v_action_res ->> 'id')::uuid;
  if v_action_res ->> 'status' <> 'pending' or v_action_res ->> 'actionType' <> 'email_draft' then
    raise exception 'Expected pending email_draft action, got %', v_action_res;
  end if;

  v_action_res := public.mc_action_decide(v_action_key, v_mission_1, 'approve', v_action_id);
  v_claim := (v_action_res ->> 'claimToken')::uuid;
  if v_action_res ->> 'status' <> 'dispatching' or v_claim is null then
    raise exception 'Expected dispatching email_draft with claimToken, got %', v_action_res;
  end if;

  update public.mc_actions set consumed_at = clock_timestamp() where id = v_action_id;

  v_action_res := public.mc_action_decide(
    v_action_key,
    v_mission_1,
    'verify',
    v_action_id,
    null, null, null, null, null,
    'email_draft', null, null,
    'gmail_draft_9988',
    '{"provider":"gmail","draftId":"gmail_draft_9988"}'::jsonb
  );
  if v_action_res ->> 'status' <> 'verified' or v_action_res ->> 'executionId' <> 'gmail_draft_9988' then
    raise exception 'Expected verified email_draft with executionId, got %', v_action_res;
  end if;
end;
$test$;

rollback;
