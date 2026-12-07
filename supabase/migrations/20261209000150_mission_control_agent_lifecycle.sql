-- Mission Control Phase 7, slice S2: the agent lifecycle.
--
-- One owner-only RPC, mc_agent_transition, is the only way an agent's status changes. It enforces
-- the state machine, writes an mc_agent_events row for every change, and refuses to retire an agent
-- that still has a leased or running attempt. mc_agent_roster also returns each agent's last event.
-- Onboarding to active is refused here: that gate (a fresh passing check) belongs to the onboarding
-- slice and its mc_agent_activate RPC.
--
-- Not applied to any live database by this change.

-- Allowed moves. Retired is terminal (no row leaves it) and any live state can retire.
--   draft -> onboarding -> active <-> paused ; draft|onboarding|active|paused -> retired
create function public.mc_agent_transition(p_agent uuid, p_to text, p_note text default null, p_expected_status text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_agent public.mc_agents;
  v_from text;
  v_blocked integer := 0;
  v_row record;
  v_note text := nullif(pg_catalog.btrim(p_note), '');
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_agent is null or p_to is null or p_to not in ('draft', 'onboarding', 'active', 'paused', 'retired') then
    raise exception 'Invalid transition' using errcode = '22023';
  end if;
  if v_note is not null and pg_catalog.char_length(v_note) > 500 then
    raise exception 'Note is too long' using errcode = '22023';
  end if;

  -- Retiring takes the owner's worker-key row first: the lease updates it, so a lease cannot slip
  -- in between the active-attempt check and the status change.
  if p_to = 'retired' then
    perform 1 from public.mc_worker_keys k where k.owner = v_owner for update;
  end if;

  select g.* into v_agent from public.mc_agents g where g.id = p_agent and g.owner = v_owner for update;
  if not found then raise exception 'Agent not found' using errcode = 'P0002'; end if;
  v_from := v_agent.status;

  if p_expected_status is not null and p_expected_status <> v_from then
    raise exception 'This agent changed. Refresh before saving.' using errcode = 'MC409';
  end if;

  if v_from = 'retired' then
    raise exception 'A retired agent cannot change status' using errcode = 'MC409';
  end if;
  if v_from = p_to then
    raise exception 'The agent is already %', v_from using errcode = 'MC409';
  end if;
  if p_to = 'onboarding' and v_from <> 'draft' then
    raise exception 'Only a draft can start onboarding' using errcode = 'MC409';
  end if;
  if p_to = 'draft' then
    raise exception 'An agent cannot return to draft' using errcode = 'MC409';
  end if;
  if p_to = 'active' and v_from = 'onboarding' then
    raise exception 'Activate an onboarding agent through its check gate' using errcode = 'MC409';
  end if;
  if p_to = 'active' and v_from = 'draft' then
    raise exception 'A draft must go through onboarding first' using errcode = 'MC409';
  end if;
  if p_to = 'paused' and v_from <> 'active' then
    raise exception 'Only an active agent can be paused' using errcode = 'MC409';
  end if;

  if p_to = 'retired' then
    if exists (
      select 1 from public.mc_hermes_attempts r
      join public.mc_assignments a on a.id = r.assignment_id
      join public.mc_missions m on m.id = a.mission_id
      where m.owner = v_owner and r.status in ('leased', 'running')
        and (r.agent_id = v_agent.id or (r.agent_id is null and r.profile = v_agent.slug))
    ) then
      raise exception 'This agent has work in progress. Wait for it to finish or pause it first.' using errcode = 'MC409';
    end if;

    -- Queued work for a retired agent goes back to the owner as blocked, with a note.
    for v_row in
      select a.id, a.mission_id from public.mc_assignments a
      join public.mc_missions m on m.id = a.mission_id
      where m.owner = v_owner and a.status = 'ready' and a.assignee = v_agent.slug
      order by a.mission_id, a.id for update of a
    loop
      update public.mc_assignments set status = 'blocked', version = version + 1, updated_at = pg_catalog.clock_timestamp()
      where id = v_row.id;
      insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
      values (v_row.mission_id, v_row.id, 'agent_retired', 'owner',
        'The assigned agent was retired. Reassign this step before it can run.');
      update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp()
      where id = v_row.mission_id;
      v_blocked := v_blocked + 1;
    end loop;
  end if;

  update public.mc_agents set status = p_to, updated_at = pg_catalog.clock_timestamp()
  where id = v_agent.id returning * into v_agent;

  insert into public.mc_agent_events(agent_id, owner, event, from_status, to_status, detail)
  values (v_agent.id, v_owner, 'status_change', v_from, p_to,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('note', v_note,
      'blockedAssignments', case when v_blocked > 0 then v_blocked end)));

  return pg_catalog.jsonb_build_object(
    'id', v_agent.id, 'slug', v_agent.slug, 'kind', v_agent.kind, 'displayName', v_agent.display_name,
    'department', v_agent.department, 'hermesProfile', v_agent.hermes_profile, 'toolPolicy', v_agent.tool_policy,
    'allowApiFallback', v_agent.allow_api_fallback, 'status', v_agent.status, 'previousStatus', v_from,
    'blockedAssignments', v_blocked);
end;
$$;

revoke all on function public.mc_agent_transition(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_agent_transition(uuid, text, text, text) to authenticated;

-- The roster now also carries each agent's last audit event, for the Roster table.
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
      'status', g.status, 'checkResult', g.check_result,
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
