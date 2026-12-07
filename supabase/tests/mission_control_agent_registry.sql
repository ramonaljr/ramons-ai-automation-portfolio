-- Run after the Mission Control migrations including 20261209000100. Test data is rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('c', 64);
  v_slugs text[];
  v_count integer;
  v_roster jsonb;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));

  -- Seed present: exactly the ten existing agents, active, with prefixed profiles.
  select array_agg(slug order by sort_order) into v_slugs from public.mc_agents where owner = v_owner;
  if v_slugs is distinct from array['nash','miku','sales-revenue-ops','delivery-client-ops','finance-back-office',
    'marketing','client-success','engineering-data','qa','operations','t-1','t-2','t-3','t-4'] then
    raise exception 'Seed roster is wrong: %', v_slugs;
  end if;
  if exists (select 1 from public.mc_agents where owner = v_owner
      and (status <> case when kind = 'task' then 'draft' else 'active' end
        or hermes_profile <> 'mc-' || slug or allow_api_fallback)) then
    raise exception 'Seed rows must be active (the task pool starts as draft), mc- prefixed and keep API fallback off';
  end if;
  if (select count(*) from public.mc_agents where owner = v_owner and kind = 'worker') <> 2
    or (select kind from public.mc_agents where owner = v_owner and slug = 'nash') <> 'worker'
    or (select kind from public.mc_agents where owner = v_owner and slug = 'miku') <> 'worker' then
    raise exception 'Nash and Miku must be worker agents';
  end if;
  if (select count(*) from public.mc_agent_events where owner = v_owner and event = 'seeded') <> 10 then
    raise exception 'Each seed needs an audit event';
  end if;

  -- Constraints: unprefixed chat profiles and unapproved tools are refused even for the table owner.
  begin
    insert into public.mc_agents(owner, slug, kind, display_name, department, hermes_profile)
    values (v_owner, 'chatbot', 'task', 'Chat', 'Ops', 'nash');
    raise exception 'An unprefixed Hermes profile was accepted';
  exception when check_violation then null; end;
  begin
    update public.mc_agents set tool_allowlist = array['send_email'] where owner = v_owner and slug = 'qa';
    raise exception 'An unapproved tool was accepted';
  exception when check_violation then null; end;

  -- Seeding is idempotent and never resurrects a retired agent.
  update public.mc_agents set status = 'retired' where owner = v_owner and slug = 'marketing';
  perform public.mc_agent_seed(v_owner);
  select count(*) into v_count from public.mc_agents where owner = v_owner;
  if v_count <> 14 or (select status from public.mc_agents where owner = v_owner and slug = 'marketing') <> 'retired' then
    raise exception 'Reseeding changed the roster';
  end if;
  update public.mc_agents set status = 'active' where owner = v_owner and slug = 'marketing';

  -- Owner roster RPC returns the roster for the session owner only.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_roster := public.mc_agent_roster();
  if jsonb_array_length(v_roster) <> 14 or v_roster -> 0 ->> 'slug' <> 'nash' then
    raise exception 'Owner roster is wrong';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.mc_agent_roster();
    raise exception 'Roster served without a session';
  exception when insufficient_privilege then null; end;

  -- Worker roster: key-authenticated, read only, no registry write path.
  v_roster := public.mc_worker_agent_roster(v_key);
  if jsonb_array_length(v_roster) <> 14 or v_roster -> 0 ? 'toolAllowlist' then
    raise exception 'Worker roster is wrong';
  end if;
  begin
    perform public.mc_worker_agent_roster(repeat('d', 64));
    raise exception 'Worker roster served to an invalid key';
  exception when insufficient_privilege then null; end;
  if has_function_privilege('anon', 'public.mc_agent_roster()', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_agent_roster(text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_agent_seed(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_agent_seed(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_agent_department(uuid,text)', 'EXECUTE') then
    raise exception 'Registry function privileges are wrong';
  end if;
  if has_table_privilege('anon', 'public.mc_agents', 'SELECT')
    or has_table_privilege('anon', 'public.mc_agent_events', 'SELECT')
    or has_table_privilege('authenticated', 'public.mc_agents', 'INSERT')
    or has_table_privilege('authenticated', 'public.mc_agents', 'UPDATE')
    or has_table_privilege('authenticated', 'public.mc_agents', 'DELETE')
    or has_table_privilege('authenticated', 'public.mc_agent_events', 'INSERT') then
    raise exception 'Registry tables expose a write or anonymous read path';
  end if;

  -- Registry-driven assignee validation (unknown and paused agents) is exercised in the last block.
end;
$test$;

-- RLS: an owner sees only their own roster and audit events; the anon role sees nothing.
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_n integer;
begin
  insert into auth.users(id) values (v_owner), (v_other);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  set local role authenticated;
  select count(*) into v_n from public.mc_agents;
  if v_n <> 14 then raise exception 'Owner should see exactly their fourteen agents, saw %', v_n; end if;
  select count(*) into v_n from public.mc_agent_events;
  if v_n <> 14 then raise exception 'Owner should see exactly their fourteen events, saw %', v_n; end if;
  begin
    update public.mc_agents set status = 'retired';
    raise exception 'Owner session updated the registry directly';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.mc_agents(owner, slug, kind, display_name, department, hermes_profile)
    values (v_owner, 'extra', 'task', 'Extra', 'Ops', 'mc-extra');
    raise exception 'Owner session inserted into the registry directly';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  set local role authenticated;
  select count(*) into v_n from public.mc_agents where owner = v_owner;
  if v_n <> 0 then raise exception 'Another owner read this roster'; end if;
  reset role;

  set local role anon;
  begin
    perform count(*) from public.mc_agents;
    raise exception 'Anon read the registry';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.mc_agents(owner, slug, kind, display_name, department, hermes_profile)
    values (v_owner, 'extra', 'task', 'Extra', 'Ops', 'mc-extra');
    raise exception 'Anon (the worker credential role) wrote the registry';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$test$;

-- Behaviour: department, swarm, reassign and lease read the registry.
do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('e', 64);
  v_all jsonb := '{"nash":"ready","miku":"ready","sales-revenue-ops":"ready","delivery-client-ops":"ready",
    "finance-back-office":"ready","marketing":"ready","qa":"ready","engineering-data":"ready",
    "client-success":"ready","operations":"ready"}';
  v_mission uuid;
  v_assignment uuid;
  v_lease jsonb;
  v_agent uuid;
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key, 'UTF8')));
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  v_mission := (public.mc_mission_apply(jsonb_build_object('action','create','requestId', gen_random_uuid(),
    'template', 'lead_review', 'sourceContext', 'Approved fictional evidence')) #>> '{missions,0,id}')::uuid;
  select id into v_assignment from public.mc_assignments where mission_id = v_mission and step_key = 'qualification';
  select agent_id into v_agent from public.mc_assignments where id = v_assignment;
  if v_agent is distinct from (select id from public.mc_agents where owner = v_owner and slug = 'sales-revenue-ops') then
    raise exception 'New assignment was not stamped with its agent_id';
  end if;

  -- An unknown diagnostics key is refused.
  begin
    perform public.mc_worker_lease(v_key, v_all || '{"ghost":"ready"}'::jsonb, false);
    raise exception 'Lease accepted an agent that is not in the registry';
  exception when invalid_parameter_value then null; end;

  -- A paused agent is not leased even when the worker reports it ready.
  update public.mc_agents set status = 'paused' where owner = v_owner and slug = 'sales-revenue-ops';
  if public.mc_worker_lease(v_key, v_all, false) is not null then
    raise exception 'A paused agent was leased';
  end if;

  -- Reactivated, the same call leases it, and the attempt carries the agent id.
  update public.mc_agents set status = 'active' where owner = v_owner and slug = 'sales-revenue-ops';
  v_lease := public.mc_worker_lease(v_key, v_all, false);
  if v_lease ->> 'profile' <> 'sales-revenue-ops' then raise exception 'Active agent was not leased'; end if;
  if (select agent_id from public.mc_hermes_attempts where id = (v_lease ->> 'attemptId')::uuid) is distinct from v_agent then
    raise exception 'Attempt was not stamped with its agent_id';
  end if;

  -- An agent that is not in the status map is not leased; 'unconfigured' is an accepted diagnostic.
  perform public.mc_worker_lease(v_key, v_all || '{"qa":"unconfigured"}'::jsonb, false);

  -- Department validation reads the registry: a retired agent cannot be named, an unknown one never could.
  update public.mc_agents set status = 'retired' where owner = v_owner and slug = 'marketing';
  begin
    perform public.mc_library_apply('{"action":"create","kind":"sop","title":"Team SOP","content":"Check twice.","departments":["marketing"]}');
    raise exception 'A retired agent was accepted as a department';
  exception when invalid_parameter_value then null; end;
  perform public.mc_library_apply('{"action":"create","kind":"sop","title":"Team SOP","content":"Check twice.","departments":["qa"]}');
  begin
    perform public.mc_library_apply('{"action":"create","kind":"sop","title":"Ghost SOP","content":"Check twice.","departments":["ghost"]}');
    raise exception 'An unknown agent was accepted as a department';
  exception when invalid_parameter_value then null; end;

  if public.mc_plan_department('qa') <> 'Quality Assurance' or public.mc_plan_department('nash') is not null
    or public.mc_plan_department('marketing') is not null then
    raise exception 'Plan departments do not follow the registry';
  end if;

  -- The runtime snapshot lists the roster from the registry (retired agents drop out).
  if (select count(*) from jsonb_array_elements(public.mc_hermes_runtime_snapshot() -> 'profiles')) <> 13 then
    raise exception 'Snapshot does not follow the registry';
  end if;
end;
$test$;

rollback;
