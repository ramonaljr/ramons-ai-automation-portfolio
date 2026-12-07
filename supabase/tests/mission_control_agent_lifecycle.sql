-- Run after the Mission Control migrations including 20261209000150. Test data is rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('f', 64);
  v_all jsonb := '{"nash":"ready","miku":"ready","sales-revenue-ops":"ready","delivery-client-ops":"ready",
    "finance-back-office":"ready","marketing":"ready","qa":"ready","engineering-data":"ready",
    "client-success":"ready","operations":"ready"}';
  v_sales uuid;
  v_qa uuid;
  v_marketing uuid;
  v_draft uuid;
  v_mission uuid;
  v_assignment uuid;
  v_lease jsonb;
  v_result jsonb;
  v_n integer;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  select id into v_sales from public.mc_agents where owner = v_owner and slug = 'sales-revenue-ops';
  select id into v_qa from public.mc_agents where owner = v_owner and slug = 'qa';
  select id into v_marketing from public.mc_agents where owner = v_owner and slug = 'marketing';

  -- Owner session required; the worker credential role has no path at all.
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.mc_agent_transition(v_qa, 'paused');
    raise exception 'Transition ran without a session';
  exception when insufficient_privilege then null; end;
  if has_function_privilege('anon', 'public.mc_agent_transition(uuid,text,text,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_agent_transition(uuid,text,text,text)', 'EXECUTE') then
    raise exception 'Transition privileges are wrong';
  end if;

  -- Another owner cannot touch this agent.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_agent_transition(v_qa, 'paused');
    raise exception 'Another owner changed this agent';
  exception when no_data_found then null; end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- Invalid targets.
  begin
    perform public.mc_agent_transition(v_qa, 'zombie');
    raise exception 'An unknown status was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.mc_agent_transition(gen_random_uuid(), 'paused');
    raise exception 'An unknown agent was accepted';
  exception when no_data_found then null; end;

  -- Pause then resume, each with an audit row.
  v_result := public.mc_agent_transition(v_qa, 'paused', 'Holiday');
  if v_result ->> 'status' <> 'paused' or v_result ->> 'previousStatus' <> 'active' then
    raise exception 'Pause returned %', v_result;
  end if;
  if not exists (select 1 from public.mc_agent_events where agent_id = v_qa and event = 'status_change'
    and from_status = 'active' and to_status = 'paused' and detail ->> 'note' = 'Holiday') then
    raise exception 'Pause wrote no audit event';
  end if;
  begin
    perform public.mc_agent_transition(v_qa, 'paused');
    raise exception 'Pausing a paused agent was accepted';
  exception when sqlstate 'MC409' then null; end;
  perform public.mc_agent_transition(v_qa, 'active');
  if (select count(*) from public.mc_agent_events where agent_id = v_qa and event = 'status_change') <> 2 then
    raise exception 'Each transition needs exactly one event';
  end if;

  -- Optimistic status check.
  begin
    perform public.mc_agent_transition(v_qa, 'paused', null, 'paused');
    raise exception 'A stale expected status was accepted';
  exception when sqlstate 'MC409' then null; end;

  -- Illegal moves from an active agent.
  begin perform public.mc_agent_transition(v_qa, 'draft'); raise exception 'active to draft accepted';
  exception when sqlstate 'MC409' then null; end;
  begin perform public.mc_agent_transition(v_qa, 'onboarding'); raise exception 'active to onboarding accepted';
  exception when sqlstate 'MC409' then null; end;

  -- Draft and onboarding rules. Onboarding cannot jump to active here (the check gate is separate).
  insert into public.mc_agents(owner, slug, kind, display_name, department, hermes_profile)
  values (v_owner, 'newbie', 'task', 'Newbie', 'Ops', 'mc-newbie') returning id into v_draft;
  begin perform public.mc_agent_transition(v_draft, 'active'); raise exception 'draft to active accepted';
  exception when sqlstate 'MC409' then null; end;
  begin perform public.mc_agent_transition(v_draft, 'paused'); raise exception 'draft to paused accepted';
  exception when sqlstate 'MC409' then null; end;
  perform public.mc_agent_transition(v_draft, 'onboarding');
  begin perform public.mc_agent_transition(v_draft, 'active'); raise exception 'onboarding to active accepted without a gate';
  exception when sqlstate 'MC409' then null; end;
  begin perform public.mc_agent_transition(v_draft, 'paused'); raise exception 'onboarding to paused accepted';
  exception when sqlstate 'MC409' then null; end;
  begin perform public.mc_agent_transition(v_draft, 'draft'); raise exception 'onboarding to draft accepted';
  exception when sqlstate 'MC409' then null; end;
  perform public.mc_agent_transition(v_draft, 'retired');

  -- Pausing makes the lease refuse the agent; resuming makes it leasable again.
  v_mission := (public.mc_mission_apply(jsonb_build_object('action','create','requestId', gen_random_uuid(),
    'template', 'lead_review', 'sourceContext', 'Approved fictional evidence')) #>> '{missions,0,id}')::uuid;
  select id into v_assignment from public.mc_assignments where mission_id = v_mission and step_key = 'qualification';
  perform public.mc_agent_transition(v_sales, 'paused');
  if public.mc_worker_lease(v_key, v_all, false) is not null then raise exception 'A paused agent was leased'; end if;
  perform public.mc_agent_transition(v_sales, 'active');
  v_lease := public.mc_worker_lease(v_key, v_all, false);
  if v_lease ->> 'profile' <> 'sales-revenue-ops' then raise exception 'A resumed agent was not leased'; end if;

  -- Retire is blocked while the agent holds a leased attempt, for both pause and active states.
  begin perform public.mc_agent_transition(v_sales, 'retired'); raise exception 'Retired an agent with a lease';
  exception when sqlstate 'MC409' then null; end;
  perform public.mc_agent_transition(v_sales, 'paused');
  begin perform public.mc_agent_transition(v_sales, 'retired'); raise exception 'Retired a paused agent with a lease';
  exception when sqlstate 'MC409' then null; end;
  if (select status from public.mc_agents where id = v_sales) <> 'paused' then
    raise exception 'A refused retire changed the status';
  end if;

  -- Once the attempt ends, retire succeeds.
  update public.mc_hermes_attempts set status = 'expired', finished_at = clock_timestamp()
  where id = (v_lease ->> 'attemptId')::uuid;
  perform public.mc_agent_transition(v_sales, 'retired', 'Role folded into marketing');
  if (select status from public.mc_agents where id = v_sales) <> 'retired' then raise exception 'Retire did not apply'; end if;

  -- Retired is terminal: nothing moves it, and it is not leasable or a valid department.
  begin perform public.mc_agent_transition(v_sales, 'active'); raise exception 'A retired agent was reactivated';
  exception when sqlstate 'MC409' then null; end;
  begin perform public.mc_agent_transition(v_sales, 'retired'); raise exception 'A retired agent was retired again';
  exception when sqlstate 'MC409' then null; end;

  -- Retiring returns queued ready work to the owner as blocked, with a mission event.
  update public.mc_assignments set assignee = 'marketing', status = 'ready'
  where id = (select id from public.mc_assignments where mission_id = v_mission and status = 'waiting' order by position limit 1);
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'Test setup found no queued assignment'; end if;
  v_result := public.mc_agent_transition(v_marketing, 'retired');
  if (v_result ->> 'blockedAssignments')::integer <> v_n then
    raise exception 'Expected % blocked assignments, got %', v_n, v_result ->> 'blockedAssignments';
  end if;
  if exists (select 1 from public.mc_assignments a join public.mc_missions m on m.id = a.mission_id
    where m.owner = v_owner and a.assignee = 'marketing' and a.status = 'ready') then
    raise exception 'Ready work stayed queued for a retired agent';
  end if;
  if not exists (select 1 from public.mc_mission_events where mission_id = v_mission and action = 'agent_retired') then
    raise exception 'Blocking queued work wrote no mission event';
  end if;

  -- The roster carries the last audit event for each agent.
  if public.mc_agent_roster() -> 0 -> 'lastEvent' ->> 'event' is null then
    raise exception 'Roster has no last event';
  end if;
  if (select e ->> 'status' from jsonb_array_elements(public.mc_agent_roster()) e where e ->> 'slug' = 'sales-revenue-ops') <> 'retired' then
    raise exception 'Roster does not show the retired agent';
  end if;
end;
$test$;

rollback;
