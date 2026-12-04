-- Run after applying the actions, worker, and schedules migrations.
-- All fake credentials, agreements, and approvals are transaction-local fixtures.
begin;

create function pg_temp.accept_evidence(p_mission uuid, p_step text, p_summary text)
returns void
language plpgsql
as $function$
declare
  v_assignment public.mc_assignments;
begin
  select * into strict v_assignment from public.mc_assignments
  where mission_id = p_mission and step_key = p_step;
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'submit', 'missionId', p_mission, 'assignmentId', v_assignment.id,
    'expectedVersion', v_assignment.version, 'artifact',
    jsonb_build_object('kind', 'note', 'reference', p_step || '-fixture', 'summary', p_summary)
  ));
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'accept', 'missionId', p_mission, 'assignmentId', v_assignment.id,
    'expectedVersion', v_assignment.version + 1
  ));
end;
$function$;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_engagement uuid := gen_random_uuid();
  v_first_request uuid := gen_random_uuid();
  v_second_request uuid := gen_random_uuid();
  v_first uuid;
  v_second uuid;
  v_first_receipt public.mc_assignments;
  v_second_receipt public.mc_assignments;
  v_first_action public.mc_actions;
  v_second_action public.mc_actions;
  v_decision jsonb;
  v_claim uuid;
  v_control_key text := repeat('c', 64);
  v_worker_key text := repeat('a', 64);
  v_list text := '12345';
  v_first_items text[] := array['Confirm Alpha access','Schedule Alpha session'];
  v_second_items text[] := array['Confirm Beta owners','Verify Beta milestones'];
  v_schedule public.mc_schedules;
begin
  insert into auth.users (id) values (v_owner);
  insert into public.engagements (id,owner,client,project) values (v_engagement,v_owner,'Fixture client','Two open deals');
  insert into public.mc_kickoff_control_key (key_digest) values (sha256(convert_to(v_control_key, 'UTF8')));
  insert into public.mc_worker_keys (owner,key_digest) values (v_owner,sha256(convert_to(v_worker_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  perform public.mc_proposal_destination_save(v_control_key, v_list);
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'requestId', v_first_request, 'template', 'client_kickoff',
    'engagementId', v_engagement, 'title', 'Alpha'
  ));
  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'requestId', v_second_request, 'template', 'client_kickoff',
    'engagementId', v_engagement, 'title', 'Beta'
  ));
  select id into strict v_first from public.mc_missions where owner = v_owner and request_id = v_first_request;
  select id into strict v_second from public.mc_missions where owner = v_owner and request_id = v_second_request;
  if v_first = v_second then
    raise exception 'Parallel kickoff missions for one engagement share an ID';
  end if;

  -- Interleave both engagements through the independent prerequisite graphs.
  perform pg_temp.accept_evidence(v_first, 'scope', 'Alpha scope');
  perform pg_temp.accept_evidence(v_second, 'scope', 'Beta scope');
  perform pg_temp.accept_evidence(v_first, 'checklist', array_to_string(v_first_items,E'\n'));
  perform pg_temp.accept_evidence(v_second, 'billing', 'Beta billing');
  if exists (select 1 from public.mc_actions where mission_id in (v_first, v_second)) then
    raise exception 'Automatic proposal skipped an unaccepted prerequisite';
  end if;
  perform pg_temp.accept_evidence(v_first, 'billing', 'Alpha billing');
  if exists (select 1 from public.mc_actions where mission_id = v_second) then
    raise exception 'Accepting Alpha evidence released a Beta action';
  end if;
  perform pg_temp.accept_evidence(v_second, 'checklist', array_to_string(v_second_items,E'\n'));

  select * into strict v_first_action from public.mc_actions where mission_id = v_first;
  select * into strict v_second_action from public.mc_actions where mission_id = v_second;
  if v_first_action.status <> 'pending' or v_second_action.status <> 'pending'
    or v_first_action.checklist <> v_first_items or v_second_action.checklist <> v_second_items
    or v_first_action.list_id <> v_list or v_second_action.list_id <> v_list then
    raise exception 'Automatic proposal omitted accepted evidence or crossed missions';
  end if;
  if public.mc_action_consume(v_control_key, v_owner, v_first_action.id, gen_random_uuid(),
    v_first_action.title, v_first_items, v_list) then
    raise exception 'An unapproved draft authorized a dispatch';
  end if;

  v_decision := public.mc_action_decide(v_control_key, v_first, 'approve', v_first_action.id);
  v_claim := (v_decision ->> 'claimToken')::uuid;
  if v_decision ->> 'status' <> 'dispatching' or v_claim is null then
    raise exception 'Approval failed to open a dispatch claim';
  end if;
  begin
    perform public.mc_action_decide(v_control_key, v_first, 'verify', v_first_action.id, p_task => 'untouched');
    raise exception 'Verifier accepted an unconsumed claim' using errcode = 'XX000';
  exception when raise_exception then
    null;
  end;
  if public.mc_action_consume(v_control_key, v_owner, v_second_action.id, v_claim, v_second_action.title, v_second_items, v_list)
    or public.mc_action_consume(v_control_key, v_owner, v_first_action.id, v_claim, v_first_action.title, v_second_items, v_list)
    or public.mc_action_consume(v_control_key, v_owner, v_first_action.id, v_claim, v_first_action.title, v_first_items, '99999')
  then
    raise exception 'Dispatch claim was not bound to mission, checklist, and destination';
  end if;
  if not public.mc_action_consume(v_control_key, v_owner, v_first_action.id, v_claim,
    v_first_action.title, v_first_items, v_list) then
    raise exception 'Approved immutable action could not be consumed';
  end if;
  if public.mc_action_consume(v_control_key, v_owner, v_first_action.id, v_claim,
    v_first_action.title, v_first_items, v_list) then
    raise exception 'Consumed authorization could be replayed';
  end if;

  perform public.mc_action_decide(v_control_key, v_first, 'uncertain', v_first_action.id);
  perform public.mc_action_decide(v_control_key, v_first, 'verify', v_first_action.id, p_task => 'alpha-task');
  perform public.mc_action_decide(v_control_key, v_first, 'verify', v_first_action.id, p_task => 'alpha-task');
  select * into strict v_first_receipt from public.mc_assignments where mission_id = v_first and step_key = 'kickoff_receipt';
  select * into strict v_second_receipt from public.mc_assignments where mission_id = v_second and step_key = 'kickoff_receipt';
  if v_first_receipt.status <> 'submitted' or v_second_receipt.status <> 'ready'
    or v_first_receipt.artifact ->> 'reference' <> 'https://app.clickup.com/t/alpha-task'
    or (select count(*) from public.mc_mission_events where assignment_id = v_first_receipt.id and action = 'receipt_verified') <> 1
  then
    raise exception 'Action reconciliation did not record exactly one correctly linked receipt';
  end if;
  if (select status from public.mc_assignments where mission_id = v_first and step_key = 'handoff') <> 'waiting' then
    raise exception 'Verification bypassed handoff acceptance';
  end if;

  perform public.mc_mission_apply(jsonb_build_object(
    'action', 'accept', 'missionId', v_first, 'assignmentId', v_first_receipt.id, 'expectedVersion', v_first_receipt.version
  ));
  perform pg_temp.accept_evidence(v_first, 'handoff', 'Alpha scope, billing and verified clickup handoff');
  if (select m ->> 'status' from jsonb_array_elements(public.mc_missions_snapshot() -> 'missions') m
    where m ->> 'id' = v_first::text) <> 'completed'
    or (select m ->> 'status' from jsonb_array_elements(public.mc_missions_snapshot() -> 'missions') m
    where m ->> 'id' = v_second::text) = 'completed' then
    raise exception 'Kickoff completion did not remain scoped to the verified mission';
  end if;

  perform public.mc_schedule_save('founder_brief', 1, now() - interval '3 days', true);
  perform public.mc_schedule_save('weekly_review', 7, now() - interval '2 days', false);
  if public.mc_worker_tick_schedules(v_worker_key) <> 1 then
    raise exception 'Scheduler did not coalesce missed enabled occurrences';
  end if;
  if public.mc_worker_tick_schedules(v_worker_key) <> 0 then
    raise exception 'Scheduler replay created a second due occurrence';
  end if;
  select * into strict v_schedule from public.mc_schedules where owner = v_owner and template = 'founder_brief';
  if v_schedule.next_at <= now()
    or (select count(*) from public.mc_assignments where mission_id = v_schedule.last_mission) <> 2
    or not exists (
      select 1 from public.mc_mission_events where mission_id = v_schedule.last_mission and action = 'scheduled'
    ) then
    raise exception 'Recurring occurrence did not atomically persist its next time, assignments, and audit';
  end if;
  if exists (select 1 from public.mc_missions where owner = v_owner and template = 'weekly_review') then
    raise exception 'Disabled schedule generated a mission';
  end if;
end;
$test$;

rollback;
