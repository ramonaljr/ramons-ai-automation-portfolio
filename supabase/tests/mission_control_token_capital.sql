-- Run after the Mission Control migrations including 20261209000500. Test data is rolled back.
begin;

-- A fresh owner with a worker key and two ready assignments: qualification of one lead review for
-- sales-revenue-ops, and qualification of another reassigned to marketing.
create function pg_temp.mk_case(p_key text) returns jsonb language plpgsql as $$
declare
  v_owner uuid := gen_random_uuid();
  v_a uuid;
  v_b uuid;
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest, max_concurrent)
  values (v_owner, sha256(convert_to(p_key, 'UTF8')), 3);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_a := (public.mc_mission_apply(jsonb_build_object('action','create','requestId', gen_random_uuid(),
    'template', 'lead_review', 'sourceContext', 'Approved fictional evidence')) #>> '{missions,0,id}')::uuid;
  v_b := (public.mc_mission_apply(jsonb_build_object('action','create','requestId', gen_random_uuid(),
    'template', 'lead_review', 'sourceContext', 'Approved fictional evidence')) #>> '{missions,0,id}')::uuid;
  update public.mc_assignments set assignee = 'marketing' where mission_id = v_b and step_key = 'qualification';
  return jsonb_build_object('owner', v_owner,
    'sales', (select id from public.mc_agents where owner = v_owner and slug = 'sales-revenue-ops'),
    'marketing', (select id from public.mc_agents where owner = v_owner and slug = 'marketing'),
    'salesAssignment', (select id from public.mc_assignments where mission_id = v_a and step_key = 'qualification'),
    'marketingAssignment', (select id from public.mc_assignments where mission_id = v_b and step_key = 'qualification'),
    'spare', (select id from public.mc_assignments where mission_id = v_a and step_key <> 'qualification' order by position limit 1));
end $$;

-- A settled attempt for an agent. p_finished defaults to now; usage may be null.
create function pg_temp.settled(p_assignment uuid, p_version integer, p_profile text, p_usage jsonb,
  p_finished timestamptz default clock_timestamp(), p_billing text default null, p_run text default 'run_settled')
returns void language sql as $$
  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, run_id,
    usage, started_at, finished_at, billing_source)
  values (p_assignment, p_version, p_profile, p_finished, 'submitted', p_run, p_usage, p_finished, p_finished, p_billing)
$$;

do $test$
declare
  v_all constant jsonb := '{"nash":"ready","miku":"ready","sales-revenue-ops":"ready","delivery-client-ops":"ready",
    "finance-back-office":"ready","marketing":"ready","qa":"ready","engineering-data":"ready",
    "client-success":"ready","operations":"ready"}';
  v_key text := repeat('a', 64);
  v_c jsonb;
  v_owner uuid;
  v_lease jsonb;
  v_cap jsonb;
  v_agent jsonb;
  v_midnight timestamptz := date_trunc('day', now(), 'UTC');
begin
  -- Grants: the owner reads and saves capital; the worker credential reports billing; nobody else.
  if has_function_privilege('anon', 'public.mc_agent_capital(integer)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_agent_capital_save(uuid,jsonb)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_agent_capital(integer)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_agent_capital_save(uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_worker_record_billing(text,uuid,text)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_record_billing(text,uuid,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_agent_capital_state(uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.mc_agent_usage_daily', 'SELECT') then
    raise exception 'Capital privileges are wrong';
  end if;

  -- 1. Budget crossing stops only that agent. Sales has a 1,000 token budget and has used 1,500.
  v_c := pg_temp.mk_case(v_key);
  v_owner := (v_c ->> 'owner')::uuid;
  update public.mc_agents set daily_token_budget = 1000 where id = (v_c ->> 'sales')::uuid;
  perform pg_temp.settled((v_c ->> 'spare')::uuid, 901, 'sales-revenue-ops', '{"total_tokens":1500}');

  v_lease := public.mc_worker_lease(v_key, v_all, false);
  if v_lease ->> 'profile' is distinct from 'marketing' then
    raise exception 'Expected marketing to continue while sales is over budget, got %', v_lease ->> 'profile';
  end if;
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'sales-revenue-ops') <> 'budget_reached' then
    raise exception 'Sales is not reported as over budget';
  end if;
  update public.mc_hermes_attempts set status = 'submitted', run_id = 'run_m', usage = '{"total_tokens":10}', finished_at = clock_timestamp()
  where id = (v_lease ->> 'attemptId')::uuid;
  if public.mc_worker_lease(v_key, v_all, false) is not null then raise exception 'An over-budget agent was leased'; end if;

  -- The dashboard read matches, and one owner never sees another owner's agents.
  v_cap := public.mc_agent_capital(14);
  select e into v_agent from jsonb_array_elements(v_cap -> 'agents') e where e ->> 'slug' = 'sales-revenue-ops';
  if v_agent -> 'today' ->> 'tokens' <> '1500' or v_agent ->> 'blockedReason' <> 'budget_reached'
    or jsonb_array_length(v_agent -> 'series') <> 14 or (v_agent ->> 'monthTokens')::numeric < 1500 then
    raise exception 'Capital read is wrong: %', v_agent;
  end if;
  if (select (e -> 'today' ->> 'tokens')::numeric from jsonb_array_elements(v_cap -> 'agents') e where e ->> 'slug' = 'marketing') <> 10 then
    raise exception 'Marketing usage is wrong';
  end if;

  -- Raising the budget through the owner RPC releases the agent.
  v_agent := public.mc_agent_capital_save((v_c ->> 'sales')::uuid, '{"dailyTokenBudget":5000}');
  if v_agent ->> 'dailyTokenBudget' <> '5000' or v_agent ->> 'allowApiFallback' <> 'false' then raise exception 'Budget save failed'; end if;
  if public.mc_worker_lease(v_key, v_all, false) ->> 'profile' is distinct from 'sales-revenue-ops' then
    raise exception 'Sales was not released after its budget was raised';
  end if;
  begin perform public.mc_agent_capital_save((v_c ->> 'sales')::uuid, '{"dailyTokenBudget":0}'); raise exception 'Zero budget accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.mc_agent_capital_save((v_c ->> 'sales')::uuid, '{"role":"x"}'); raise exception 'Unknown key accepted';
  exception when sqlstate '22023' then null; end;
  insert into auth.users(id) values ('00000000-0000-4000-a000-0000000000c1');
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-0000000000c1', true);
  begin perform public.mc_agent_capital_save((v_c ->> 'sales')::uuid, '{"dailyTokenBudget":9}'); raise exception 'Another owner saved capital';
  exception when sqlstate 'P0002' then null; end;
  if jsonb_array_length(public.mc_agent_capital(14) -> 'agents')
      <> (select count(*) from public.mc_agents where owner = '00000000-0000-4000-a000-0000000000c1')
    or exists (select 1 from jsonb_array_elements(public.mc_agent_capital(14) -> 'agents') e where (e -> 'today' ->> 'tokens')::numeric > 0) then
    raise exception 'Another owner saw foreign usage';
  end if;

  -- 2. Settled usage that was never reported pauses only that agent (and only when a budget is set).
  v_key := repeat('b', 64);
  v_c := pg_temp.mk_case(v_key);
  v_owner := (v_c ->> 'owner')::uuid;
  perform pg_temp.settled((v_c ->> 'spare')::uuid, 902, 'sales-revenue-ops', null);
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'sales-revenue-ops') is not null then
    raise exception 'Missing usage paused an agent that has no budget';
  end if;
  update public.mc_agents set daily_token_budget = 100000 where id = (v_c ->> 'sales')::uuid;
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'sales-revenue-ops') <> 'usage_unknown' then
    raise exception 'Missing usage did not pause the agent';
  end if;
  if public.mc_worker_lease(v_key, v_all, false) ->> 'profile' is distinct from 'marketing' then
    raise exception 'Marketing was held by sales missing usage';
  end if;
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'marketing') is not null then
    raise exception 'Another agent inherited the pause';
  end if;
  -- A USD budget with no cost reported is the same: unknown, not zero.
  update public.mc_agents set daily_token_budget = null, daily_cost_budget_usd = 1 where id = (v_c ->> 'sales')::uuid;
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'sales-revenue-ops') <> 'usage_unknown' then
    raise exception 'Missing cost did not pause the agent with a USD budget';
  end if;

  -- 3. The day is UTC. 23:59:59 yesterday is not today; exactly midnight is.
  v_key := repeat('c', 64);
  v_c := pg_temp.mk_case(v_key);
  v_owner := (v_c ->> 'owner')::uuid;
  update public.mc_agents set daily_token_budget = 1000 where id = (v_c ->> 'sales')::uuid;
  perform pg_temp.settled((v_c ->> 'spare')::uuid, 903, 'sales-revenue-ops', '{"total_tokens":9000}', v_midnight - interval '1 second');
  perform pg_temp.settled((v_c ->> 'spare')::uuid, 904, 'sales-revenue-ops', null, v_midnight - interval '1 second', null, 'run_old');
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'sales-revenue-ops') is not null then
    raise exception 'Yesterday UTC usage counted against today';
  end if;
  perform pg_temp.settled((v_c ->> 'spare')::uuid, 905, 'sales-revenue-ops', '{"input_tokens":600,"output_tokens":600}', v_midnight, null, 'run_new');
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'sales-revenue-ops') <> 'budget_reached' then
    raise exception 'Usage at exactly 00:00 UTC did not count (input + output)';
  end if;
  if (select tokens_total from public.mc_hermes_attempts where run_id = 'run_new') <> 1200 then
    raise exception 'tokens_total did not derive from input and output';
  end if;
  -- The view groups by that same UTC day.
  if not exists (select 1 from public.mc_agent_usage_daily where agent_id = (v_c ->> 'sales')::uuid
    and day = (v_midnight at time zone 'utc')::date and tokens = 1200)
    or not exists (select 1 from public.mc_agent_usage_daily where agent_id = (v_c ->> 'sales')::uuid
    and day = (v_midnight at time zone 'utc')::date - 1 and tokens = 9000) then
    raise exception 'Daily usage view does not follow the UTC day';
  end if;

  -- 4. Fallback breaker. allow_api_fallback defaults to false and a metered source is refused.
  v_key := repeat('d', 64);
  v_c := pg_temp.mk_case(v_key);
  v_owner := (v_c ->> 'owner')::uuid;
  if exists (select 1 from public.mc_agents where owner = v_owner and allow_api_fallback) then
    raise exception 'An agent allows the API fallback by default';
  end if;
  v_lease := public.mc_worker_lease(v_key, v_all || '{"marketing":"unavailable"}', false);
  if v_lease ->> 'profile' is distinct from 'sales-revenue-ops' then raise exception 'Test setup: sales not leased'; end if;
  if public.mc_worker_record_billing(v_key, (v_lease ->> 'attemptId')::uuid, 'openai_api') then
    raise exception 'A metered source was accepted for an agent without the fallback';
  end if;
  if (select billing_source from public.mc_hermes_attempts where id = (v_lease ->> 'attemptId')::uuid) <> 'openai_api' then
    raise exception 'The refused billing source was not recorded';
  end if;
  if public.mc_worker_record_billing(v_key, (v_lease ->> 'attemptId')::uuid, 'chatgpt_login') then
    raise exception 'A billing source was rewritten after it was recorded';
  end if;
  -- A refused attempt never ran, so it does not trip the breaker; an executed metered run does.
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'sales-revenue-ops') is not null then
    raise exception 'A refused, never-run attempt tripped the breaker';
  end if;
  update public.mc_hermes_attempts set status = 'blocked', finished_at = clock_timestamp() where id = (v_lease ->> 'attemptId')::uuid;
  update public.mc_assignments set status = 'blocked' where id = (v_c ->> 'salesAssignment')::uuid;
  perform pg_temp.settled((v_c ->> 'spare')::uuid, 906, 'sales-revenue-ops', '{"total_tokens":50}', clock_timestamp(), 'openai_api', 'run_metered');
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'sales-revenue-ops') <> 'fallback_blocked' then
    raise exception 'A metered run did not trip the breaker';
  end if;
  update public.mc_assignments set status = 'ready' where id = (v_c ->> 'salesAssignment')::uuid;
  if public.mc_worker_lease(v_key, v_all, false) ->> 'profile' is distinct from 'marketing' then
    raise exception 'The breaker did not stop only the metered agent';
  end if;
  v_agent := (select e from jsonb_array_elements(public.mc_agent_capital(14) -> 'agents') e where e ->> 'slug' = 'sales-revenue-ops');
  if v_agent ->> 'blockedReason' <> 'fallback_blocked' or v_agent -> 'today' ->> 'meteredRuns' <> '1' then
    raise exception 'Capital read missed the fallback flag: %', v_agent;
  end if;

  -- Allowing the fallback is an explicit owner act and clears the breaker; the source is then accepted.
  perform public.mc_agent_capital_save((v_c ->> 'sales')::uuid, '{"allowApiFallback":true}');
  if (select blocked_reason from public.mc_agent_capital_state(v_owner) where slug = 'sales-revenue-ops') is not null then
    raise exception 'Allowing the fallback did not clear the breaker';
  end if;
  if not exists (select 1 from public.mc_agent_events where agent_id = (v_c ->> 'sales')::uuid and event = 'capital_changed') then
    raise exception 'Capital change was not audited';
  end if;
end;
$test$;

rollback;
