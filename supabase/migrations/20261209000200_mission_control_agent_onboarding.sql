-- Mission Control Phase 7, slice S3: onboarding a new agent.
--
-- Drafts are created and edited by the owner session only (mc_agent_save). Every instruction text is
-- kept as an append-only version. The worker credential can do exactly one new thing: report the
-- result of a per-agent --check run (mc_worker_agent_check). It never changes status, policy,
-- allowlist or budget. An agent leaves onboarding for active only through mc_agent_activate, which
-- needs a passing check that is fresh (reported within 24 hours) and was run against the current
-- configuration (no edit since). Provisioning itself stays an owner-run generated script; nothing
-- here reaches the Hermes host.
--
-- Not applied to any live database by this change.

-- 1. Configuration version: bumped on every owner edit, echoed back by the worker in its check so a
--    check can only ever vouch for the configuration it actually inspected.
alter table public.mc_agents add column config_version integer not null default 1 check (config_version >= 1);

-- 2. Instruction versions (the SOUL.md text, without the safety footer the pack adds). Append-only:
--    owner read, no write grant, rows are created by mc_agent_save only.
create table public.mc_agent_instructions (
  id bigint generated always as identity primary key,
  agent_id uuid not null references public.mc_agents (id) on delete cascade,
  owner uuid not null references auth.users (id) on delete cascade,
  version integer not null check (version >= 1),
  content text not null check (pg_catalog.char_length(content) between 20 and 8000),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  unique (agent_id, version)
);

alter table public.mc_agent_instructions enable row level security;
revoke all on public.mc_agent_instructions from public, anon, authenticated;
grant select on public.mc_agent_instructions to authenticated;
create policy mc_agent_instructions_owner_read on public.mc_agent_instructions
  for select to authenticated using (owner = (select auth.uid()));

-- 3. Create a draft or edit one. Owner session only. A command with no agentId creates a draft
--    (profile mc-<slug>, status draft); with an agentId it edits a draft or onboarding agent and
--    makes any earlier check stale. tool_policy is derived: no tools is inference_only, any of the
--    ten approved tools is read_safe_write (they are all served by the one MCP toolset).
create function public.mc_agent_save(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_approved constant text[] := array[
    'crm_lookup', 'drive_search', 'drive_read', 'clickup_task_read', 'sheet_read', 'web_fetch',
    'gmail_create_draft', 'sandbox_sheet_append', 'sandbox_doc_create', 'clickup_comment'];
  v_keys constant text[] := array[
    'agentId', 'slug', 'displayName', 'department', 'instructions', 'toolAllowlist', 'modelTier',
    'dailyTokenBudget', 'dailyCostBudgetUsd', 'expectedStatus'];
  v_old public.mc_agents;
  v_agent public.mc_agents;
  v_id uuid;
  v_slug text;
  v_name text;
  v_dept text;
  v_instr text;
  v_tools text[];
  v_tier text;
  v_tokens bigint;
  v_cost numeric;
  v_policy text;
  v_changed text[] := '{}'::text[];
  v_version integer;
  v_raw text;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_command is null or pg_catalog.jsonb_typeof(p_command) <> 'object' then
    raise exception 'Invalid agent command' using errcode = '22023';
  end if;
  if exists (select 1 from pg_catalog.jsonb_object_keys(p_command) k where k <> all (v_keys)) then
    raise exception 'Invalid agent command' using errcode = '22023';
  end if;

  if p_command ? 'agentId' then
    begin
      v_id := (p_command ->> 'agentId')::uuid;
    exception when others then
      raise exception 'Invalid agent command' using errcode = '22023';
    end;
  end if;

  -- Parse each field that was supplied. Absent keys mean "leave as is" when editing.
  if p_command ? 'displayName' then
    v_name := pg_catalog.btrim(p_command ->> 'displayName');
    if v_name is null or pg_catalog.char_length(v_name) not between 1 and 80 or v_name ~ '[\x01-\x1f\x7f]' then
      raise exception 'Name must be 1 to 80 characters' using errcode = '22023';
    end if;
  end if;
  if p_command ? 'department' then
    v_dept := pg_catalog.btrim(p_command ->> 'department');
    if v_dept is null or pg_catalog.char_length(v_dept) not between 1 and 80 or v_dept ~ '[\x01-\x1f\x7f]' then
      raise exception 'Department must be 1 to 80 characters' using errcode = '22023';
    end if;
  end if;
  if p_command ? 'instructions' then
    v_instr := pg_catalog.btrim(p_command ->> 'instructions');
    if v_instr is null or pg_catalog.char_length(v_instr) not between 20 and 8000
      or v_instr ~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]' then
      raise exception 'Instructions must be 20 to 8000 characters of plain text' using errcode = '22023';
    end if;
  end if;
  if p_command ? 'toolAllowlist' then
    if pg_catalog.jsonb_typeof(p_command -> 'toolAllowlist') <> 'array'
      or exists (select 1 from pg_catalog.jsonb_array_elements(p_command -> 'toolAllowlist') e
                 where pg_catalog.jsonb_typeof(e) <> 'string') then
      raise exception 'Tools must be a list of tool names' using errcode = '22023';
    end if;
    select coalesce(pg_catalog.array_agg(distinct t order by t), '{}'::text[]) into v_tools
    from pg_catalog.jsonb_array_elements_text(p_command -> 'toolAllowlist') t;
    if not (v_tools <@ v_approved) then
      raise exception 'Choose tools from the approved list only' using errcode = '22023';
    end if;
  end if;
  if p_command ? 'modelTier' then
    v_tier := p_command ->> 'modelTier';
    if v_tier is null or v_tier not in ('fast', 'reasoning') then
      raise exception 'Model tier must be fast or reasoning' using errcode = '22023';
    end if;
  end if;
  if p_command ? 'dailyTokenBudget' and pg_catalog.jsonb_typeof(p_command -> 'dailyTokenBudget') <> 'null' then
    v_raw := p_command ->> 'dailyTokenBudget';
    if pg_catalog.jsonb_typeof(p_command -> 'dailyTokenBudget') <> 'number' or v_raw !~ '^[0-9]{1,15}$' or v_raw::bigint < 1 then
      raise exception 'Token budget must be a whole number above zero' using errcode = '22023';
    end if;
    v_tokens := v_raw::bigint;
  end if;
  if p_command ? 'dailyCostBudgetUsd' and pg_catalog.jsonb_typeof(p_command -> 'dailyCostBudgetUsd') <> 'null' then
    v_raw := p_command ->> 'dailyCostBudgetUsd';
    if pg_catalog.jsonb_typeof(p_command -> 'dailyCostBudgetUsd') <> 'number'
      or v_raw !~ '^[0-9]{1,6}(\.[0-9]{1,4})?$' or v_raw::numeric <= 0 then
      raise exception 'Cost budget must be an amount above zero' using errcode = '22023';
    end if;
    v_cost := v_raw::numeric;
  end if;

  if v_id is null then
    -- Create a draft. Name, department, instructions and a slug are all required.
    v_slug := p_command ->> 'slug';
    if v_slug is null or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or pg_catalog.char_length(v_slug) > 40 then
      raise exception 'Slug must be lowercase letters, digits and hyphens, up to 40 characters' using errcode = '22023';
    end if;
    if v_slug in ('default', 'nash') then
      raise exception 'That slug is reserved' using errcode = '22023';
    end if;
    if v_name is null or v_dept is null or v_instr is null then
      raise exception 'Name, department and instructions are required' using errcode = '22023';
    end if;
    v_tools := coalesce(v_tools, '{}'::text[]);
    v_policy := case when pg_catalog.cardinality(v_tools) = 0 then 'inference_only' else 'read_safe_write' end;

    -- The seed only runs for an owner with no rows, so it must run before the first draft exists.
    perform public.mc_agent_seed(v_owner);
    if (select pg_catalog.count(*) from public.mc_agents g where g.owner = v_owner) >= 50 then
      raise exception 'The roster is full' using errcode = 'MC409';
    end if;

    begin
      insert into public.mc_agents (owner, slug, kind, display_name, department, hermes_profile, model_tier,
        tool_policy, tool_allowlist, daily_token_budget, daily_cost_budget_usd, status, sort_order)
      values (v_owner, v_slug, 'specialist', v_name, v_dept, 'mc-' || v_slug, coalesce(v_tier, 'reasoning'),
        v_policy, v_tools, v_tokens, v_cost, 'draft',
        (select coalesce(pg_catalog.max(g.sort_order), 100) + 10 from public.mc_agents g where g.owner = v_owner))
      returning * into v_agent;
    exception when unique_violation then
      raise exception 'That slug is already used. Retired agents keep their slug.' using errcode = 'MC409';
    end;

    insert into public.mc_agent_instructions (agent_id, owner, version, content)
    values (v_agent.id, v_owner, 1, v_instr);
    insert into public.mc_agent_events (agent_id, owner, event, from_status, to_status, detail)
    values (v_agent.id, v_owner, 'draft_created', null, 'draft', pg_catalog.jsonb_build_object('instructionVersion', 1));
    v_version := 1;
    v_changed := array['created'];
  else
    -- Edit a draft or an agent in onboarding. The slug and profile never change.
    select g.* into v_old from public.mc_agents g where g.id = v_id and g.owner = v_owner for update;
    if not found then raise exception 'Agent not found' using errcode = 'P0002'; end if;
    if p_command ? 'slug' and p_command ->> 'slug' is distinct from v_old.slug then
      raise exception 'The slug cannot change' using errcode = '22023';
    end if;
    if p_command ? 'expectedStatus' and p_command ->> 'expectedStatus' is distinct from v_old.status then
      raise exception 'This agent changed. Refresh before saving.' using errcode = 'MC409';
    end if;
    if v_old.status not in ('draft', 'onboarding') then
      raise exception 'Only a draft or an agent in onboarding can be edited' using errcode = 'MC409';
    end if;

    if v_name is not null and v_name is distinct from v_old.display_name then v_changed := pg_catalog.array_append(v_changed, 'displayName'::text); end if;
    if v_dept is not null and v_dept is distinct from v_old.department then v_changed := pg_catalog.array_append(v_changed, 'department'::text); end if;
    if v_tier is not null and v_tier is distinct from v_old.model_tier then v_changed := pg_catalog.array_append(v_changed, 'modelTier'::text); end if;
    if v_tools is not null and v_tools is distinct from v_old.tool_allowlist then v_changed := pg_catalog.array_append(v_changed, 'toolAllowlist'::text); end if;
    if p_command ? 'dailyTokenBudget' and v_tokens is distinct from v_old.daily_token_budget then
      v_changed := pg_catalog.array_append(v_changed, 'dailyTokenBudget'::text);
    end if;
    if p_command ? 'dailyCostBudgetUsd' and v_cost is distinct from v_old.daily_cost_budget_usd then
      v_changed := pg_catalog.array_append(v_changed, 'dailyCostBudgetUsd'::text);
    end if;

    select pg_catalog.max(i.version) into v_version from public.mc_agent_instructions i where i.agent_id = v_old.id;
    if v_instr is not null and v_instr is distinct from
      (select i.content from public.mc_agent_instructions i where i.agent_id = v_old.id and i.version = v_version) then
      v_version := coalesce(v_version, 0) + 1;
      insert into public.mc_agent_instructions (agent_id, owner, version, content)
      values (v_old.id, v_owner, v_version, v_instr);
      v_changed := pg_catalog.array_append(v_changed, 'instructions'::text);
    end if;

    v_tools := coalesce(v_tools, v_old.tool_allowlist);
    v_policy := case when pg_catalog.cardinality(v_tools) = 0 then 'inference_only' else 'read_safe_write' end;

    if pg_catalog.cardinality(v_changed) > 0 then
      update public.mc_agents set
        display_name = coalesce(v_name, display_name),
        department = coalesce(v_dept, department),
        model_tier = coalesce(v_tier, model_tier),
        tool_allowlist = v_tools,
        tool_policy = v_policy,
        daily_token_budget = case when p_command ? 'dailyTokenBudget' then v_tokens else daily_token_budget end,
        daily_cost_budget_usd = case when p_command ? 'dailyCostBudgetUsd' then v_cost else daily_cost_budget_usd end,
        config_version = config_version + 1,
        updated_at = pg_catalog.clock_timestamp()
      where id = v_old.id returning * into v_agent;

      insert into public.mc_agent_events (agent_id, owner, event, from_status, to_status, detail)
      values (v_agent.id, v_owner, 'config_edit', v_agent.status, v_agent.status,
        pg_catalog.jsonb_build_object('fields', pg_catalog.to_jsonb(v_changed), 'instructionVersion', v_version));
    else
      v_agent := v_old;
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'id', v_agent.id, 'slug', v_agent.slug, 'displayName', v_agent.display_name, 'department', v_agent.department,
    'hermesProfile', v_agent.hermes_profile, 'status', v_agent.status, 'toolPolicy', v_agent.tool_policy,
    'toolAllowlist', v_agent.tool_allowlist, 'modelTier', v_agent.model_tier,
    'configVersion', v_agent.config_version, 'instructionVersion', v_version, 'changed', pg_catalog.to_jsonb(v_changed));
end;
$$;

-- 4. Everything the provisioning pack is generated from, for one draft or onboarding agent.
create function public.mc_agent_pack_source(p_agent uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_agent public.mc_agents;
  v_instr public.mc_agent_instructions;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  select g.* into v_agent from public.mc_agents g where g.id = p_agent and g.owner = v_owner;
  if not found then raise exception 'Agent not found' using errcode = 'P0002'; end if;
  if v_agent.status not in ('draft', 'onboarding') then
    raise exception 'A provisioning pack is only available for a draft or an agent in onboarding' using errcode = 'MC409';
  end if;
  select i.* into v_instr from public.mc_agent_instructions i where i.agent_id = v_agent.id order by i.version desc limit 1;
  if not found then raise exception 'This agent has no instructions yet' using errcode = 'MC409'; end if;

  return pg_catalog.jsonb_build_object(
    'agent', pg_catalog.jsonb_build_object(
      'id', v_agent.id, 'slug', v_agent.slug, 'displayName', v_agent.display_name, 'department', v_agent.department,
      'hermesProfile', v_agent.hermes_profile, 'status', v_agent.status, 'modelTier', v_agent.model_tier,
      'toolPolicy', v_agent.tool_policy, 'toolAllowlist', v_agent.tool_allowlist,
      'dailyTokenBudget', v_agent.daily_token_budget, 'dailyCostBudgetUsd', v_agent.daily_cost_budget_usd,
      'configVersion', v_agent.config_version),
    'instructions', v_instr.content,
    'instructionVersion', v_instr.version);
end;
$$;

-- 5. The worker reports one agent's --check result. It can record and nothing else. The database
--    computes "passed" itself from the four booleans and the row; the worker's own verdict is not
--    trusted, and a result for an older configuration version never passes.
create function public.mc_worker_agent_check(p_key text, p_agent text, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_agent public.mc_agents;
  v_keys constant text[] := array['reachable', 'toolsetsOk', 'toolPolicyOk', 'allowlistMatches'];
  v_key text;
  v_model text;
  v_version integer;
  v_stale boolean;
  v_consistent boolean;
  v_passed boolean;
  v_result jsonb;
  v_previous boolean;
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;
  if p_agent is null or p_agent !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or p_result is null
    or pg_catalog.jsonb_typeof(p_result) <> 'object' or pg_catalog.pg_column_size(p_result) > 2000 then
    raise exception 'Invalid check result' using errcode = '22023';
  end if;
  foreach v_key in array v_keys loop
    if pg_catalog.jsonb_typeof(p_result -> v_key) is distinct from 'boolean' then
      raise exception 'Invalid check result' using errcode = '22023';
    end if;
  end loop;
  v_model := case when pg_catalog.jsonb_typeof(p_result -> 'model') = 'string' then p_result ->> 'model' end;
  if v_model is not null and (pg_catalog.char_length(v_model) > 120 or v_model !~ '^[A-Za-z0-9_.:/-]+$') then
    v_model := null;
  end if;
  if pg_catalog.jsonb_typeof(p_result -> 'configVersion') = 'number' and (p_result ->> 'configVersion') ~ '^[0-9]{1,9}$' then
    v_version := (p_result ->> 'configVersion')::integer;
  end if;

  select g.* into v_agent from public.mc_agents g
  where g.owner = v_owner and g.slug = p_agent for update;
  if not found or v_agent.status not in ('onboarding', 'active', 'paused') then
    return pg_catalog.jsonb_build_object('recorded', false);
  end if;

  v_stale := v_version is distinct from v_agent.config_version;
  -- The policy and the allowlist must agree: no tools means inference_only, any tool read_safe_write.
  v_consistent := (v_agent.tool_policy = 'inference_only' and pg_catalog.cardinality(v_agent.tool_allowlist) = 0)
    or (v_agent.tool_policy = 'read_only_tools' and pg_catalog.cardinality(v_agent.tool_allowlist) = 0)
    or (v_agent.tool_policy = 'read_safe_write' and pg_catalog.cardinality(v_agent.tool_allowlist) > 0);
  v_passed := not v_stale and v_consistent
    and (p_result ->> 'reachable')::boolean and (p_result ->> 'toolsetsOk')::boolean
    and (p_result ->> 'toolPolicyOk')::boolean and (p_result ->> 'allowlistMatches')::boolean;

  v_result := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'reachable', (p_result ->> 'reachable')::boolean,
    'toolsetsOk', (p_result ->> 'toolsetsOk')::boolean,
    'toolPolicyOk', (p_result ->> 'toolPolicyOk')::boolean,
    'allowlistMatches', (p_result ->> 'allowlistMatches')::boolean,
    'model', v_model,
    'configVersion', v_version,
    'stale', case when v_stale then true end,
    'passed', v_passed,
    'reportedAt', pg_catalog.clock_timestamp()));

  v_previous := (v_agent.check_result ->> 'passed')::boolean;
  update public.mc_agents set check_result = v_result where id = v_agent.id;

  -- One audit row per change of outcome, so a worker that reports every minute cannot flood the log.
  if v_previous is distinct from v_passed then
    insert into public.mc_agent_events (agent_id, owner, event, from_status, to_status, detail)
    values (v_agent.id, v_owner, case when v_passed then 'check_passed' else 'check_failed' end,
      v_agent.status, v_agent.status, pg_catalog.jsonb_build_object('configVersion', v_version, 'stale', v_stale));
  end if;

  return pg_catalog.jsonb_build_object('recorded', true, 'passed', v_passed);
end;
$$;

-- 6. Activate. The only road from onboarding to active: a passing check, reported within the last 24
--    hours, for the configuration as it is now, with a policy that matches the allowlist.
create function public.mc_agent_activate(p_agent uuid, p_expected_status text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_agent public.mc_agents;
  v_reported timestamptz;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_agent is null then raise exception 'Invalid agent' using errcode = '22023'; end if;

  select g.* into v_agent from public.mc_agents g where g.id = p_agent and g.owner = v_owner for update;
  if not found then raise exception 'Agent not found' using errcode = 'P0002'; end if;
  if p_expected_status is not null and p_expected_status <> v_agent.status then
    raise exception 'This agent changed. Refresh before saving.' using errcode = 'MC409';
  end if;
  if v_agent.status <> 'onboarding' then
    raise exception 'Only an agent in onboarding can be activated here' using errcode = 'MC409';
  end if;
  if v_agent.check_result is null then
    raise exception 'Run the check on the Hermes host and report it before activating.' using errcode = 'MC409';
  end if;
  begin
    v_reported := (v_agent.check_result ->> 'reportedAt')::timestamptz;
  exception when others then
    v_reported := null;
  end;
  if v_reported is null or v_reported < pg_catalog.clock_timestamp() - interval '24 hours' then
    raise exception 'The last check is older than 24 hours. Run the check again.' using errcode = 'MC409';
  end if;
  if (v_agent.check_result ->> 'configVersion') is distinct from v_agent.config_version::text then
    raise exception 'The configuration changed after the last check. Run the check again.' using errcode = 'MC409';
  end if;
  if (v_agent.check_result ->> 'passed') is distinct from 'true' then
    raise exception 'The last check did not pass. Fix the failures and run the check again.' using errcode = 'MC409';
  end if;
  if not ((v_agent.tool_policy = 'read_safe_write' and pg_catalog.cardinality(v_agent.tool_allowlist) > 0)
    or (v_agent.tool_policy <> 'read_safe_write' and pg_catalog.cardinality(v_agent.tool_allowlist) = 0)) then
    raise exception 'The tool policy does not match the tool list' using errcode = 'MC409';
  end if;

  update public.mc_agents set status = 'active', updated_at = pg_catalog.clock_timestamp()
  where id = v_agent.id returning * into v_agent;

  insert into public.mc_agent_events (agent_id, owner, event, from_status, to_status, detail)
  values (v_agent.id, v_owner, 'status_change', 'onboarding', 'active',
    pg_catalog.jsonb_build_object('checkReportedAt', v_reported, 'configVersion', v_agent.config_version));

  return pg_catalog.jsonb_build_object(
    'id', v_agent.id, 'slug', v_agent.slug, 'displayName', v_agent.display_name, 'department', v_agent.department,
    'hermesProfile', v_agent.hermes_profile, 'toolPolicy', v_agent.tool_policy, 'status', v_agent.status,
    'previousStatus', 'onboarding');
end;
$$;

-- 7. The owner's roster gains the configuration an onboarding screen needs.
create or replace function public.mc_agent_roster() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  perform public.mc_agent_seed(v_owner);

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', g.id, 'slug', g.slug, 'kind', g.kind, 'displayName', g.display_name,
      'department', g.department, 'hermesProfile', g.hermes_profile, 'modelTier', g.model_tier,
      'toolPolicy', g.tool_policy, 'toolAllowlist', g.tool_allowlist,
      'dailyTokenBudget', g.daily_token_budget, 'dailyCostBudgetUsd', g.daily_cost_budget_usd,
      'maxConcurrent', g.max_concurrent, 'allowApiFallback', g.allow_api_fallback,
      'status', g.status, 'checkResult', g.check_result, 'configVersion', g.config_version,
      'instructionVersion', (select pg_catalog.max(i.version) from public.mc_agent_instructions i where i.agent_id = g.id),
      'createdAt', g.created_at, 'updatedAt', g.updated_at,
      'lastEvent', (
        select pg_catalog.jsonb_build_object('event', e.event, 'fromStatus', e.from_status,
          'toStatus', e.to_status, 'at', e.created_at)
        from public.mc_agent_events e where e.agent_id = g.id order by e.id desc limit 1)
    ) order by g.sort_order, g.slug)
    from public.mc_agents g where g.owner = v_owner
  ), '[]'::jsonb);
end;
$$;

-- The worker's dispatch roster (mc_worker_agent_roster) is unchanged. A separate read-only function
-- tells the --check run what each profile must look like: tool list, tier and configuration version.
create function public.mc_worker_agent_expectations(p_key text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'slug', g.slug, 'hermesProfile', g.hermes_profile, 'status', g.status, 'toolPolicy', g.tool_policy,
      'toolAllowlist', g.tool_allowlist, 'modelTier', g.model_tier, 'configVersion', g.config_version
    ) order by g.sort_order, g.slug)
    from public.mc_agents g where g.owner = v_owner and g.status in ('onboarding', 'active', 'paused')
  ), '[]'::jsonb);
end;
$$;

-- 8. Privileges. Owner RPCs: authenticated only. The worker's only new door is the check report.
revoke all on function public.mc_agent_save(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_agent_save(jsonb) to authenticated;
revoke all on function public.mc_agent_pack_source(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_agent_pack_source(uuid) to authenticated;
revoke all on function public.mc_agent_activate(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_agent_activate(uuid, text) to authenticated;
revoke all on function public.mc_worker_agent_check(text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_agent_check(text, text, jsonb) to anon;
revoke all on function public.mc_worker_agent_expectations(text) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_agent_expectations(text) to anon;
