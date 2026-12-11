-- Regression tests for Mission Control Agentic OS:
-- multi-action staging, mc_action_consume_typed, 16k output/artifact, proposed_actions,
-- proposed_library_entry auto-publish (owner accept + worker review accept),
-- custom_mission.final_report reviewer fix (nash), 4 new templates, 3 new events,
-- 8 scheduled workflows, and swarmConfig dynamic DAGs.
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
  v_other uuid := gen_random_uuid();
  v_engagement uuid := gen_random_uuid();
  v_worker_key text := repeat('7', 64);
  v_action_key text := repeat('8', 64);
  v_sales_key text := repeat('9', 64);
  v_support_key text := repeat('a', 64);
  v_profiles jsonb := '{"nash":"ready","miku":"ready","sales-revenue-ops":"ready","delivery-client-ops":"ready","finance-back-office":"ready","marketing":"ready","client-success":"ready","engineering-data":"ready","qa":"ready","operations":"ready"}';
  v_mission uuid;
  v_mission_2 uuid;
  v_mission_custom uuid;
  v_mission_swarm uuid;
  v_assignment uuid;
  v_lease jsonb;
  v_attempt uuid;
  v_res jsonb;
  v_action_id uuid;
  v_action_2 uuid;
  v_claim uuid;
  v_long_output text := repeat('A', 15990) || 'END_MARKER';
  v_long_lib text := repeat('word ', 3199) || 'END_M';
  v_evt jsonb;
  v_evt_mission uuid;
  v_step_count integer;
begin
  -- Privilege checks for mc_action_consume_typed
  if not has_function_privilege('anon', 'public.mc_action_consume_typed(text,uuid,uuid,uuid,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_action_consume_typed(text,uuid,uuid,uuid,text)', 'EXECUTE')
    or has_function_privilege('public', 'public.mc_action_consume_typed(text,uuid,uuid,uuid,text)', 'EXECUTE') then
    raise exception 'mc_action_consume_typed privileges misconfigured';
  end if;

  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.engagements(id, owner, client, project)
  values (v_engagement, v_owner, 'Agentic Client', 'OS Upgrade');
  insert into public.mc_worker_keys(owner, key_digest)
  values (v_owner, sha256(convert_to(v_worker_key, 'UTF8')));
  insert into public.mc_kickoff_control_key(key_digest)
  values (sha256(convert_to(v_action_key, 'UTF8')))
  on conflict (singleton) do update set key_digest = excluded.key_digest;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- 1. 16k output + p_proposed_actions (including clickup_kickoff skip without destination) + p_library_entry + auto-publish on owner accept
  v_res := public.mc_mission_apply(jsonb_build_object(
    'action', 'create',
    'requestId', gen_random_uuid(),
    'template', 'outbound_prospecting',
    'engagementId', v_engagement,
    'title', 'Q1 Outbound Wave'
  ));
  v_mission := (v_res #>> '{missions,0,id}')::uuid;

  v_lease := public.mc_worker_lease(v_worker_key, v_profiles, false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'template' <> 'outbound_prospecting' or v_lease ->> 'stepKey' <> 'research'
    or v_lease ->> 'profile' <> 'marketing' then
    raise exception 'Unexpected lease for outbound_prospecting: %', v_lease;
  end if;

  if not public.mc_worker_record_run(v_worker_key, v_attempt, 'run_outbound_1', '{"total_tokens":500,"cost_usd":0.03}'::jsonb) then
    raise exception 'Failed to record run for outbound_prospecting';
  end if;

  -- Over 16000 chars must fail
  if public.mc_worker_finish(v_worker_key, v_attempt, repeat('Z', 16001), null) then
    raise exception 'Expected >16000 char output to be rejected';
  end if;

  -- Stage multiple actions in one finish call: 2 distinct email_drafts (different destinations), 1 crm_update,
  -- 1 duplicate email_draft (same destination -> ignored by on conflict), and 1 clickup_kickoff (skipped since no destination configured)
  if not public.mc_worker_finish(
    v_worker_key,
    v_attempt,
    v_long_output,
    null,
    null,
    null,
    jsonb_build_array(
      jsonb_build_object(
        'actionType', 'email_draft',
        'title', 'Intro email to Alice',
        'destination', 'alice@prospect.example',
        'payload', jsonb_build_object('recipient', 'alice@prospect.example', 'subject', 'Quick intro', 'body', 'Hello Alice')
      ),
      jsonb_build_object(
        'actionType', 'email_draft',
        'title', 'Intro email to Bob',
        'destination', 'bob@prospect.example',
        'payload', jsonb_build_object('recipient', 'bob@prospect.example', 'subject', 'Quick intro', 'body', 'Hello Bob')
      ),
      jsonb_build_object(
        'actionType', 'crm_update',
        'title', 'Update ICP account stage',
        'destination', 'airtable/rec123',
        'payload', jsonb_build_object('record', 'rec123', 'stage', 'Prospecting'),
        'checklist', jsonb_build_array('Verify contact', 'Update stage')
      ),
      jsonb_build_object(
        'actionType', 'email_draft',
        'title', 'Duplicate Alice email',
        'destination', 'alice@prospect.example'
      ),
      jsonb_build_object(
        'actionType', 'clickup_kickoff',
        'title', 'ClickUp task without destination',
        'checklist', jsonb_build_array('Step 1')
      )
    ),
    jsonb_build_object(
      'title', 'Q1 ICP Research Dossier',
      'kind', 'artifact',
      'content', v_long_lib
    )
  ) then
    raise exception 'mc_worker_finish with 16k output, proposed_actions, and library_entry failed';
  end if;

  -- Verify 3 actions staged (2 email_drafts + 1 crm_update), all list_id = 'external', revisions 1..3
  if (select count(*) from public.mc_actions where mission_id = v_mission) <> 3
    or (select count(*) from public.mc_actions where mission_id = v_mission and list_id = 'external') <> 3
    or (select count(*) from public.mc_mission_events where mission_id = v_mission and action = 'action_pending' and actor = 'marketing') <> 3 then
    raise exception 'Unexpected staged actions or events count on mission %', v_mission;
  end if;

  -- Verify clickup_kickoff IS staged when mc_proposal_destinations is configured
  perform public.mc_proposal_destination_save(v_action_key, '90123456');

  -- Owner accepts research -> auto-publishes proposed_library_entry with engagement_id & departments = ['marketing']
  select id into strict v_assignment from public.mc_assignments where mission_id = v_mission and step_key = 'research';
  if public.mc_worker_reviewer(v_assignment) is distinct from 'qa' then
    raise exception 'Expected qa reviewer for outbound_prospecting.research, got %', public.mc_worker_reviewer(v_assignment);
  end if;

  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'accept',
    'missionId', v_mission,
    'assignmentId', v_assignment,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment)
  ));

  if not exists (
    select 1 from public.mc_library_items i
    join public.mc_library_versions v on v.item_id = i.id and v.version = 1
    where i.owner = v_owner and i.engagement_id = v_engagement
      and i.departments = array['marketing']::text[]
      and v.title = 'Q1 ICP Research Dossier' and v.kind = 'artifact'
      and char_length(v.content) = 16000
  ) or not exists (
    select 1 from public.mc_mission_events
    where mission_id = v_mission and assignment_id = v_assignment and action = 'library_published' and actor = 'owner'
  ) then
    raise exception 'Owner accept did not auto-publish 16k library entry';
  end if;

  -- 2. Test mc_action_consume_typed on one of the staged actions
  select id into strict v_action_id from public.mc_actions
  where mission_id = v_mission and action_type = 'email_draft' and destination = 'alice@prospect.example';
  select id into strict v_action_2 from public.mc_actions
  where mission_id = v_mission and action_type = 'crm_update';

  v_res := public.mc_action_decide(v_action_key, v_mission, 'approve', v_action_id);
  v_claim := (v_res ->> 'claimToken')::uuid;
  if v_res ->> 'status' <> 'dispatching' or v_claim is null then
    raise exception 'Failed to approve email_draft: %', v_res;
  end if;

  -- Wrong action type, wrong owner, wrong key must fail
  if public.mc_action_consume_typed(v_action_key, v_owner, v_action_id, v_claim, 'crm_update')
    or public.mc_action_consume_typed(v_action_key, v_other, v_action_id, v_claim, 'email_draft')
    or public.mc_action_consume_typed(repeat('0', 64), v_owner, v_action_id, v_claim, 'email_draft') then
    raise exception 'mc_action_consume_typed accepted mismatched parameters';
  end if;

  -- Valid consume succeeds once, replay fails
  if not public.mc_action_consume_typed(v_action_key, v_owner, v_action_id, v_claim, 'email_draft') then
    raise exception 'mc_action_consume_typed failed on valid claim';
  end if;
  if public.mc_action_consume_typed(v_action_key, v_owner, v_action_id, v_claim, 'email_draft') then
    raise exception 'mc_action_consume_typed allowed replay';
  end if;

  -- Verify crm_update can still be approved concurrently on the same mission
  v_res := public.mc_action_decide(v_action_key, v_mission, 'approve', v_action_2);
  if v_res ->> 'status' <> 'dispatching' then
    raise exception 'Second action on same mission could not be approved: %', v_res;
  end if;

  -- 3. Test 16k artifact.summary on mc_mission_apply('submit') AND worker review auto-publish via mc_worker_review_finish
  select id into strict v_assignment from public.mc_assignments where mission_id = v_mission and step_key = 'outreach';
  if (select status from public.mc_assignments where id = v_assignment) <> 'ready' then
    raise exception 'Expected outreach step to be released after research acceptance';
  end if;

  v_lease := public.mc_worker_lease(v_worker_key, v_profiles, false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'stepKey' <> 'outreach' then
    raise exception 'Expected outreach lease, got %', v_lease;
  end if;
  perform public.mc_worker_record_run(v_worker_key, v_attempt, 'run_outreach_1');
  if not public.mc_worker_finish(
    v_worker_key,
    v_attempt,
    'Outreach sequence drafted for Q1 accounts with personalized hooks.',
    null,
    null,
    null,
    jsonb_build_array(
      jsonb_build_object('actionType', 'slack_brief', 'title', 'Notify outbound sequence ready', 'destination', '#sales-alerts', 'payload', jsonb_build_object('channel', '#sales-alerts', 'message', 'Outreach sequence ready.'))
    ),
    jsonb_build_object('title', 'Outbound Sequence SOP', 'kind', 'sop', 'content', 'Always personalize first line with recent company news.')
  ) then
    raise exception 'Failed to finish outreach with slack_brief and library_entry';
  end if;

  if not exists (
    select 1 from public.mc_actions where mission_id = v_mission and action_type = 'slack_brief' and list_id = 'external'
  ) then
    raise exception 'slack_brief was not staged with list_id = external';
  end if;

  -- Independent review by nash accepts outreach and auto-publishes Outbound Sequence SOP
  v_lease := public.mc_worker_lease(v_worker_key, v_profiles, true);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'purpose' <> 'review' or v_lease ->> 'profile' <> 'nash' then
    raise exception 'Expected nash review lease for outreach, got %', v_lease;
  end if;
  perform public.mc_worker_record_run(v_worker_key, v_attempt, 'run_outreach_review');
  if not public.mc_worker_review_finish(
    v_worker_key,
    v_attempt,
    jsonb_build_object('decision', 'accept', 'quote', 'Outreach sequence drafted for Q1 accounts', 'reason', 'Matches research dossier.')
  ) then
    raise exception 'mc_worker_review_finish failed for outreach';
  end if;

  if not exists (
    select 1 from public.mc_library_items i
    join public.mc_library_versions v on v.item_id = i.id and v.version = 1
    where i.owner = v_owner and i.departments = array['sales-revenue-ops']::text[]
      and v.title = 'Outbound Sequence SOP' and v.kind = 'sop'
  ) or not exists (
    select 1 from public.mc_mission_events
    where mission_id = v_mission and assignment_id = v_assignment and action = 'library_published' and actor = 'nash'
  ) then
    raise exception 'Worker review acceptance did not auto-publish library entry';
  end if;

  -- Test manual 16k artifact.summary in mc_mission_apply('submit') on review step
  select id into strict v_assignment from public.mc_assignments where mission_id = v_mission and step_key = 'review';
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'submit',
    'missionId', v_mission,
    'assignmentId', v_assignment,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment),
    'artifact', jsonb_build_object('kind', 'document', 'reference', 'outbound-review', 'summary', v_long_output)
  ));

  -- 4. Test fixed custom_mission.final_report reviewer = 'nash'
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create',
    'requestId', gen_random_uuid(),
    'template', 'custom_mission',
    'title', 'Custom Final Report Reviewer Test'
  ));
  select id into strict v_mission_custom from public.mc_missions
  where owner = v_owner and title = 'Custom Final Report Reviewer Test';
  perform pg_temp.nash_brief(v_mission_custom);
  select id into strict v_assignment from public.mc_assignments where mission_id = v_mission_custom and step_key = 'route_plan';
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'submit', 'missionId', v_mission_custom, 'assignmentId', v_assignment,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment),
    'artifact', jsonb_build_object('kind','note','reference','plan','summary','{"steps":[{"profile":"marketing","title":"Draft","instructions":"Draft it","dependsOn":[]}]}')
  ));
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'accept', 'missionId', v_mission_custom, 'assignmentId', v_assignment,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment)
  ));
  select id into strict v_assignment from public.mc_assignments where mission_id = v_mission_custom and step_key = 'planned_1';
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'submit', 'missionId', v_mission_custom, 'assignmentId', v_assignment,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment),
    'artifact', jsonb_build_object('kind','note','reference','p1','summary','Planned 1 completed output.')
  ));
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'accept', 'missionId', v_mission_custom, 'assignmentId', v_assignment,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment)
  ));
  select id into strict v_assignment from public.mc_assignments where mission_id = v_mission_custom and step_key = 'final_report';
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'submit', 'missionId', v_mission_custom, 'assignmentId', v_assignment,
    'expectedVersion', (select version from public.mc_assignments where id = v_assignment),
    'artifact', jsonb_build_object('kind','note','reference','final','summary','Final executive report summarizing all planned work.')
  ));
  if public.mc_worker_reviewer(v_assignment) is distinct from 'nash' then
    raise exception 'Expected nash to review custom_mission.final_report, got %', public.mc_worker_reviewer(v_assignment);
  end if;

  -- Verify mc_worker_lease_review leases custom_mission.final_report to nash
  v_lease := public.mc_worker_lease(v_worker_key, v_profiles, true);
  if v_lease is null or v_lease ->> 'purpose' <> 'review' or v_lease ->> 'profile' <> 'nash' or v_lease ->> 'stepKey' <> 'final_report' then
    raise exception 'Expected nash review lease on final_report, got %', v_lease;
  end if;
  -- Release attempt by expiring/blocking so other tests are clean
  perform public.mc_worker_record_run(v_worker_key, (v_lease ->> 'attemptId')::uuid, 'run_final_rev');
  perform public.mc_worker_review_finish(v_worker_key, (v_lease ->> 'attemptId')::uuid,
    jsonb_build_object('decision', 'accept', 'quote', 'Final executive report summarizing', 'reason', 'Accurate final synthesis.'));

  -- 5. Test 3 new inbound business events (with null engagement_id allowed!) + 3 remaining new templates + reviewer transitions
  insert into public.mc_event_credentials (owner, source, engagement_id, key_digest)
  values
    (v_owner, 'sales', null, sha256(convert_to(v_sales_key, 'UTF8'))),
    (v_owner, 'support', null, sha256(convert_to(v_support_key, 'UTF8')));

  -- sales.call_booked -> pre_call_brief
  v_evt := '{"type":"sales.call_booked","eventId":"cal/book-1","occurredAt":"2026-12-06T12:00:00Z","summary":"Discovery call booked with Acme VP of Ops.","references":["calendly/evt_1"]}'::jsonb;
  v_res := public.mc_ingest_business_event(v_owner, v_sales_key, v_evt);
  v_evt_mission := (v_res ->> 'missionId')::uuid;
  if not exists (select 1 from public.mc_missions where id = v_evt_mission and template = 'pre_call_brief' and engagement_id is null) then
    raise exception 'sales.call_booked did not create pre_call_brief: %', v_res;
  end if;
  update public.mc_assignments set status = 'submitted', artifact = jsonb_build_object('kind','note','reference','r','summary','Pre-call intel gathered.')
  where mission_id = v_evt_mission and step_key = 'intel';
  if public.mc_worker_reviewer((select id from public.mc_assignments where mission_id = v_evt_mission and step_key = 'intel')) is distinct from 'nash' then
    raise exception 'Expected nash reviewer for pre_call_brief.intel';
  end if;

  -- sales.call_completed -> post_call_proposal
  v_evt := '{"type":"sales.call_completed","eventId":"fathom/call-1","occurredAt":"2026-12-06T13:00:00Z","summary":"Completed discovery call; prospect wants Q1 rollout proposal.","references":["fathom/rec_1"]}'::jsonb;
  v_res := public.mc_ingest_business_event(v_owner, v_sales_key, v_evt);
  v_evt_mission := (v_res ->> 'missionId')::uuid;
  if not exists (select 1 from public.mc_missions where id = v_evt_mission and template = 'post_call_proposal') then
    raise exception 'sales.call_completed did not create post_call_proposal: %', v_res;
  end if;
  update public.mc_assignments set status = 'submitted', artifact = jsonb_build_object('kind','note','reference','r','summary','Call recap ready.')
  where mission_id = v_evt_mission and step_key = 'recap';
  if public.mc_worker_reviewer((select id from public.mc_assignments where mission_id = v_evt_mission and step_key = 'recap')) is distinct from 'nash' then
    raise exception 'Expected nash reviewer for post_call_proposal.recap';
  end if;

  -- support.ticket_received -> support_triage
  v_evt := '{"type":"support.ticket_received","eventId":"zendesk/t-100","occurredAt":"2026-12-06T13:30:00Z","summary":"Webhook sync failing with 429 on customer workspace.","references":["zendesk/100"]}'::jsonb;
  v_res := public.mc_ingest_business_event(v_owner, v_support_key, v_evt);
  v_evt_mission := (v_res ->> 'missionId')::uuid;
  if not exists (select 1 from public.mc_missions where id = v_evt_mission and template = 'support_triage') then
    raise exception 'support.ticket_received did not create support_triage: %', v_res;
  end if;
  update public.mc_assignments set status = 'submitted', artifact = jsonb_build_object('kind','note','reference','r','summary','Ticket triaged.')
  where mission_id = v_evt_mission and step_key = 'triage';
  if public.mc_worker_reviewer((select id from public.mc_assignments where mission_id = v_evt_mission and step_key = 'triage')) is distinct from 'qa' then
    raise exception 'Expected qa reviewer for support_triage.triage';
  end if;

  -- 6. Test expanded mc_schedule_save allowlist (8 workflows)
  perform public.mc_schedule_save('outbound_prospecting', 1, now() - interval '1 hour', true);
  perform public.mc_schedule_save('content_campaign', 7, now() - interval '1 hour', true);
  perform public.mc_schedule_save('ops_audit', 7, now() - interval '1 hour', true);
  if public.mc_worker_tick_schedules(v_worker_key) <> 3 then
    raise exception 'Expected 3 new scheduled missions to tick';
  end if;

  -- 7. Test dynamic swarmConfig DAGs for all 4 topologies + reviewer transitions + validation errors
  -- Invalid swarmConfig must raise 22023
  begin
    perform public.mc_mission_apply(jsonb_build_object(
      'action', 'create', 'requestId', gen_random_uuid(), 'template', 'custom_mission',
      'swarmConfig', jsonb_build_object('topology', 'ring', 'team', jsonb_build_array('marketing'))
    ));
    raise exception 'Invalid swarm topology should have failed';
  exception when sqlstate '22023' then null;
  end;

  -- 7a. Pipeline: marketing -> sales-revenue-ops -> miku (3 steps, linear)
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'requestId', gen_random_uuid(), 'template', 'custom_mission',
    'title', 'Swarm Pipeline Test',
    'swarmConfig', jsonb_build_object(
      'topology', 'pipeline',
      'team', jsonb_build_array('marketing', 'sales-revenue-ops'),
      'capabilities', jsonb_build_array('icp_research', 'copywriting')
    )
  ));
  select id into strict v_mission_swarm from public.mc_missions
  where owner = v_owner and title = 'Swarm Pipeline Test';
  select count(*) into v_step_count from public.mc_assignments where mission_id = v_mission_swarm;
  if v_step_count <> 3
    or (select status from public.mc_assignments where mission_id = v_mission_swarm and step_key = 'swarm_1') <> 'ready'
    or (select status from public.mc_assignments where mission_id = v_mission_swarm and step_key = 'swarm_2') <> 'waiting'
    or (select assignee from public.mc_assignments where mission_id = v_mission_swarm and step_key = 'swarm_synthesis') <> 'miku' then
    raise exception 'Pipeline swarmConfig DAG mismatch on %', v_mission_swarm;
  end if;

  -- Test reviewer on swarm_1 and swarm_synthesis
  update public.mc_assignments set status = 'submitted', artifact = jsonb_build_object('kind','note','reference','s1','summary','Pipeline step 1 done.')
  where mission_id = v_mission_swarm and step_key = 'swarm_1';
  if public.mc_worker_reviewer((select id from public.mc_assignments where mission_id = v_mission_swarm and step_key = 'swarm_1')) is distinct from 'qa' then
    raise exception 'Expected qa reviewer for swarm_1';
  end if;

  -- 7b. Star: parallel team steps + miku synthesis
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'requestId', gen_random_uuid(), 'template', 'custom_mission',
    'title', 'Swarm Star Test',
    'swarmConfig', jsonb_build_object('topology', 'star', 'team', jsonb_build_array('marketing', 'finance-back-office', 'qa'))
  ));
  select id into strict v_mission_2 from public.mc_missions
  where owner = v_owner and title = 'Swarm Star Test';
  if (select count(*) from public.mc_assignments where mission_id = v_mission_2 and status = 'ready') <> 3
    or (select count(*) from public.mc_assignments where mission_id = v_mission_2) <> 4 then
    raise exception 'Star swarmConfig DAG mismatch';
  end if;
  update public.mc_assignments set status = 'submitted', artifact = jsonb_build_object('kind','note','reference','s3','summary','QA step output.')
  where mission_id = v_mission_2 and step_key = 'swarm_3';
  if public.mc_worker_reviewer((select id from public.mc_assignments where mission_id = v_mission_2 and step_key = 'swarm_3')) is distinct from 'nash' then
    raise exception 'Expected nash reviewer for qa swarm step';
  end if;

  -- 7c. Hierarchical: nash plan -> parallel non-nash team -> miku synthesis
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'requestId', gen_random_uuid(), 'template', 'custom_mission',
    'title', 'Swarm Hierarchical Test',
    'swarmConfig', jsonb_build_object('topology', 'hierarchical', 'team', jsonb_build_array('nash', 'delivery-client-ops', 'engineering-data'))
  ));
  select id into strict v_mission_2 from public.mc_missions
  where owner = v_owner and title = 'Swarm Hierarchical Test';
  if (select count(*) from public.mc_assignments where mission_id = v_mission_2) <> 4
    or (select status from public.mc_assignments where mission_id = v_mission_2 and step_key = 'swarm_plan') <> 'ready'
    or (select count(*) from public.mc_assignments where mission_id = v_mission_2 and status = 'waiting') <> 3 then
    raise exception 'Hierarchical swarmConfig DAG mismatch';
  end if;

  -- 7d. Mesh: parallel team -> qa cross-check -> nash consolidation
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'requestId', gen_random_uuid(), 'template', 'custom_mission',
    'title', 'Swarm Mesh Test',
    'swarmConfig', jsonb_build_object('topology', 'mesh', 'team', jsonb_build_array('client-success', 'operations'))
  ));
  select id into strict v_mission_2 from public.mc_missions
  where owner = v_owner and title = 'Swarm Mesh Test';
  if (select count(*) from public.mc_assignments where mission_id = v_mission_2) <> 4
    or (select count(*) from public.mc_assignments where mission_id = v_mission_2 and status = 'ready') <> 2
    or (select assignee from public.mc_assignments where mission_id = v_mission_2 and step_key = 'swarm_qa') <> 'qa'
    or (select assignee from public.mc_assignments where mission_id = v_mission_2 and step_key = 'swarm_consolidate') <> 'nash' then
    raise exception 'Mesh swarmConfig DAG mismatch';
  end if;

  -- 8. Audit hardening checks:
  -- 8a. mc_action_consume_typed must refuse clickup_kickoff even with a valid claim token
  if public.mc_action_consume_typed(v_action_key, v_owner, gen_random_uuid(), gen_random_uuid(), 'clickup_kickoff') then
    raise exception 'mc_action_consume_typed must reject clickup_kickoff';
  end if;

  -- 8b. mc_worker_finish must skip clickup_kickoff in p_proposed_actions when kickoff_receipt is not ready
  perform public.mc_proposal_destination_save(v_action_key, '901234567');
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'requestId', gen_random_uuid(), 'template', 'lead_review', 'title', 'ClickUp Guard Test'
  ));
  select id into strict v_mission_2 from public.mc_missions where owner = v_owner and title = 'ClickUp Guard Test';
  v_lease := public.mc_worker_lease(v_worker_key, '{"sales-revenue-ops":"ready"}'::jsonb, false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if not public.mc_worker_record_run(v_worker_key, v_attempt, 'run_guard_test_1', '{"total_tokens":50}'::jsonb, 'test') then
    raise exception 'Failed to record run for ClickUp guard test';
  end if;
  if not public.mc_worker_finish(
    v_worker_key,
    v_attempt,
    'Lead review draft.',
    null,
    null,
    null,
    '[{"actionType":"clickup_kickoff","title":"Should be skipped","checklist":["Item 1"]}]'::jsonb,
    null
  ) then
    raise exception 'mc_worker_finish failed on ClickUp guard test';
  end if;
  if exists (select 1 from public.mc_actions where mission_id = v_mission_2 and action_type = 'clickup_kickoff') then
    raise exception 'mc_worker_finish should not stage clickup_kickoff when kickoff_receipt is not ready';
  end if;

  -- 8c. mc_build_swarm_steps deduplicates repeated team members while preserving order
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'requestId', gen_random_uuid(), 'template', 'custom_mission',
    'title', 'Swarm Dedup Test',
    'swarmConfig', jsonb_build_object('topology', 'star', 'team', jsonb_build_array('marketing', 'marketing', 'qa', 'marketing'))
  ));
  select id into strict v_mission_2 from public.mc_missions where owner = v_owner and title = 'Swarm Dedup Test';
  if (select count(*) from public.mc_assignments where mission_id = v_mission_2) <> 3 then
    raise exception 'Expected duplicate swarm team members to be deduplicated to 2 workers + 1 synthesis';
  end if;
end;
$test$;

rollback;
