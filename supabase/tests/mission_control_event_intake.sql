-- Run on a disposable database after applying the event-intake migration.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other_owner uuid := gen_random_uuid();
  v_engagement uuid := gen_random_uuid();
  v_second_engagement uuid := gen_random_uuid();
  v_crm_key text := repeat('a', 64);
  v_second_crm_key text := repeat('b', 64);
  v_unlinked_crm_key text := repeat('c', 64);
  v_clickup_key text := repeat('d', 64);
  v_service_key text := repeat('e', 64);
  v_incident_key text := repeat('f', 64);
  v_request jsonb := '{"type":"crm.deal_won","eventId":"crm/acme:deal-won-001","occurredAt":"2026-12-05T05:00:00+08:00","summary":"Customer signed the Alpha agreement.","references":["crm/deal-001","contract/signed-001"]}';
  v_other_request jsonb;
  v_reassign jsonb;
  v_outcome jsonb;
  v_first_mission uuid;
  v_second_mission uuid;
  v_internal_mission uuid;
  v_assignment public.mc_assignments;
begin
  if has_table_privilege('anon', 'public.mc_event_credentials', 'SELECT')
    or has_table_privilege('authenticated', 'public.mc_business_events', 'INSERT')
    or not has_function_privilege('anon', 'public.mc_ingest_business_event(uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_assignment_reassign(jsonb)', 'EXECUTE')
  then
    raise exception 'Unexpected intake or reassignment privileges';
  end if;

  insert into auth.users (id) values (v_owner), (v_other_owner);
  insert into public.engagements (id, owner, client, project)
  values (v_engagement, v_owner, 'Alpha client', 'Alpha project'),
    (v_second_engagement, v_owner, 'Beta client', 'Beta project');

  insert into public.mc_event_credentials (owner, source, engagement_id, key_digest)
  select v_owner, creds.source, creds.engagement, sha256(convert_to(creds.key, 'UTF8'))
  from (values ('crm', v_engagement, v_crm_key), ('crm', v_second_engagement, v_second_crm_key),
    ('crm', null::uuid, v_unlinked_crm_key), ('clickup', v_engagement, v_clickup_key),
    ('service', v_engagement, v_service_key), ('incident', null::uuid, v_incident_key)) creds(source, engagement, key);

  begin
    perform public.mc_ingest_business_event(v_other_owner, v_crm_key, v_request);
    raise exception 'Intake key authorized a different owner';
  exception when sqlstate '28000' then null;
  end;
  begin
    perform public.mc_ingest_business_event(v_owner, v_clickup_key, v_request);
    raise exception 'ClickUp credential authorized a CRM event';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mc_ingest_business_event(v_owner, v_unlinked_crm_key, v_request);
    raise exception 'Unlinked credential opened an engagement-specific kickoff';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mc_ingest_business_event(v_owner, v_crm_key,
      v_request || jsonb_build_object('engagementId', v_second_engagement));
    raise exception 'Integration payload overrode its engagement scope';
  exception when invalid_parameter_value then null;
  end;

  v_outcome := public.mc_ingest_business_event(v_owner, v_crm_key, v_request);
  v_first_mission := (v_outcome ->> 'missionId')::uuid;
  if v_first_mission is null or (v_outcome ->> 'duplicate')::boolean
    or not exists (select 1 from public.mc_missions where id = v_first_mission and owner = v_owner
      and engagement_id = v_engagement and template = 'client_kickoff'
      and source_context like '%contract/signed-001%')
    or (select count(*) from public.mc_assignments where mission_id = v_first_mission) <> 5
    or not exists (select 1 from public.mc_mission_events where mission_id = v_first_mission
      and action = 'event_received' and actor = 'crm')
    or exists (select 1 from public.mc_actions where mission_id = v_first_mission)
  then
    raise exception 'Event routing did not atomically persist a kickoff and its source';
  end if;

  v_outcome := public.mc_ingest_business_event(v_owner, v_crm_key, v_request);
  if (v_outcome ->> 'missionId')::uuid is distinct from v_first_mission or not (v_outcome ->> 'duplicate')::boolean
    or (select count(*) from public.mc_missions where owner = v_owner) <> 1 then
    raise exception 'Event replay created extra work';
  end if;
  begin
    perform public.mc_ingest_business_event(v_owner, v_crm_key, v_request || '{"summary":"Changed facts"}');
    raise exception 'Event replay mutated previously reported facts';
  exception when sqlstate 'MC409' then null;
  end;

  v_outcome := public.mc_ingest_business_event(v_owner, v_second_crm_key, v_request);
  v_second_mission := (v_outcome ->> 'missionId')::uuid;
  if v_second_mission is null or v_second_mission = v_first_mission
    or (select engagement_id from public.mc_missions where id = v_second_mission) <> v_second_engagement
  then
    raise exception 'Distinct engagement scopes shared an event identity';
  end if;

  v_other_request := v_request || '{"type":"clickup.milestone_completed","eventId":"clickup/milestone-001"}';
  v_outcome := public.mc_ingest_business_event(v_owner, v_clickup_key, v_other_request);
  if (select template from public.mc_missions where id = (v_outcome ->> 'missionId')::uuid) <> 'milestone_billing' then
    raise exception 'ClickUp milestone did not route to billing review';
  end if;
  v_other_request := v_request || '{"type":"service.issue_opened","eventId":"service/issue-001"}';
  v_outcome := public.mc_ingest_business_event(v_owner, v_service_key, v_other_request);
  if (select template from public.mc_missions where id = (v_outcome ->> 'missionId')::uuid) <> 'client_issue' then
    raise exception 'Service issue did not route to response review';
  end if;
  v_other_request := v_request || '{"type":"incident.workflow_failed","eventId":"incident/run-001"}';
  v_outcome := public.mc_ingest_business_event(v_owner, v_incident_key, v_other_request);
  v_internal_mission := (v_outcome ->> 'missionId')::uuid;
  if not exists (select 1 from public.mc_missions where id = v_internal_mission
    and template = 'automation_recovery' and engagement_id is null) then
    raise exception 'An unlinked incident credential did not create an internal recovery mission';
  end if;

  update public.mc_event_credentials set revoked_at = now() where key_digest = sha256(convert_to(v_crm_key, 'UTF8'));
  begin
    perform public.mc_ingest_business_event(v_owner, v_crm_key, v_request);
    raise exception 'Revoked credential remains usable';
  exception when sqlstate '28000' then null;
  end;

  select * into strict v_assignment from public.mc_assignments where mission_id = v_first_mission and step_key = 'checklist';
  v_reassign := jsonb_build_object(
    'action', 'reassign', 'missionId', v_first_mission, 'assignmentId', v_assignment.id,
    'expectedVersion', v_assignment.version, 'assignee', 'operations', 'note', 'Operations will consolidate the checklist.'
  );
  perform set_config('request.jwt.claim.sub', v_other_owner::text, true);
  begin
    perform public.mc_assignment_reassign(v_reassign);
    raise exception 'A different owner reassigned a private assignment';
  exception when no_data_found then null;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_assignment_reassign(v_reassign);
  if not exists (select 1 from public.mc_assignments where id = v_assignment.id and status = 'waiting'
    and assignee = 'operations' and department = 'Operations' and version = v_assignment.version + 1)
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_assignment.id
      and action = 'reassigned' and note like 'delivery-client-ops%operations%')
  then
    raise exception 'Reassign did not preserve the dependency or audit the real assignees';
  end if;
  begin
    perform public.mc_assignment_reassign(v_reassign);
    raise exception 'A stale reassignment mutated the latest assignment';
  exception when sqlstate 'MC409' then null;
  end;

  select * into strict v_assignment from public.mc_assignments where mission_id = v_first_mission and step_key = 'scope';
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'start', 'missionId', v_first_mission, 'assignmentId', v_assignment.id, 'expectedVersion', v_assignment.version
  ));
  v_reassign := jsonb_build_object(
    'action', 'reassign', 'missionId', v_first_mission, 'assignmentId', v_assignment.id,
    'expectedVersion', v_assignment.version + 1, 'assignee', 'nash', 'note', 'Switch reviewer.'
  );
  begin
    perform public.mc_assignment_reassign(v_reassign);
    raise exception 'Reassign interrupted an active attempt';
  exception when sqlstate 'MC409' then null;
  end;

  select * into strict v_assignment from public.mc_assignments where mission_id = v_first_mission and step_key = 'kickoff_receipt';
  begin
    perform public.mc_assignment_reassign(v_reassign || jsonb_build_object(
      'assignmentId', v_assignment.id, 'expectedVersion', v_assignment.version
    ));
    raise exception 'Reassign bypassed the external receipt gate';
  exception when sqlstate 'MC409' then null;
  end;
end;
$test$;

rollback;
