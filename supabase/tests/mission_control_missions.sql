-- Run against a disposable database after applying the mission migration.
-- All fixtures and mission data created here are rolled back.
begin;

do $test$
declare
  v_owner uuid := pg_catalog.gen_random_uuid();
  v_other_owner uuid := pg_catalog.gen_random_uuid();
  v_engagement uuid := pg_catalog.gen_random_uuid();
  v_request uuid := pg_catalog.gen_random_uuid();
  v_input jsonb;
  v_due text := '2027-01-15T10:00:00+08:00';
  v_snapshot jsonb;
  v_mission uuid;
  v_scope uuid;
  v_checklist uuid;
  v_billing uuid;
  v_receipt uuid;
  v_handoff uuid;
  v_current uuid;
  v_version integer;
  v_artifact jsonb := '{"kind":"note","reference":"fixture-scope","summary":"Fictional scope fixture"}'::jsonb;
begin
  if pg_catalog.has_table_privilege('authenticated', 'public.mc_assignments', 'UPDATE')
    or pg_catalog.has_function_privilege('anon', 'public.mc_missions_snapshot()', 'EXECUTE')
    or pg_catalog.has_function_privilege('authenticated', 'public.mc_record_external_receipt(uuid,text,text,text,text)', 'EXECUTE')
  then
    raise exception 'Mission permissions allow direct or unauthenticated mutation';
  end if;

  insert into auth.users (id) values (v_owner), (v_other_owner);
  insert into public.engagements (id, owner, client, project)
  values (v_engagement, v_owner, 'Mission test account', 'Fixture project');
  perform pg_catalog.set_config('request.jwt.claim.sub', v_owner::text, true);

  v_input := pg_catalog.jsonb_build_object(
    'action', 'create', 'requestId', v_request, 'template', 'client_kickoff', 'engagementId', v_engagement,
    'objective', 'Fixture objective', 'definitionOfDone', 'Fixture acceptance criteria', 'sourceContext', 'Fixture reference',
    'priority', 'high', 'dueAt', v_due
  );
  v_snapshot := public.mc_mission_apply(v_input);
  v_mission := (v_snapshot #>> '{missions,0,id}')::uuid;

  if v_mission is null or v_snapshot #>> '{missions,0,objective}' <> 'Fixture objective'
    or v_snapshot #>> '{missions,0,status}' <> 'planned'
    or v_snapshot #>> '{missions,0,priority}' <> 'high'
    or (v_snapshot #>> '{missions,0,dueAt}')::timestamptz is distinct from v_due::timestamptz
    or (v_snapshot #>> '{missions,0,assignments,0,dueAt}')::timestamptz is distinct from v_due::timestamptz
    or v_snapshot #>> '{missions,0,definitionOfDone}' <> 'Fixture acceptance criteria'
    or v_snapshot #>> '{missions,0,sourceContext}' <> 'Fixture reference' then
    raise exception 'Create returned an invalid mission snapshot: %', v_snapshot;
  end if;

  perform public.mc_mission_apply(v_input);
  if (select count(*) from public.mc_missions where owner = v_owner) <> 1 then
    raise exception 'Duplicate request ID added another mission';
  end if;

  perform pg_catalog.set_config('request.jwt.claim.sub', v_other_owner::text, true);
  v_snapshot := public.mc_missions_snapshot();
  if v_snapshot <> '{"engagements":[],"missions":[]}'::jsonb then
    raise exception 'Snapshot exposed another owner''s mission or engagement';
  end if;
  begin
    perform public.mc_mission_apply(v_input);
    raise exception 'A second owner linked a private engagement';
  exception when no_data_found then
    null;
  end;
  perform pg_catalog.set_config('request.jwt.claim.sub', v_owner::text, true);

  select id into strict v_scope from public.mc_assignments where mission_id = v_mission and step_key = 'scope';
  select id into strict v_checklist from public.mc_assignments where mission_id = v_mission and step_key = 'checklist';
  select id into strict v_billing from public.mc_assignments where mission_id = v_mission and step_key = 'billing';
  select id into strict v_receipt from public.mc_assignments where mission_id = v_mission and step_key = 'kickoff_receipt';
  select id into strict v_handoff from public.mc_assignments where mission_id = v_mission and step_key = 'handoff';

  begin
    perform public.mc_mission_apply(pg_catalog.jsonb_build_object(
      'action', 'submit', 'missionId', v_mission, 'assignmentId', v_checklist, 'expectedVersion', 1, 'artifact', v_artifact
    ));
    raise exception 'Dependent assignment accepted work before its prerequisites';
  exception when sqlstate 'MC409' then
    null;
  end;

  perform public.mc_mission_apply(pg_catalog.jsonb_build_object(
    'action', 'submit', 'missionId', v_mission, 'assignmentId', v_scope, 'expectedVersion', 1, 'artifact', v_artifact
  ));
  begin
    perform public.mc_mission_apply(pg_catalog.jsonb_build_object(
      'action', 'accept', 'missionId', v_mission, 'assignmentId', v_scope, 'expectedVersion', 1
    ));
    raise exception 'A stale version accepted a submitted artifact';
  exception when sqlstate 'MC409' then
    null;
  end;
  perform public.mc_mission_apply(pg_catalog.jsonb_build_object(
    'action', 'return', 'missionId', v_mission, 'assignmentId', v_scope, 'expectedVersion', 2, 'note', 'Needs a source'
  ));
  if exists (select 1 from public.mc_assignments where id = v_scope and artifact is not null)
    or not exists (
      select 1 from public.mc_mission_events where assignment_id = v_scope and action = 'return' and artifact = v_artifact
    ) then
    raise exception 'Return did not preserve its rejected artifact in the audit trail';
  end if;
  if (select status from public.mc_assignments where id = v_checklist) <> 'waiting' then
    raise exception 'Returning a handoff released the recipient';
  end if;

  foreach v_current in array array[v_scope, v_checklist, v_billing] loop
    select version into strict v_version from public.mc_assignments where id = v_current;
    perform public.mc_mission_apply(pg_catalog.jsonb_build_object(
      'action', 'submit', 'missionId', v_mission, 'assignmentId', v_current, 'expectedVersion', v_version, 'artifact', v_artifact
    ));
    perform public.mc_mission_apply(pg_catalog.jsonb_build_object(
      'action', 'accept', 'missionId', v_mission, 'assignmentId', v_current, 'expectedVersion', v_version + 1
    ));
    if v_current = v_checklist and (select status from public.mc_assignments where id = v_receipt) <> 'waiting' then
      raise exception 'The verification assignment skipped the billing prerequisite';
    end if;
  end loop;

  select version into strict v_version from public.mc_assignments where id = v_receipt;
  begin
    perform public.mc_mission_apply(pg_catalog.jsonb_build_object(
      'action', 'submit', 'missionId', v_mission, 'assignmentId', v_receipt, 'expectedVersion', v_version, 'artifact', v_artifact
    ));
    raise exception 'An owner staged unverified evidence for the enforced kickoff gate';
  exception when sqlstate 'MC409' then
    null;
  end;

  perform public.mc_record_external_receipt(v_mission, 'kickoff_receipt', 'approval_service', 'fixture-task', 'Verified fixture');
  perform public.mc_record_external_receipt(v_mission, 'kickoff_receipt', 'approval_service', 'fixture-task', 'Verified fixture');
  if (select count(*) from public.mc_mission_events where assignment_id = v_receipt and action = 'receipt_verified') <> 1
    or (select status from public.mc_assignments where id = v_handoff) <> 'waiting'
  then
    raise exception 'Receipt verification duplicated audit events or skipped owner acceptance';
  end if;
  perform public.mc_mission_apply(pg_catalog.jsonb_build_object(
    'action', 'accept', 'missionId', v_mission, 'assignmentId', v_receipt, 'expectedVersion', v_version + 1
  ));

  select version into strict v_version from public.mc_missions where id = v_mission;
  v_snapshot := public.mc_mission_apply(pg_catalog.jsonb_build_object(
    'action', 'set_mission_due', 'missionId', v_mission, 'expectedVersion', v_version, 'dueAt', null
  ));
  if v_snapshot #> '{missions,0,dueAt}' is distinct from 'null'::jsonb then
    raise exception 'Clearing the mission due date did not persist';
  end if;
  v_version := v_version + 1;
  v_snapshot := public.mc_mission_apply(pg_catalog.jsonb_build_object(
    'action', 'pause', 'missionId', v_mission, 'expectedVersion', v_version
  ));
  if v_snapshot #>> '{missions,0,status}' <> 'paused' then
    raise exception 'Pause did not persist';
  end if;
  v_snapshot := public.mc_mission_apply(pg_catalog.jsonb_build_object(
    'action', 'cancel', 'missionId', v_mission, 'expectedVersion', v_version + 1, 'note', 'Fixture cancellation'
  ));
  if v_snapshot #>> '{missions,0,status}' <> 'canceled' then
    raise exception 'Cancellation did not persist';
  end if;
  v_snapshot := public.mc_mission_apply(pg_catalog.jsonb_build_object(
    'action', 'reopen', 'missionId', v_mission, 'expectedVersion', v_version + 2, 'note', 'Fixture reopening'
  ));
  if (v_snapshot #>> '{missions,0,id}')::uuid <> v_mission or v_snapshot #>> '{missions,0,status}' <> 'in_progress' then
    raise exception 'Reopening did not restore the same mission';
  end if;

  select version into strict v_version from public.mc_assignments where id = v_handoff;
  perform public.mc_mission_apply(pg_catalog.jsonb_build_object(
    'action', 'submit', 'missionId', v_mission, 'assignmentId', v_handoff, 'expectedVersion', v_version, 'artifact', v_artifact
  ));
  v_snapshot := public.mc_mission_apply(pg_catalog.jsonb_build_object(
    'action', 'accept', 'missionId', v_mission, 'assignmentId', v_handoff, 'expectedVersion', v_version + 1
  ));
  if v_snapshot #>> '{missions,0,status}' <> 'completed' then
    raise exception 'Accepting the final handoff did not complete the verified kickoff';
  end if;
end;
$test$;

set local role authenticated;
do $test$
begin
  if public.mc_missions_snapshot() #>> '{missions,0,status}' <> 'completed' then
    raise exception 'Authenticated owner cannot read the completed mission';
  end if;
end;
$test$;
reset role;

rollback;
