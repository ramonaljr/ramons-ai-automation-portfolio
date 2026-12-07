-- Run after the Mission Control migrations including 20261209000600. Test data is rolled back.
begin;

-- A fresh owner with a worker key and two missions, so there are assignments to attach calls to.
create function pg_temp.mk_case() returns jsonb language plpgsql as $$
declare
  v_owner uuid := gen_random_uuid();
  v_a uuid;
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest, max_concurrent)
  values (v_owner, sha256(convert_to(v_owner::text, 'UTF8')), 3);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_a := (public.mc_mission_apply(jsonb_build_object('action','create','requestId', gen_random_uuid(),
    'template', 'lead_review', 'sourceContext', 'Approved fictional evidence')) #>> '{missions,0,id}')::uuid;
  return jsonb_build_object('owner', v_owner, 'mission', v_a,
    'assignment', (select id from public.mc_assignments where mission_id = v_a order by position limit 1));
end $$;

create function pg_temp.agent(p_owner uuid, p_slug text) returns uuid language sql as $$
  select id from public.mc_agents where owner = p_owner and slug = p_slug
$$;

create function pg_temp.status(p_owner uuid, p_slug text) returns text language sql as $$
  select status from public.mc_agents where owner = p_owner and slug = p_slug
$$;

create function pg_temp.refuse(p_case jsonb, p_slug text, p_times integer default 1) returns void language plpgsql as $$
begin
  for i in 1..p_times loop
    insert into public.mc_tool_calls(owner, mission_id, assignment_id, profile, tool, args_digest, outcome, detail)
    values ((p_case ->> 'owner')::uuid, (p_case ->> 'mission')::uuid, (p_case ->> 'assignment')::uuid, p_slug,
      'web_fetch', repeat('a', 64), 'refused', 'tool outside the tool list');
  end loop;
end $$;

do $test$
declare
  v_c jsonb;
  v_owner uuid;
  v_other uuid;
  v_gov jsonb;
  v_result jsonb;
  v_event public.mc_agent_events;
  v_count integer;
begin
  -- Grants: owner RPCs for authenticated only; internals for nobody; no direct table writes.
  if has_function_privilege('anon', 'public.mc_governance()', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_governance_kill_switch(text,text,boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_agent_review(uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_governance_settings_save(integer)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_governance()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_governance_kill_switch(text,text,boolean)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_agent_review(uuid,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_governance_settings_save(integer)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_governance_enforce(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_policy_violations(uuid,timestamptz,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_governance_enforce(uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.mc_governance_settings', 'INSERT')
    or has_table_privilege('authenticated', 'public.mc_governance_settings', 'UPDATE')
    or has_table_privilege('authenticated', 'public.mc_governance_kill_switches', 'INSERT')
    or has_table_privilege('authenticated', 'public.mc_governance_kill_switches', 'DELETE')
    or has_table_privilege('anon', 'public.mc_governance_settings', 'SELECT')
    or not has_table_privilege('authenticated', 'public.mc_governance_settings', 'SELECT') then
    raise exception 'Governance privileges are wrong';
  end if;

  -- 1. Auto-pause after N refused calls (default 3). Two do nothing; the third pauses only that agent.
  v_c := pg_temp.mk_case();
  v_owner := (v_c ->> 'owner')::uuid;
  perform pg_temp.refuse(v_c, 'marketing', 2);
  if pg_temp.status(v_owner, 'marketing') <> 'active' then raise exception 'Paused before the threshold'; end if;
  perform pg_temp.refuse(v_c, 'marketing');
  if pg_temp.status(v_owner, 'marketing') <> 'paused' then raise exception 'Not paused at the threshold'; end if;
  if pg_temp.status(v_owner, 'qa') <> 'active' or pg_temp.status(v_owner, 'nash') <> 'active' then
    raise exception 'Auto-pause touched another agent';
  end if;
  select * into v_event from public.mc_agent_events
  where agent_id = pg_temp.agent(v_owner, 'marketing') and event = 'status_change' order by id desc limit 1;
  if v_event.from_status <> 'active' or v_event.to_status <> 'paused' or v_event.detail ->> 'actor' <> 'governance'
    or (v_event.detail ->> 'violations')::int <> 3 or (v_event.detail ->> 'threshold')::int <> 3 then
    raise exception 'Auto-pause audit row is wrong: %', v_event.detail;
  end if;
  -- More violations on a paused agent do not write more status changes.
  perform pg_temp.refuse(v_c, 'marketing', 2);
  select count(*) into v_count from public.mc_agent_events
  where agent_id = pg_temp.agent(v_owner, 'marketing') and event = 'status_change';
  if v_count <> 1 then raise exception 'A paused agent was paused again'; end if;

  -- Violations older than 24 hours do not count toward the pause (five old plus one recent stays at one).
  insert into public.mc_tool_calls(owner, mission_id, assignment_id, profile, tool, args_digest, outcome, created_at)
  select v_owner, (v_c ->> 'mission')::uuid, (v_c ->> 'assignment')::uuid, 'qa', 'web_fetch', repeat('b', 64), 'refused',
    now() - interval '30 hours' from generate_series(1, 5);
  perform pg_temp.refuse(v_c, 'qa', 1);
  if pg_temp.status(v_owner, 'qa') <> 'active' then raise exception 'Old violations paused an agent'; end if;
  -- Successful and errored calls are not violations.
  insert into public.mc_tool_calls(owner, mission_id, assignment_id, profile, tool, args_digest, outcome)
  select v_owner, (v_c ->> 'mission')::uuid, (v_c ->> 'assignment')::uuid, 'qa', 'web_fetch', repeat('c', 64), o
  from unnest(array['ok', 'error', 'ok']) o;
  if pg_temp.status(v_owner, 'qa') <> 'active' then raise exception 'Non-refused calls paused an agent'; end if;

  -- 2. Violations of different kinds add up: one refused + a failed check + a metered run reach three.
  insert into public.mc_agent_events(agent_id, owner, event, from_status, to_status, detail)
  values (pg_temp.agent(v_owner, 'qa'), v_owner, 'check_failed', 'active', 'active', '{"stale":false}');
  if pg_temp.status(v_owner, 'qa') <> 'active' then raise exception 'Paused one violation early'; end if;
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id,
    usage, started_at, finished_at, billing_source)
  values ((v_c ->> 'assignment')::uuid, 901, 'qa', now(), 'submitted', 'run_x', '{"total_tokens":5}', now(), now(), 'openai_api');
  if pg_temp.status(v_owner, 'qa') <> 'paused' then raise exception 'Mixed violations did not pause the agent'; end if;
  if (select count(distinct kind) from public.mc_policy_violations(v_owner, now() - interval '1 hour', pg_temp.agent(v_owner, 'qa'))) <> 3 then
    raise exception 'Violation kinds are wrong: %', (select string_agg(kind, ',') from public.mc_policy_violations(v_owner, now() - interval '1 hour', pg_temp.agent(v_owner, 'qa')));
  end if;

  -- A metered run is only a violation while the agent may not fall back.
  update public.mc_agents set status = 'active' where id = pg_temp.agent(v_owner, 'engineering-data');
  update public.mc_agents set allow_api_fallback = true where id = pg_temp.agent(v_owner, 'engineering-data');
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id,
    usage, started_at, finished_at, billing_source)
  select (v_c ->> 'assignment')::uuid, 910 + n, 'engineering-data', now(), 'submitted', 'run_e' || n, '{"total_tokens":5}', now(), now(), 'openai_api'
  from generate_series(1, 4) n;
  if pg_temp.status(v_owner, 'engineering-data') <> 'active' then raise exception 'Allowed fallback runs paused an agent'; end if;

  -- 3. The owner changes the threshold; it applies to the next violations.
  v_result := public.mc_governance_settings_save(1);
  if v_result ->> 'autoPauseThreshold' <> '1' then raise exception 'Threshold save failed'; end if;
  begin perform public.mc_governance_settings_save(0); raise exception 'Zero threshold accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_governance_settings_save(null); raise exception 'Null threshold accepted';
  exception when sqlstate '22023' then null; end;
  perform pg_temp.refuse(v_c, 'operations');
  if pg_temp.status(v_owner, 'operations') <> 'paused' then raise exception 'Lower threshold did not apply'; end if;
  perform public.mc_governance_settings_save(3);

  -- 4. The dashboard read: violations, matrix, settings.
  v_gov := public.mc_governance();
  if v_gov #>> '{settings,autoPauseThreshold}' <> '3'
    or jsonb_array_length(v_gov #> '{policyMatrix,tools}') <> 10
    or not exists (select 1 from jsonb_array_elements(v_gov -> 'violations') e where e ->> 'kind' = 'tool_refused' and e ->> 'agentSlug' = 'marketing')
    or not exists (select 1 from jsonb_array_elements(v_gov -> 'violations') e where e ->> 'kind' = 'api_fallback' and e ->> 'agentSlug' = 'qa')
    or not exists (select 1 from jsonb_array_elements(v_gov -> 'violations') e where e ->> 'kind' = 'check_failed')
    or (select (e ->> 'violations24h')::int from jsonb_array_elements(v_gov #> '{policyMatrix,agents}') e where e ->> 'slug' = 'marketing') <> 5 then
    raise exception 'Governance read is wrong: %', v_gov;
  end if;
  -- Calls older than 24h are inside the seven day window, so the feed shows them.
  if (select count(*) from jsonb_array_elements(v_gov -> 'violations') e where e ->> 'agentSlug' = 'qa' and e ->> 'kind' = 'tool_refused') <> 6 then
    raise exception 'The feed should hold seven days of qa refusals';
  end if;

  -- 5. Budget breach appears as a violation while the hold lasts.
  update public.mc_agents set daily_token_budget = 1 where id = pg_temp.agent(v_owner, 'client-success');
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id,
    usage, started_at, finished_at)
  values ((v_c ->> 'assignment')::uuid, 920, 'client-success', now(), 'submitted', 'run_b', '{"total_tokens":50}', now(), now());
  if not exists (select 1 from public.mc_policy_violations(v_owner, now() - interval '1 hour')
    where agent_slug = 'client-success' and kind = 'budget_breach') then
    raise exception 'Budget breach is not reported as a violation';
  end if;

  -- 6. Kill switch by kind. Specialists that are active are paused; the two workers are untouched.
  update public.mc_agents set status = 'active' where owner = v_owner and slug in ('marketing', 'qa', 'operations');
  update public.mc_agents set daily_token_budget = null where id = pg_temp.agent(v_owner, 'client-success');
  -- one specialist is paused by hand beforehand and must stay paused after the resume
  update public.mc_agents set status = 'paused' where id = pg_temp.agent(v_owner, 'finance-back-office');
  v_result := public.mc_governance_kill_switch('kind', 'specialist', true);
  if (v_result ->> 'affected')::int <> 7 or exists (
    select 1 from public.mc_agents where owner = v_owner and kind = 'specialist' and status <> 'paused')
    or pg_temp.status(v_owner, 'nash') <> 'active' or pg_temp.status(v_owner, 'miku') <> 'active' then
    raise exception 'Kill switch by kind is wrong: %', v_result;
  end if;
  select count(*) into v_count from public.mc_agent_events
  where owner = v_owner and detail ->> 'actor' = 'kill_switch' and detail ->> 'action' = 'pause' and to_status = 'paused';
  if v_count <> 7 then raise exception 'Expected one audit row per paused agent, got %', v_count; end if;
  if (select count(*) from jsonb_array_elements(public.mc_governance() -> 'killSwitches') e
      where e ->> 'scope' = 'kind' and e ->> 'value' = 'specialist') <> 1 then
    raise exception 'The engaged switch is not reported';
  end if;
  -- Resume moves back only what the switch paused.
  v_result := public.mc_governance_kill_switch('kind', 'specialist', false);
  if (v_result ->> 'affected')::int <> 7 or pg_temp.status(v_owner, 'finance-back-office') <> 'paused'
    or pg_temp.status(v_owner, 'marketing') <> 'active' then
    raise exception 'Kill switch resume is wrong: %', v_result;
  end if;
  if jsonb_array_length(public.mc_governance() -> 'killSwitches') <> 0 then raise exception 'Switch state was not cleared'; end if;

  -- 7. Kill switch by department.
  v_result := public.mc_governance_kill_switch('department', 'Marketing', true);
  if (v_result ->> 'affected')::int <> 1 or pg_temp.status(v_owner, 'marketing') <> 'paused'
    or pg_temp.status(v_owner, 'qa') <> 'active' then
    raise exception 'Kill switch by department is wrong: %', v_result;
  end if;
  if (select e.detail ->> 'value' from public.mc_agent_events e where e.agent_id = pg_temp.agent(v_owner, 'marketing')
    order by e.id desc limit 1) <> 'Marketing' then raise exception 'Department audit row missing'; end if;
  perform public.mc_governance_kill_switch('department', 'Marketing', false);
  if pg_temp.status(v_owner, 'marketing') <> 'active' then raise exception 'Department resume failed'; end if;
  begin perform public.mc_governance_kill_switch('team', 'x', true); raise exception 'Bad scope accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_governance_kill_switch('kind', 'robot', true); raise exception 'Bad kind accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_governance_kill_switch('kind', 'worker', null); raise exception 'Null flag accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_governance_kill_switch('department', 'Nowhere', true); raise exception 'Unknown department accepted';
  exception when sqlstate 'P0002' then null; end;

  -- A kill-switch pause of an auto-paused agent is not undone by an unrelated resume.
  perform public.mc_governance_kill_switch('kind', 'worker', true);
  update public.mc_agents set status = 'active' where id = pg_temp.agent(v_owner, 'miku');
  perform public.mc_governance_kill_switch('kind', 'worker', false);
  if pg_temp.status(v_owner, 'nash') <> 'active' then raise exception 'Worker resume failed'; end if;

  -- 8. Reviews. New active agents carry a date 30 days out; an overdue one is listed, never retired.
  if exists (select 1 from public.mc_agents where owner = v_owner and status = 'active'
    and (review_due_at is null or review_due_at < now() + interval '29 days' or review_due_at > now() + interval '31 days')) then
    raise exception 'Active agents do not have a 30 day review date';
  end if;
  update public.mc_agents set review_due_at = now() - interval '3 days' where id = pg_temp.agent(v_owner, 'nash');
  v_gov := public.mc_governance();
  if not exists (select 1 from jsonb_array_elements(v_gov -> 'pendingReviews') e
    where e ->> 'slug' = 'nash' and (e ->> 'overdue')::boolean) then
    raise exception 'Overdue review is not listed';
  end if;
  if exists (select 1 from jsonb_array_elements(v_gov -> 'pendingReviews') e where e ->> 'slug' = 'miku') then
    raise exception 'A review that is not due was listed';
  end if;
  if pg_temp.status(v_owner, 'nash') <> 'active' then raise exception 'An overdue agent was retired'; end if;
  v_result := public.mc_agent_review(pg_temp.agent(v_owner, 'nash'), 'Looks right');
  if (v_result ->> 'reviewDueAt')::timestamptz < now() + interval '29 days' then raise exception 'Review did not move the date'; end if;
  select * into v_event from public.mc_agent_events
  where agent_id = pg_temp.agent(v_owner, 'nash') and event = 'reviewed';
  if not found or v_event.detail ->> 'note' <> 'Looks right' or v_event.detail ->> 'actor' <> 'owner' then
    raise exception 'Review audit row is wrong';
  end if;
  if exists (select 1 from jsonb_array_elements(public.mc_governance() -> 'pendingReviews') e where e ->> 'slug' = 'nash') then
    raise exception 'A reviewed agent is still pending';
  end if;
  begin perform public.mc_agent_review(pg_temp.agent(v_owner, 'nash'), repeat('x', 501)); raise exception 'Long note accepted';
  exception when sqlstate '22023' then null; end;
  update public.mc_agents set status = 'retired' where id = pg_temp.agent(v_owner, 'operations');
  begin perform public.mc_agent_review(pg_temp.agent(v_owner, 'operations'), null); raise exception 'Retired agent reviewed';
  exception when sqlstate 'MC409' then null; end;

  -- 9. Another owner sees and changes nothing of this one's.
  v_other := '00000000-0000-4000-a000-0000000000d1';
  insert into auth.users(id) values (v_other);
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  v_gov := public.mc_governance();
  if jsonb_array_length(v_gov -> 'violations') <> 0 or jsonb_array_length(v_gov -> 'killSwitches') <> 0
    or exists (select 1 from jsonb_array_elements(v_gov #> '{policyMatrix,agents}') e where (e ->> 'violations24h')::int > 0) then
    raise exception 'Another owner saw foreign governance data';
  end if;
  begin perform public.mc_agent_review(pg_temp.agent(v_owner, 'nash'), null); raise exception 'Another owner reviewed an agent';
  exception when sqlstate 'P0002' then null; end;
  -- Their own kill switch only touches their own agents.
  perform public.mc_governance_kill_switch('kind', 'specialist', true);
  if exists (select 1 from public.mc_agents where owner = v_owner and slug = 'sales-revenue-ops' and status <> 'active') then
    raise exception 'A kill switch crossed owners';
  end if;
  -- Their violations count only for them.
  perform set_config('request.jwt.claim.sub', '', true);
  begin perform public.mc_governance(); raise exception 'Unauthenticated governance read';
  exception when sqlstate '42501' then null; end;
  begin perform public.mc_governance_kill_switch('kind', 'worker', true); raise exception 'Unauthenticated kill switch';
  exception when sqlstate '42501' then null; end;
end
$test$;

rollback;
