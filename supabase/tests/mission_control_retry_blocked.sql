-- Regression tests for mc_assignment_retry_blocked: owner-only, blocked worker steps, reason required.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_worker_key text := repeat('d', 64);
  v_profiles jsonb := '{"nash":"ready","miku":"ready","sales-revenue-ops":"ready","delivery-client-ops":"ready","finance-back-office":"ready","marketing":"ready","qa":"ready","operations":"ready"}';
  v_mission uuid;
  v_assignment uuid;
  v_manual uuid;
  v_lease jsonb;
  v_attempt uuid;
  v_snapshot jsonb;
  v_version integer;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_worker_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  v_snapshot := public.mc_mission_apply(jsonb_build_object(
    'action', 'create', 'template', 'client_kickoff', 'requestId', gen_random_uuid(), 'title', 'Retry fixture'));
  select m.id into v_mission from public.mc_missions m where m.owner = v_owner;
  select id into v_assignment from public.mc_assignments where mission_id = v_mission and execution_mode = 'worker' and status = 'ready' limit 1;
  if v_assignment is null then raise exception 'Fixture has no ready worker step'; end if;

  -- Not blocked yet: refused.
  begin
    perform public.mc_assignment_retry_blocked(jsonb_build_object('missionId', v_mission, 'assignmentId', v_assignment,
      'expectedVersion', (select version from public.mc_assignments where id = v_assignment), 'reason', 'Try again'));
    raise exception 'Expected retry of a non-blocked step to be refused';
  exception when sqlstate 'MC409' then null; end;

  -- Block it through the worker.
  v_lease := public.mc_worker_lease(v_worker_key, v_profiles, false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  perform public.mc_worker_record_run(v_worker_key, v_attempt, 'run_retry_1', null);
  perform public.mc_worker_finish(v_worker_key, v_attempt, null, 'Missing evidence.');
  select assignment_id into v_assignment from public.mc_hermes_attempts where id = v_attempt;
  if v_assignment is null or (select status from public.mc_assignments where id = v_assignment) is distinct from 'blocked' then
    raise exception 'Expected the step to be blocked';
  end if;
  select version into v_version from public.mc_assignments where id = v_assignment;

  -- A reason is required.
  begin
    perform public.mc_assignment_retry_blocked(jsonb_build_object('missionId', v_mission, 'assignmentId', v_assignment,
      'expectedVersion', v_version, 'reason', '   '));
    raise exception 'Expected a missing reason to be refused';
  exception when sqlstate '22023' then null; end;

  -- A stale version is refused.
  begin
    perform public.mc_assignment_retry_blocked(jsonb_build_object('missionId', v_mission, 'assignmentId', v_assignment,
      'expectedVersion', v_version + 5, 'reason', 'Try again'));
    raise exception 'Expected a stale version to be refused';
  exception when sqlstate 'MC409' then null; end;

  -- Another user cannot retry it.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_assignment_retry_blocked(jsonb_build_object('missionId', v_mission, 'assignmentId', v_assignment,
      'expectedVersion', v_version, 'reason', 'Try again'));
    raise exception 'Expected a non-owner to be refused';
  exception when sqlstate 'P0002' then null; end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- The owner can: ready again, version bumped, decision row with the reason.
  perform public.mc_assignment_retry_blocked(jsonb_build_object('missionId', v_mission, 'assignmentId', v_assignment,
    'expectedVersion', v_version, 'reason', 'Evidence added to the library'));
  if (select status from public.mc_assignments where id = v_assignment) <> 'ready'
    or (select version from public.mc_assignments where id = v_assignment) <> v_version + 1 then
    raise exception 'Expected retry to set the step ready and bump its version';
  end if;
  if not exists (select 1 from public.mc_mission_events where assignment_id = v_assignment
    and action = 'retry' and actor = 'owner' and note = 'Evidence added to the library') then
    raise exception 'Expected an audit row with the retry reason';
  end if;

  -- A manual step that is blocked cannot use this RPC.
  select id into v_manual from public.mc_assignments where mission_id = v_mission and execution_mode = 'manual' limit 1;
  if v_manual is not null then
    update public.mc_assignments set status = 'blocked' where id = v_manual;
    begin
      perform public.mc_assignment_retry_blocked(jsonb_build_object('missionId', v_mission, 'assignmentId', v_manual,
        'expectedVersion', (select version from public.mc_assignments where id = v_manual), 'reason', 'Try again'));
      raise exception 'Expected a non-worker step to be refused';
    exception when sqlstate 'MC409' then null; end;
  end if;
end;
$test$;

rollback;
