-- Desk & Mission Control audit sweep fixes (2026-12-14).
-- Covers:
--   1. Enforce mc_tool_switches in mc_tool_allowed / mc_tool_allowed_record.
--   2. Unify mc_waiting_on_you() with blocked/returned steps, pending task-agent spawn requests, and counts.
--   3. Harden mc_outbox_claim (digest mute + quiet hours) and mc_outbox_mark (MC409 on 0 updated, multiline p_error).
--   4. Normalize control-char validation (allow \n, \r, \t) and enforce paired quietStart/quietEnd in mc_always_on_settings_save.
--   5. Atomic client note acceptance via mc_memory_accept_proposal(uuid, text).
--   6. Real soft-archive for content library via mc_library_items.archived_at & mc_library_archive(uuid).
--   7. Client Desk pipeline fixes (cd_apply, cd_snapshot, cd_lead_ingest).
--   8. Cancel pending follow-up timers when a mission is canceled (mc_timers_mission_cancel).
--   9. Legacy mc_ingest_business_event merge parity with mc_inbox + FOR UPDATE OF m + source_context append.
--  10. 30-day schedule cadence (mc_schedules, mc_schedule_save, mc_timers) and Product Suite spend edit/delete.

-- =============================================================================
-- 1. Tool switches enforcement in mc_tool_allowed (& mc_tool_allowed_record)
-- =============================================================================

create or replace function public.mc_tool_allowed(p_owner uuid, p_credential text, p_assignment uuid, p_tool text)
returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
  r public.mc_task_agent_runs;
  c public.mc_capabilities;
begin
  if p_owner is null or p_credential is null or p_credential !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '28000', message = 'Invalid tool log credential';
  end if;
  perform 1 from public.mc_tool_log_keys
  where owner = p_owner and revoked_at is null
    and key_digest = pg_catalog.sha256(pg_catalog.convert_to(p_credential, 'UTF8'));
  if not found then
    raise exception using errcode = '28000', message = 'Invalid tool log credential';
  end if;

  if p_tool is null or not (p_tool = any (array[
    'crm_lookup', 'drive_search', 'drive_read', 'clickup_task_read', 'sheet_read', 'web_fetch',
    'gmail_create_draft', 'sandbox_sheet_append', 'sandbox_doc_create', 'clickup_comment']::text[])) then
    return pg_catalog.jsonb_build_object('allowed', false, 'reason', 'unknown tool');
  end if;
  if p_assignment is null or not exists (
    select 1 from public.mc_assignments a join public.mc_missions m on m.id = a.mission_id
    where a.id = p_assignment and m.owner = p_owner) then
    return pg_catalog.jsonb_build_object('allowed', false, 'reason', 'unknown assignment');
  end if;

  if not (not exists (
    select 1 from public.mc_tool_switches s
    where s.owner = p_owner and s.tool_id = p_tool and not s.enabled
  )) then
    return pg_catalog.jsonb_build_object('allowed', false, 'reason', 'Tool disabled by owner');
  end if;

  select t.* into r from public.mc_task_agent_runs t where t.assignment_id = p_assignment and t.owner = p_owner;
  if not found then
    -- A pool profile never works outside a task run.
    if exists (
      select 1 from public.mc_hermes_attempts t join public.mc_agents g on g.id = t.agent_id
      where t.assignment_id = p_assignment and t.status in ('leased', 'running') and g.kind = 'task') then
      return pg_catalog.jsonb_build_object('allowed', false, 'reason', 'a task agent has no capability for this step');
    end if;
    return pg_catalog.jsonb_build_object('allowed', true);
  end if;

  if r.status <> 'open' then
    return pg_catalog.jsonb_build_object('allowed', false, 'reason', 'the task agent run is not open');
  end if;
  select * into c from public.mc_capabilities where id = r.capability_id;
  if not (p_tool = any (c.tool_allowlist)) then
    return pg_catalog.jsonb_build_object('allowed', false,
      'reason', 'tool outside the tool list of capability ' || c.slug);
  end if;
  return pg_catalog.jsonb_build_object('allowed', true);
end;
$fn$;

revoke all on function public.mc_tool_allowed(uuid, text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_tool_allowed(uuid, text, uuid, text) to anon;

-- =============================================================================
-- 2. Unified mc_waiting_on_you()
-- =============================================================================

create or replace function public.mc_waiting_on_you()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_items jsonb;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  with items as (
    select
      'question'::text as kind,
      r.id,
      r.assignment_id,
      null::uuid as request_id,
      r.mission_id,
      a.title,
      a.title as step_title,
      r.question,
      pg_catalog.to_jsonb(r.options) as options,
      r.context,
      a.assignee,
      null::text as action_type,
      null::text as reason,
      null::text as last_error,
      null::boolean as can_retry,
      null::uuid as capability_id,
      null::text as capability_name,
      null::text as requested_by,
      r.created_at,
      r.expires_at
    from public.mc_owner_requests r
    left join public.mc_assignments a on a.id = r.assignment_id
    where r.owner = v_owner and r.status = 'open' and r.kind in ('question', 'choose')
      and r.expires_at > pg_catalog.clock_timestamp()

    union all

    select
      'action'::text,
      x.id,
      null::uuid,
      null::uuid,
      x.mission_id,
      x.title,
      null::text,
      r.question,
      null::jsonb,
      coalesce(r.context, case when x.destination is not null then 'Destination: ' || x.destination end),
      null::text,
      x.action_type,
      null::text,
      null::text,
      null::boolean,
      null::uuid,
      null::text,
      null::text,
      x.created_at,
      x.expires_at
    from public.mc_actions x
    left join public.mc_owner_requests r on r.action_id = x.id
    where x.owner = v_owner and x.status = 'pending' and x.expires_at > pg_catalog.clock_timestamp()

    union all

    select
      'review'::text,
      a.id,
      a.id,
      null::uuid,
      a.mission_id,
      a.title,
      a.title,
      null::text,
      null::jsonb,
      pg_catalog.left(a.artifact ->> 'summary', 500),
      a.assignee,
      null::text,
      null::text,
      null::text,
      null::boolean,
      null::uuid,
      null::text,
      null::text,
      a.updated_at,
      null::timestamptz
    from public.mc_assignments a
    join public.mc_missions m on m.id = a.mission_id
    where m.owner = v_owner and m.lifecycle = 'active' and a.status = 'submitted'

    union all

    select
      'blocked'::text,
      a.id,
      a.id,
      null::uuid,
      a.mission_id,
      a.title,
      a.title,
      null::text,
      null::jsonb,
      ev.reason,
      a.assignee,
      null::text,
      ev.reason,
      case when a.status = 'blocked' then coalesce(ev.last_error, ev.reason) else ev.last_error end,
      (a.status = 'blocked' and a.execution_mode = 'worker'),
      null::uuid,
      null::text,
      null::text,
      a.updated_at,
      null::timestamptz
    from public.mc_assignments a
    join public.mc_missions m on m.id = a.mission_id
    left join lateral (
      select
        (select e.note from public.mc_mission_events e
         where e.assignment_id = a.id
           and e.action in ('block', 'hermes_blocked', 'hermes_expired', 'return', 'owner_request_expired', 'owner_request_canceled')
         order by e.id desc limit 1) as reason,
        (select e.note from public.mc_mission_events e
         where e.assignment_id = a.id
           and e.action in ('hermes_blocked', 'hermes_expired', 'block', 'owner_request_expired')
         order by e.id desc limit 1) as last_error
    ) ev on true
    where m.owner = v_owner and m.lifecycle = 'active' and a.status in ('blocked', 'returned')

    union all

    select
      'spawn'::text,
      t.id,
      null::uuid,
      t.id,
      t.mission_id,
      c.title,
      null::text,
      null::text,
      null::jsonb,
      t.instruction,
      null::text,
      null::text,
      t.instruction,
      null::text,
      null::boolean,
      c.id,
      c.title,
      coalesce(g.display_name, t.started_by),
      t.created_at,
      null::timestamptz
    from public.mc_task_agent_runs t
    join public.mc_capabilities c on c.id = t.capability_id
    join public.mc_missions m on m.id = t.mission_id
    left join public.mc_agents g on g.id = t.started_by_agent
    where t.owner = v_owner and t.status = 'requested' and m.lifecycle = 'active'
  )
  select pg_catalog.jsonb_build_object(
    'count', (select pg_catalog.count(*) from items),
    'counts', pg_catalog.jsonb_build_object(
      'total', (select pg_catalog.count(*) from items),
      'questions', (select pg_catalog.count(*) from items where kind = 'question'),
      'actions', (select pg_catalog.count(*) from items where kind = 'action'),
      'reviews', (select pg_catalog.count(*) from items where kind = 'review'),
      'blocked', (select pg_catalog.count(*) from items where kind = 'blocked'),
      'spawns', (select pg_catalog.count(*) from items where kind = 'spawn')
    ),
    'items', coalesce((
      select pg_catalog.jsonb_agg(
        case i.kind
          when 'blocked' then pg_catalog.jsonb_build_object(
            'kind', i.kind,
            'id', i.id,
            'assignmentId', i.assignment_id,
            'missionId', i.mission_id,
            'missionTitle', m.title,
            'stepTitle', i.step_title,
            'title', i.title,
            'assignee', i.assignee,
            'reason', i.reason,
            'lastError', i.last_error,
            'canRetry', i.can_retry,
            'engagementId', m.engagement_id,
            'client', e.client,
            'context', i.context,
            'createdAt', i.created_at
          )
          when 'spawn' then pg_catalog.jsonb_build_object(
            'kind', i.kind,
            'id', i.id,
            'requestId', i.request_id,
            'capabilityId', i.capability_id,
            'capabilityName', i.capability_name,
            'requestedBy', i.requested_by,
            'missionId', i.mission_id,
            'missionTitle', m.title,
            'engagementId', m.engagement_id,
            'client', e.client,
            'title', i.title,
            'reason', i.reason,
            'context', i.context,
            'createdAt', i.created_at
          )
          else pg_catalog.jsonb_build_object(
            'kind', i.kind,
            'id', i.id,
            'missionId', i.mission_id,
            'missionTitle', m.title,
            'engagementId', m.engagement_id,
            'client', e.client,
            'title', i.title,
            'question', i.question,
            'options', i.options,
            'context', i.context,
            'assignee', i.assignee,
            'actionType', i.action_type,
            'createdAt', i.created_at,
            'expiresAt', i.expires_at
          )
        end
        order by i.created_at, i.id
      )
      from (select * from items order by created_at, id limit 100) i
      join public.mc_missions m on m.id = i.mission_id
      left join public.engagements e on e.id = m.engagement_id
    ), '[]'::jsonb)
  )
  into v_items;

  return v_items;
end;
$function$;

revoke all on function public.mc_waiting_on_you() from public, anon, authenticated, service_role;
grant execute on function public.mc_waiting_on_you() to authenticated;

-- =============================================================================
-- 3. Outbox claim & mark fixes
-- =============================================================================

create or replace function public.mc_outbox_claim(p_owner uuid, p_credential text, p_mode text)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v public.mc_always_on_settings;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_local timestamp;
  v_today date;
  v_token uuid := pg_catalog.gen_random_uuid();
  v_room integer;
  v_row record;
  v_ids uuid[] := '{}';
  v_quiet boolean;
begin
  perform public.mc_outbox_credential(p_owner, p_credential);
  if p_mode is null or p_mode not in ('urgent', 'digest') then
    raise exception using errcode = '22023', message = 'Invalid claim mode';
  end if;
  v := public.mc_always_on_get(p_owner);
  if not v.outbox_enabled then
    return pg_catalog.jsonb_build_object('claimToken', null, 'mode', p_mode, 'items', '[]'::jsonb);
  end if;
  v_local := v_now at time zone v.timezone;
  v_today := v_local::date;

  -- A claim that was never marked (the dispatcher stopped) is released after 10 minutes.
  update public.mc_outbox set claim_token = null, claimed_at = null, claim_mode = null
  where owner = p_owner and claim_token is not null and claimed_at < v_now - interval '10 minutes'
    and status in ('queued', 'held');

  v_quiet := v.quiet_start is not null and v.quiet_end is not null and v.quiet_start <> v.quiet_end and case
    when v.quiet_start < v.quiet_end then v_local::time >= v.quiet_start and v_local::time < v.quiet_end
    else v_local::time >= v.quiet_start or v_local::time < v.quiet_end end;
  if (v.muted_until is not null and v.muted_until > v_now) or v_quiet then
    return pg_catalog.jsonb_build_object('claimToken', null, 'mode', p_mode, 'items', '[]'::jsonb);
  end if;

  if p_mode = 'urgent' then
    select v.urgent_daily_cap - pg_catalog.count(*) into v_room from public.mc_outbox o
    where o.owner = p_owner and o.priority = 'urgent' and o.channel = 'slack'
      and ((o.status = 'sent' and (o.sent_at at time zone v.timezone)::date = v_today)
        or (o.claim_mode = 'urgent' and o.claim_token is not null));

    for v_row in
      select o.id from public.mc_outbox o
      where o.owner = p_owner and o.status = 'queued' and o.priority = 'urgent' and o.channel = 'slack'
        and o.claim_token is null and o.send_after <= v_now
      order by o.created_at, o.id
      limit 100
      for update skip locked
    loop
      if v_room > 0 and pg_catalog.cardinality(v_ids) < 20 then
        v_ids := v_ids || v_row.id;
        v_room := v_room - 1;
      elsif v_room <= 0 then
        -- Over the daily cap: held for tonight's digest instead of dropped.
        update public.mc_outbox set status = 'held' where id = v_row.id;
      end if;
    end loop;
  else
    if v_local::time < v.digest_time or v.last_digest_on is not distinct from v_today then
      return pg_catalog.jsonb_build_object('claimToken', null, 'mode', p_mode, 'items', '[]'::jsonb);
    end if;
    select coalesce(pg_catalog.array_agg(x.id order by x.created_at, x.id), '{}') into v_ids
    from (
      select o.id, o.created_at from public.mc_outbox o
      where o.owner = p_owner and o.channel = 'slack' and o.claim_token is null and o.send_after <= v_now
        and (o.status = 'held' or (o.status = 'queued' and o.priority = 'normal'))
      order by o.created_at, o.id
      limit 100
      for update skip locked
    ) x;
  end if;

  if pg_catalog.cardinality(v_ids) = 0 then
    return pg_catalog.jsonb_build_object('claimToken', null, 'mode', p_mode, 'items', '[]'::jsonb);
  end if;
  update public.mc_outbox set claim_token = v_token, claimed_at = v_now, claim_mode = p_mode where id = any (v_ids);

  return pg_catalog.jsonb_build_object('claimToken', v_token, 'mode', p_mode, 'items', (
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', o.id, 'priority', o.priority, 'title', o.title,
      'body', o.body, 'missionId', o.mission_id, 'createdAt', o.created_at) order by o.created_at, o.id)
    from public.mc_outbox o where o.id = any (v_ids)
  ));
end;
$function$;

revoke all on function public.mc_outbox_claim(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_outbox_claim(uuid, text, text) to anon;

create or replace function public.mc_outbox_mark(p_owner uuid, p_credential text, p_claim uuid, p_ids uuid[], p_status text,
  p_error text)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v public.mc_always_on_settings;
  v_row public.mc_outbox%rowtype;
  v_error text := nullif(pg_catalog.btrim(p_error), '');
  v_count integer := 0;
  v_digest boolean := false;
begin
  perform public.mc_outbox_credential(p_owner, p_credential);
  if p_claim is null or p_ids is null or pg_catalog.cardinality(p_ids) not between 1 and 100
    or pg_catalog.array_position(p_ids, null) is not null
    or p_status is null or p_status not in ('sent', 'failed')
    or pg_catalog.char_length(v_error) > 500
    or pg_catalog.translate(coalesce(v_error, ''), E'\n\r\t', '') ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Invalid outbox mark';
  end if;
  v := public.mc_always_on_get(p_owner);

  for v_row in
    select * from public.mc_outbox
    where owner = p_owner and id = any (p_ids) and claim_token = p_claim and status in ('queued', 'held')
    order by created_at, id
    for update
  loop
    if p_status = 'sent' then
      update public.mc_outbox set status = 'sent', sent_at = pg_catalog.clock_timestamp(), error = null,
        claim_token = null, claimed_at = null
      where id = v_row.id;
      perform public.mc_reported_record(p_owner, v_row.session_key, v_row.dedupe_key, v_row.title,
        case when v_row.channel = 'dashboard' then 'dashboard' else 'slack' end, v_row.mission_id);
      v_digest := v_digest or v_row.claim_mode = 'digest';
    elsif v_row.attempts + 1 >= 3 then
      update public.mc_outbox set status = 'failed', attempts = attempts + 1, error = coalesce(v_error, 'Delivery failed'),
        claim_token = null, claimed_at = null, claim_mode = null
      where id = v_row.id;
      insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload, fingerprint)
      values (p_owner, 'n8n', 'outbox:' || v_row.id::text, 'n8n.failed', 'workflow:outbox-dispatcher',
        pg_catalog.left('The Outbox dispatcher could not deliver "' || v_row.title || '" after 3 tries: '
          || coalesce(v_error, 'no error given'), 1200),
        pg_catalog.jsonb_build_object('workflowId', 'outbox-dispatcher', 'workflowName', 'Outbox dispatcher'),
        'n8n:outbox-dispatcher')
      on conflict (owner, source, source_event_id) do nothing;
    else
      update public.mc_outbox set attempts = attempts + 1, error = coalesce(v_error, 'Delivery failed'),
        claim_token = null, claimed_at = null, claim_mode = null
      where id = v_row.id;
    end if;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception using errcode = 'MC409', message = 'Claim expired or no matching items';
  end if;

  if v_digest then
    update public.mc_always_on_settings
    set last_digest_on = (pg_catalog.clock_timestamp() at time zone v.timezone)::date
    where owner = p_owner;
  end if;
  return pg_catalog.jsonb_build_object('updated', v_count, 'status', p_status);
end;
$function$;

revoke all on function public.mc_outbox_mark(uuid, text, uuid, uuid[], text, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_outbox_mark(uuid, text, uuid, uuid[], text, text) to anon;

-- =============================================================================
-- 4. Control-char validation consistency & paired quiet hours in settings
-- =============================================================================

create or replace function public.mc_owner_rule_apply(p_command jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_action text := p_command ->> 'action';
  v_rule public.mc_owner_rules%rowtype;
  v_content text := pg_catalog.btrim(p_command ->> 'content');
  v_position numeric;
  v_count integer;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if pg_catalog.jsonb_typeof(p_command) is distinct from 'object' or pg_catalog.octet_length(p_command::text) > 4096
    or v_action is null or v_action not in ('add', 'update', 'delete', 'move')
    or p_command - (case v_action
      when 'add' then array['action', 'content']
      when 'update' then array['action', 'id', 'content', 'enabled']
      when 'delete' then array['action', 'id']
      else array['action', 'id', 'position'] end) <> '{}'::jsonb
    or (p_command ? 'content' and (pg_catalog.jsonb_typeof(p_command -> 'content') <> 'string'
      or pg_catalog.char_length(v_content) not between 1 and 500
      or pg_catalog.translate(v_content, E'\n\r\t', '') ~ '[[:cntrl:]]'))
    or (p_command ? 'enabled' and pg_catalog.jsonb_typeof(p_command -> 'enabled') <> 'boolean')
    or (v_action <> 'add' and (pg_catalog.jsonb_typeof(p_command -> 'id') is distinct from 'string'
      or p_command ->> 'id' !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'))
    or (v_action = 'add' and not p_command ? 'content')
    or (v_action = 'update' and not (p_command ? 'content' or p_command ? 'enabled'))
    or (v_action = 'move' and pg_catalog.jsonb_typeof(p_command -> 'position') is distinct from 'number') then
    raise exception using errcode = '22023', message = 'Invalid rule command';
  end if;

  perform 1 from public.mc_owner_rules where owner = v_owner for update;

  if v_action = 'add' then
    select pg_catalog.count(*) into v_count from public.mc_owner_rules where owner = v_owner;
    if v_count >= 50 then
      raise exception using errcode = 'MC409', message = 'Keep it to 50 rules';
    end if;
    insert into public.mc_owner_rules (owner, content, position) values (v_owner, v_content, v_count + 1);
    return public.mc_memory_layers();
  end if;

  select * into v_rule from public.mc_owner_rules where id = (p_command ->> 'id')::uuid and owner = v_owner for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Rule not found';
  end if;

  if v_action = 'update' then
    update public.mc_owner_rules
    set content = case when p_command ? 'content' then v_content else content end,
      enabled = case when p_command ? 'enabled' then (p_command ->> 'enabled')::boolean else enabled end,
      updated_at = pg_catalog.clock_timestamp()
    where id = v_rule.id;
  elsif v_action = 'delete' then
    delete from public.mc_owner_rules where id = v_rule.id;
    update public.mc_owner_rules set position = position - 1 where owner = v_owner and position > v_rule.position;
  else
    v_position := (p_command ->> 'position')::numeric;
    select pg_catalog.count(*) into v_count from public.mc_owner_rules where owner = v_owner;
    if v_position <> pg_catalog.trunc(v_position) or v_position not between 1 and v_count then
      raise exception using errcode = '22023', message = 'Invalid rule position';
    end if;
    update public.mc_owner_rules
    set position = case
        when id = v_rule.id then v_position::integer
        when v_rule.position < v_position and position > v_rule.position and position <= v_position then position - 1
        when v_rule.position > v_position and position >= v_position and position < v_rule.position then position + 1
        else position end,
      updated_at = case when id = v_rule.id then pg_catalog.clock_timestamp() else updated_at end
    where owner = v_owner;
  end if;
  return public.mc_memory_layers();
end;
$function$;

revoke all on function public.mc_owner_rule_apply(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_owner_rule_apply(jsonb) to authenticated;

create or replace function public.mc_worker_ask_owner(p_key text, p_attempt uuid, p_request jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_attempt public.mc_hermes_attempts;
  v_assignment public.mc_assignments%rowtype;
  v_question text := pg_catalog.btrim(p_request ->> 'question');
  v_context text := nullif(pg_catalog.btrim(p_request ->> 'context'), '');
  v_draft text := nullif(pg_catalog.btrim(p_request ->> 'draft'), '');
  v_options text[];
  v_request uuid;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;
  if pg_catalog.jsonb_typeof(p_request) is distinct from 'object' or pg_catalog.octet_length(p_request::text) > 65536
    or p_request - array['question', 'options', 'context', 'draft'] <> '{}'::jsonb
    or pg_catalog.jsonb_typeof(p_request -> 'question') is distinct from 'string'
    or pg_catalog.char_length(v_question) not between 1 and 500
    or pg_catalog.translate(v_question, E'\n\r\t', '') ~ '[[:cntrl:]]'
    or (p_request ? 'context' and p_request -> 'context' <> 'null'::jsonb and (
      pg_catalog.jsonb_typeof(p_request -> 'context') <> 'string' or pg_catalog.char_length(v_context) > 1500
      or pg_catalog.translate(coalesce(v_context, ''), E'\n\r\t', '') ~ '[[:cntrl:]]'))
    or (p_request ? 'draft' and p_request -> 'draft' <> 'null'::jsonb and (
      pg_catalog.jsonb_typeof(p_request -> 'draft') <> 'string' or pg_catalog.char_length(v_draft) > 16000
      or pg_catalog.translate(coalesce(v_draft, ''), E'\n\r\t', '') ~ '[[:cntrl:]]'))
  then
    raise exception using errcode = '22023', message = 'Invalid question for the owner';
  end if;
  if p_request ? 'options' and p_request -> 'options' <> 'null'::jsonb then
    if pg_catalog.jsonb_typeof(p_request -> 'options') <> 'array'
      or pg_catalog.jsonb_array_length(p_request -> 'options') > 4
      or exists (select 1 from pg_catalog.jsonb_array_elements(p_request -> 'options') o
        where pg_catalog.jsonb_typeof(o) <> 'string' or pg_catalog.char_length(pg_catalog.btrim(o #>> '{}')) not between 1 and 120
          or (o #>> '{}') ~ '[[:cntrl:]]') then
      raise exception using errcode = '22023', message = 'Invalid question for the owner';
    end if;
    select pg_catalog.array_agg(pg_catalog.btrim(o #>> '{}') order by n) into v_options
    from pg_catalog.jsonb_array_elements(p_request -> 'options') with ordinality x(o, n);
  end if;

  v_attempt := public.mc_worker_attempt_scope(v_owner, p_attempt, false);
  if v_attempt.id is null then
    raise exception using errcode = 'P0002', message = 'Attempt not found or no longer active';
  end if;
  perform 1 from public.mc_missions m join public.mc_assignments a on a.mission_id = m.id
  where a.id = v_attempt.assignment_id for update of m;
  select * into strict v_assignment from public.mc_assignments where id = v_attempt.assignment_id for update;
  select * into strict v_attempt from public.mc_hermes_attempts where id = p_attempt for update;
  if v_attempt.status not in ('leased', 'running') or v_attempt.lease_until <= pg_catalog.clock_timestamp()
    or v_assignment.version <> v_attempt.assignment_version or v_assignment.status <> 'in_progress' then
    raise exception using errcode = 'P0002', message = 'Attempt not found or no longer active';
  end if;

  if v_assignment.step_key in ('answer', 'prompt_review', 'route_plan', 'replan')
    or v_assignment.step_key ~ '^consult_[0-9]+$'
    or exists (select 1 from public.mc_consults c where c.parent_assignment_id = v_assignment.id and c.status = 'open')
    or exists (select 1 from public.mc_task_agent_runs t where t.assignment_id = v_assignment.id and t.status = 'open') then
    raise exception using errcode = '42501', message = 'This step cannot ask the owner';
  end if;
  if (select pg_catalog.count(*) from public.mc_owner_requests r
      where r.assignment_id = v_assignment.id and r.kind in ('question', 'choose')) >= 2 then
    raise exception using errcode = 'MC409', message = 'This step already asked two questions';
  end if;

  update public.mc_hermes_attempts set status = 'submitted', finished_at = pg_catalog.clock_timestamp()
  where id = p_attempt;
  update public.mc_assignments
  set status = 'waiting_owner', version = version + 1, updated_at = pg_catalog.clock_timestamp(),
    artifact = case when v_draft is null then artifact else pg_catalog.jsonb_build_object('kind', 'note',
      'reference', 'Hermes run ' || coalesce(v_attempt.run_id, v_attempt.id::text), 'summary', v_draft) end
  where id = v_assignment.id;

  insert into public.mc_owner_requests (owner, mission_id, assignment_id, attempt_id, kind, question, options, context)
  values (v_owner, v_assignment.mission_id, v_assignment.id, p_attempt,
    case when v_options is null or pg_catalog.cardinality(v_options) = 0 then 'question' else 'choose' end,
    v_question, nullif(v_options, '{}'), v_context)
  returning id into v_request;

  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
  values (v_assignment.mission_id, v_assignment.id, 'asked_owner', v_attempt.profile,
    pg_catalog.left('Asked Ramon: ' || v_question, 1000));
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = v_assignment.mission_id;

  return pg_catalog.jsonb_build_object('requestId', v_request);
end;
$function$;

revoke all on function public.mc_worker_ask_owner(text, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_ask_owner(text, uuid, jsonb) to anon;

create or replace function public.mc_worker_progress(p_key text, p_attempt uuid, p_progress jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_attempt public.mc_hermes_attempts;
  v_mission uuid;
  v_done text := nullif(pg_catalog.btrim(p_progress ->> 'done'), '');
  v_remaining text := nullif(pg_catalog.btrim(p_progress ->> 'remaining'), '');
  v_next text := nullif(pg_catalog.btrim(p_progress ->> 'nextStep'), '');
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;
  if pg_catalog.jsonb_typeof(p_progress) is distinct from 'object'
    or p_progress - array['done', 'remaining', 'nextStep'] <> '{}'::jsonb
    or exists (select 1 from pg_catalog.jsonb_each(p_progress) e
      where e.value <> 'null'::jsonb and (pg_catalog.jsonb_typeof(e.value) <> 'string'
        or pg_catalog.translate(e.value #>> '{}', E'\n\r\t', '') ~ '[[:cntrl:]]'))
    or pg_catalog.char_length(v_done) > 600 or pg_catalog.char_length(v_remaining) > 600
    or pg_catalog.char_length(v_next) > 300
    or coalesce(v_done, v_remaining, v_next) is null then
    raise exception using errcode = '22023', message = 'Invalid progress';
  end if;

  v_attempt := public.mc_worker_attempt_scope(v_owner, p_attempt, true);
  if v_attempt.id is null then return false; end if;
  select a.mission_id into strict v_mission from public.mc_assignments a where a.id = v_attempt.assignment_id;

  insert into public.mc_mission_progress (mission_id, owner, done, remaining, next_step, assignment_id, attempt_id, updated_at)
  values (v_mission, v_owner, v_done, v_remaining, v_next, v_attempt.assignment_id, v_attempt.id, pg_catalog.clock_timestamp())
  on conflict (mission_id) do update set done = excluded.done, remaining = excluded.remaining,
    next_step = excluded.next_step, assignment_id = excluded.assignment_id, attempt_id = excluded.attempt_id,
    updated_at = excluded.updated_at
  where public.mc_mission_progress.owner = v_owner;
  return true;
end;
$function$;

revoke all on function public.mc_worker_progress(text, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_progress(text, uuid, jsonb) to anon;

create or replace function public.mc_worker_outbox(p_key text, p_attempt uuid, p_item jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_attempt public.mc_hermes_attempts;
  v_assignment public.mc_assignments%rowtype;
  v_priority text := p_item ->> 'priority';
  v_title text := pg_catalog.btrim(p_item ->> 'title');
  v_body text := nullif(pg_catalog.btrim(p_item ->> 'body'), '');
  v_id uuid;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;
  if p_item is not null and p_item <> 'null'::jsonb and (
    pg_catalog.jsonb_typeof(p_item) <> 'object'
    or p_item - array['priority', 'title', 'body'] <> '{}'::jsonb
    or v_priority is null or v_priority not in ('urgent', 'normal', 'low')
    or pg_catalog.jsonb_typeof(p_item -> 'title') is distinct from 'string'
    or pg_catalog.char_length(v_title) not between 1 and 160 or v_title ~ '[[:cntrl:]]'
    or (p_item ? 'body' and p_item -> 'body' <> 'null'::jsonb and (pg_catalog.jsonb_typeof(p_item -> 'body') <> 'string'
      or pg_catalog.char_length(v_body) > 2000
      or pg_catalog.translate(coalesce(v_body, ''), E'\n\r\t', '') ~ '[[:cntrl:]]'))
  ) then
    raise exception using errcode = '22023', message = 'Invalid notification';
  end if;

  v_attempt := public.mc_worker_attempt_scope(v_owner, p_attempt, true);
  if v_attempt.id is null or v_attempt.status = 'blocked' then
    raise exception using errcode = 'P0002', message = 'Attempt not found or no longer active';
  end if;
  select a.* into strict v_assignment from public.mc_assignments a where a.id = v_attempt.assignment_id;

  if p_item is null or p_item = 'null'::jsonb then
    if not exists (select 1 from public.mc_mission_events e where e.assignment_id = v_assignment.id
        and e.action = 'nothing_to_send' and e.created_at >= v_attempt.started_at) then
      insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
      values (v_assignment.mission_id, v_assignment.id, 'nothing_to_send', v_attempt.profile, 'Nothing to send.');
    end if;
    return pg_catalog.jsonb_build_object('outboxId', null, 'status', 'nothing_to_send');
  end if;

  v_id := public.mc_outbox_enqueue(v_owner, 'owner', 'slack', v_priority, v_title, v_body,
    'notify:' || p_attempt::text, 'mission:' || v_assignment.mission_id::text, v_assignment.mission_id, null);
  if v_id is null then
    return pg_catalog.jsonb_build_object('outboxId', null, 'status', 'outbox_off');
  end if;
  if not exists (select 1 from public.mc_mission_events e where e.assignment_id = v_assignment.id
      and e.action = 'notify_queued' and e.created_at >= v_attempt.started_at) then
    insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
    values (v_assignment.mission_id, v_assignment.id, 'notify_queued', v_attempt.profile,
      pg_catalog.left(pg_catalog.initcap(v_priority) || ' notification queued: ' || v_title, 300));
  end if;
  return pg_catalog.jsonb_build_object('outboxId', v_id,
    'status', (select o.status from public.mc_outbox o where o.id = v_id));
end;
$function$;

revoke all on function public.mc_worker_outbox(text, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_outbox(text, uuid, jsonb) to anon;

create or replace function public.mc_always_on_settings_save(p_settings jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v public.mc_always_on_settings;
  v_was_timers boolean;
  v_key text;
  v_value jsonb;
  v_number numeric;
  v_text text;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if pg_catalog.jsonb_typeof(p_settings) is distinct from 'object' or pg_catalog.octet_length(p_settings::text) > 4096
    or p_settings - array['inboxEnabled', 'hubBatchSeconds', 'emailBatchSeconds', 'dedupHours', 'timersEnabled',
      'outboxEnabled', 'digestTime', 'timezone', 'quietStart', 'quietEnd', 'urgentDailyCap', 'mutedUntil'] <> '{}'::jsonb
    or (p_settings ? 'quietStart') is distinct from (p_settings ? 'quietEnd') then
    raise exception using errcode = '22023', message = 'Invalid settings';
  end if;

  insert into public.mc_always_on_settings (owner) values (v_owner) on conflict (owner) do nothing;
  select * into v from public.mc_always_on_settings where owner = v_owner for update;
  v_was_timers := v.timers_enabled;

  for v_key, v_value in select e.key, e.value from pg_catalog.jsonb_each(p_settings) e loop
    if v_key in ('inboxEnabled', 'timersEnabled', 'outboxEnabled') then
      if pg_catalog.jsonb_typeof(v_value) is distinct from 'boolean' then
        raise exception using errcode = '22023', message = 'Invalid setting: ' || v_key;
      end if;
      case v_key
        when 'inboxEnabled' then v.inbox_enabled := (v_value #>> '{}')::boolean;
        when 'timersEnabled' then v.timers_enabled := (v_value #>> '{}')::boolean;
        else v.outbox_enabled := (v_value #>> '{}')::boolean;
      end case;
    elsif v_key in ('hubBatchSeconds', 'emailBatchSeconds', 'dedupHours', 'urgentDailyCap') then
      if pg_catalog.jsonb_typeof(v_value) is distinct from 'number' then
        raise exception using errcode = '22023', message = 'Invalid setting: ' || v_key;
      end if;
      v_number := (v_value #>> '{}')::numeric;
      if v_number <> pg_catalog.trunc(v_number) or v_number not between
        (case v_key when 'dedupHours' then 1 when 'urgentDailyCap' then 1 else 0 end) and
        (case v_key when 'hubBatchSeconds' then 300 when 'emailBatchSeconds' then 900 when 'dedupHours' then 168 else 50 end) then
        raise exception using errcode = '22023', message = 'Invalid setting: ' || v_key;
      end if;
      case v_key
        when 'hubBatchSeconds' then v.hub_batch_seconds := v_number::integer;
        when 'emailBatchSeconds' then v.email_batch_seconds := v_number::integer;
        when 'dedupHours' then v.dedup_hours := v_number::integer;
        else v.urgent_daily_cap := v_number::integer;
      end case;
    elsif v_key in ('digestTime', 'quietStart', 'quietEnd') then
      if v_value = 'null'::jsonb and v_key <> 'digestTime' then
        v_text := null;
      elsif pg_catalog.jsonb_typeof(v_value) is distinct from 'string'
        or (v_value #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception using errcode = '22023', message = 'Invalid setting: ' || v_key;
      else
        v_text := v_value #>> '{}';
      end if;
      case v_key
        when 'digestTime' then v.digest_time := v_text::time;
        when 'quietStart' then v.quiet_start := v_text::time;
        else v.quiet_end := v_text::time;
      end case;
    elsif v_key = 'timezone' then
      v_text := v_value #>> '{}';
      if pg_catalog.jsonb_typeof(v_value) is distinct from 'string' or v_text !~ '^[A-Za-z][A-Za-z0-9_+/-]{0,63}$'
        or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_text) then
        raise exception using errcode = '22023', message = 'Invalid setting: timezone';
      end if;
      v.timezone := v_text;
    else
      if v_value = 'null'::jsonb then
        v.muted_until := null;
      elsif pg_catalog.jsonb_typeof(v_value) is distinct from 'string'
        or (v_value #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$' then
        raise exception using errcode = '22023', message = 'Invalid setting: mutedUntil';
      else
        begin
          v.muted_until := (v_value #>> '{}')::timestamptz;
        exception when invalid_datetime_format or datetime_field_overflow then
          raise exception using errcode = '22023', message = 'Invalid setting: mutedUntil';
        end;
        if v.muted_until > pg_catalog.now() + interval '7 days' then
          raise exception using errcode = '22023', message = 'Invalid setting: mutedUntil';
        end if;
      end if;
    end if;
  end loop;

  if (v.quiet_start is null) is distinct from (v.quiet_end is null) then
    raise exception using errcode = '22023', message = 'Set both quietStart and quietEnd or clear both';
  end if;

  insert into public.mc_always_on_settings as s (
    owner, inbox_enabled, hub_batch_seconds, email_batch_seconds, dedup_hours, timers_enabled, timers_adopted_at,
    outbox_enabled, digest_time, timezone, quiet_start, quiet_end, urgent_daily_cap, muted_until, last_digest_on, updated_at
  ) values (
    v_owner, v.inbox_enabled, v.hub_batch_seconds, v.email_batch_seconds, v.dedup_hours, v.timers_enabled, v.timers_adopted_at,
    v.outbox_enabled, v.digest_time, v.timezone, v.quiet_start, v.quiet_end, v.urgent_daily_cap, v.muted_until,
    v.last_digest_on, pg_catalog.now()
  )
  on conflict (owner) do update set
    inbox_enabled = excluded.inbox_enabled, hub_batch_seconds = excluded.hub_batch_seconds,
    email_batch_seconds = excluded.email_batch_seconds, dedup_hours = excluded.dedup_hours,
    timers_enabled = excluded.timers_enabled, outbox_enabled = excluded.outbox_enabled,
    digest_time = excluded.digest_time, timezone = excluded.timezone, quiet_start = excluded.quiet_start,
    quiet_end = excluded.quiet_end, urgent_daily_cap = excluded.urgent_daily_cap, muted_until = excluded.muted_until,
    updated_at = excluded.updated_at;

  if v.timers_enabled and not v_was_timers and to_regprocedure('public.mc_timers_adopt(uuid)') is not null then
    perform public.mc_timers_adopt(v_owner);
  end if;

  return public.mc_always_on_json(public.mc_always_on_get(v_owner));
end;
$function$;

revoke all on function public.mc_always_on_settings_save(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_always_on_settings_save(jsonb) to authenticated;

-- =============================================================================
-- 5. Atomic client note acceptance (mc_memory_accept_proposal)
-- =============================================================================

create or replace function public.mc_memory_accept_proposal(p_id uuid, p_content text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_owner uuid := auth.uid();
  v_prop public.mc_memories%rowtype;
  v_new public.mc_memories%rowtype;
  v_content text;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_id is null then
    raise exception using errcode = 'P0002', message = 'Memory not found';
  end if;

  select * into v_prop
  from public.mc_memories
  where id = p_id and owner = v_owner and subject_kind is null
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Memory not found';
  end if;
  if v_prop.status <> 'proposed' then
    raise exception using errcode = 'MC409', message = 'Only a proposed memory can be accepted';
  end if;

  if p_content is not null then
    v_content := pg_catalog.btrim(p_content);
  else
    v_content := v_prop.content;
  end if;
  if v_content is null or pg_catalog.char_length(v_content) not between 10 and 500
    or v_content ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Invalid memory';
  end if;

  -- Archive the proposal first in this same transaction so duplicate check only blocks against other open/active rows.
  update public.mc_memories
  set status = 'archived', archived_at = pg_catalog.clock_timestamp()
  where id = v_prop.id;

  if exists (
    select 1 from public.mc_memories
    where owner = v_owner and status in ('proposed', 'active') and subject_kind is null
      and engagement_id is not distinct from v_prop.engagement_id
      and pg_catalog.lower(content) = pg_catalog.lower(v_content)
  ) then
    raise exception using errcode = 'MC409', message = 'That memory already exists';
  end if;

  insert into public.mc_memories (
    owner, engagement_id, profile, kind, content,
    source_mission_id, source_assignment_id,
    status, accepted_by
  ) values (
    v_owner, v_prop.engagement_id, 'owner', v_prop.kind, v_content,
    v_prop.source_mission_id, v_prop.source_assignment_id,
    'active', 'owner'
  )
  returning * into v_new;

  return pg_catalog.jsonb_build_object(
    'id', v_new.id,
    'engagementId', v_new.engagement_id,
    'profile', v_new.profile,
    'kind', v_new.kind,
    'content', v_new.content,
    'status', v_new.status,
    'acceptedBy', v_new.accepted_by,
    'missionId', v_new.source_mission_id,
    'assignmentId', v_new.source_assignment_id,
    'createdAt', v_new.created_at,
    'archivedAt', v_new.archived_at
  );
end;
$fn$;

revoke all on function public.mc_memory_accept_proposal(uuid, text) from public, anon, service_role;
grant execute on function public.mc_memory_accept_proposal(uuid, text) to authenticated;

-- =============================================================================
-- 6. Content library real archive
-- =============================================================================

alter table public.mc_library_items
  add column if not exists archived_at timestamptz;

create or replace function public.mc_library_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  return pg_catalog.jsonb_build_object(
    'engagements', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', e.id, 'client', e.client, 'project', e.project) order by e.client, e.project) from public.engagements e where e.owner = v_owner), '[]'::jsonb),
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id, 'engagementId', i.engagement_id, 'departments', i.departments,
      'currentVersion', i.current_version, 'updatedAt', i.updated_at,
      'versions', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'version', v.version, 'title', v.title, 'kind', v.kind, 'content', v.content, 'createdAt', v.created_at
      ) order by v.version desc) from public.mc_library_versions v where v.item_id = i.id)
    ) order by i.updated_at desc) from public.mc_library_items i where i.owner = v_owner and i.archived_at is null), '[]'::jsonb)
  );
end $$;

create or replace function public.mc_library_archive(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_id is null then raise exception 'Item not found' using errcode = 'P0002'; end if;

  update public.mc_library_items
  set archived_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.now()
  where id = p_id and owner = v_owner and archived_at is null;
  if not found then raise exception 'Item not found' using errcode = 'P0002'; end if;

  return public.mc_library_snapshot();
end $$;

create or replace function public.mc_library_apply(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_action text := p_command->>'action';
  v_id uuid;
  v_scope uuid;
  v_current integer;
  v_source integer;
  v_title text;
  v_kind text;
  v_content text;
  v_departments text[] := '{}'::text[];
  v_has_departments boolean := p_command ? 'departments';
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  if v_action = 'archive' then
    return public.mc_library_archive((p_command->>'id')::uuid);
  end if;

  if v_has_departments then
    if pg_catalog.jsonb_typeof(p_command->'departments') is distinct from 'array'
      or pg_catalog.jsonb_array_length(p_command->'departments') > 10 then
      raise exception 'Invalid departments' using errcode = '22023';
    end if;
    if exists (
      select 1 from pg_catalog.jsonb_array_elements(p_command->'departments') d
      where pg_catalog.jsonb_typeof(d) is distinct from 'string'
        or not exists (select 1 from public.mc_agents g
          where g.owner = v_owner and g.slug = (d #>> '{}') and g.status <> 'retired')
    ) then
      raise exception 'Invalid departments' using errcode = '22023';
    end if;
    select coalesce(pg_catalog.array_agg(distinct (d #>> '{}')), '{}'::text[])
    into v_departments
    from pg_catalog.jsonb_array_elements(p_command->'departments') d;
  end if;

  if v_action = 'create' then
    v_scope := nullif(p_command->>'engagementId', '')::uuid;
    if v_scope is not null then
      perform 1 from public.engagements where id = v_scope and owner = v_owner for key share;
      if not found then raise exception 'Engagement not found' using errcode = 'P0002'; end if;
    end if;
    v_title := pg_catalog.btrim(p_command->>'title');
    v_kind := p_command->>'kind';
    v_content := pg_catalog.btrim(p_command->>'content');
    if coalesce(pg_catalog.char_length(v_title), 0) not between 1 and 200
      or v_kind not in ('sop', 'artifact')
      or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 16000 then
      raise exception 'Invalid content' using errcode = '22023';
    end if;
    insert into public.mc_library_items(owner, engagement_id, departments)
    values(v_owner, v_scope, v_departments) returning id into v_id;
    insert into public.mc_library_versions(item_id, version, title, kind, content)
    values(v_id, 1, v_title, v_kind, v_content);
  elsif v_action in ('save', 'restore') then
    v_id := (p_command->>'id')::uuid;
    select current_version into v_current
    from public.mc_library_items
    where id = v_id and owner = v_owner and archived_at is null
    for update;
    if not found then raise exception 'Item not found' using errcode = 'P0002'; end if;
    if v_current <> (p_command->>'expectedVersion')::integer then raise exception 'Version conflict' using errcode = 'MC409'; end if;
    if v_action = 'restore' then
      v_source := (p_command->>'version')::integer;
      select title, kind, content into v_title, v_kind, v_content
      from public.mc_library_versions where item_id = v_id and version = v_source;
      if not found then raise exception 'Version not found' using errcode = 'P0002'; end if;
    else
      v_title := pg_catalog.btrim(p_command->>'title');
      v_kind := p_command->>'kind';
      v_content := pg_catalog.btrim(p_command->>'content');
      if coalesce(pg_catalog.char_length(v_title), 0) not between 1 and 200
        or v_kind not in ('sop', 'artifact')
        or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 16000 then
        raise exception 'Invalid content' using errcode = '22023';
      end if;
    end if;
    insert into public.mc_library_versions(item_id, version, title, kind, content)
    values(v_id, v_current + 1, v_title, v_kind, v_content);
    update public.mc_library_items
    set current_version = v_current + 1,
      departments = case when v_action = 'save' and v_has_departments then v_departments else departments end,
      updated_at = pg_catalog.now()
    where id = v_id;
  else
    raise exception 'Invalid command' using errcode = '22023';
  end if;
  return public.mc_library_snapshot();
end $$;

create or replace function public.mc_worker_continuity(p_mission uuid, p_assignee text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'library', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', item.id,
        'version', item.current_version,
        'title', item.title,
        'kind', item.kind,
        'content', pg_catalog.left(item.content, 2000),
        'departments', item.departments,
        'scope', case when item.engagement_id is null then 'general' else 'engagement' end
      ) order by item.rank desc, item.updated_at desc, item.id)
      from (
        select i.id, i.current_version, i.engagement_id, i.departments, i.updated_at,
          v.title, v.kind, v.content,
          pg_catalog.ts_rank(
            v.search_vector,
            pg_catalog.websearch_to_tsquery('english', coalesce(m.title, '') || ' ' || coalesce(m.objective, ''))
          ) as rank
        from public.mc_library_items i
        join public.mc_library_versions v on v.item_id = i.id and v.version = i.current_version
        where i.owner = m.owner
          and i.archived_at is null
          and (i.engagement_id is null or i.engagement_id = m.engagement_id)
          and (pg_catalog.cardinality(i.departments) = 0 or p_assignee is null or p_assignee = any(i.departments))
        order by rank desc, i.updated_at desc, i.id
        limit 10
      ) item
    ), '[]'::jsonb),
    'engagementHistory', case
      when m.engagement_id is null then '[]'::jsonb
      else coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'missionTitle', hist.mission_title,
          'stepKey', hist.step_key,
          'department', hist.department,
          'summary', pg_catalog.left(coalesce(hist.summary, ''), 500),
          'acceptedAt', hist.accepted_at
        ) order by hist.accepted_at desc, hist.assignment_id desc)
        from (
          select m2.title as mission_title, a2.step_key, a2.department,
            a2.artifact ->> 'summary' as summary, a2.updated_at as accepted_at, a2.id as assignment_id
          from public.mc_assignments a2
          join public.mc_missions m2 on m2.id = a2.mission_id
          where m2.owner = m.owner
            and m2.engagement_id = m.engagement_id
            and m2.id <> m.id
            and a2.status = 'accepted'
          order by a2.updated_at desc, a2.id desc
          limit 5
        ) hist
      ), '[]'::jsonb)
    end
  )
  from public.mc_missions m where m.id = p_mission
$$;

revoke all on function public.mc_library_snapshot(), public.mc_library_apply(jsonb), public.mc_library_archive(uuid) from public, anon, service_role;
grant execute on function public.mc_library_snapshot(), public.mc_library_apply(jsonb), public.mc_library_archive(uuid) to authenticated;
revoke all on function public.mc_worker_continuity(uuid, text) from public, anon, authenticated;
grant execute on function public.mc_worker_continuity(uuid, text) to service_role;

-- =============================================================================
-- 7. Client Desk fixes: cd_snapshot, cd_apply, cd_lead_ingest
-- =============================================================================

create or replace function public.cd_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  return pg_catalog.jsonb_build_object(
    'ingestKeySet', exists(select 1 from public.cd_ingest_keys k where k.owner = v_owner),
    'leads', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', l.id, 'leadKey', l.lead_key, 'name', l.name, 'company', l.company, 'email', l.email,
      'source', l.source, 'channel', l.channel, 'note', l.note, 'isSample', l.is_sample,
      'status', l.status, 'engagementId', l.engagement_id, 'receivedAt', l.received_at, 'updatedAt', l.updated_at
    ) order by l.received_at desc) from (
      select * from public.cd_leads where owner = v_owner order by received_at desc limit 500
    ) l), '[]'::jsonb),
    'outreach', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', o.id, 'leadId', o.lead_id, 'name', o.name, 'relationship', o.relationship, 'company', o.company,
      'likelyProblem', o.likely_problem, 'channel', o.channel, 'status', o.status, 'lastTouch', o.last_touch,
      'nextAction', o.next_action, 'nextActionOn', o.next_action_on, 'isSample', o.is_sample, 'engagementId', o.engagement_id,
      'updatedAt', o.updated_at
    ) order by o.next_action_on nulls last, o.updated_at desc) from (
      select * from public.cd_outreach where owner = v_owner order by next_action_on nulls last, updated_at desc limit 500
    ) o), '[]'::jsonb),
    'scorecard', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'day', s.day, 'outreachSent', s.outreach_sent, 'replies', s.replies, 'callsBooked', s.calls_booked,
      'proposalsSent', s.proposals_sent, 'upworkProposals', s.upwork_proposals, 'note', s.note
    ) order by s.day desc) from (
      select * from public.cd_scorecard where owner = v_owner order by day desc limit 60
    ) s), '[]'::jsonb),
    'upwork', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', u.id, 'jobTitle', u.job_title, 'jobUrl', u.job_url, 'sentOn', u.sent_on, 'connects', u.connects,
      'bid', u.bid, 'status', u.status, 'note', u.note, 'updatedAt', u.updated_at
    ) order by u.sent_on desc, u.created_at desc) from (
      select * from public.cd_upwork_proposals where owner = v_owner order by sent_on desc limit 300
    ) u), '[]'::jsonb),
    'engagements', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', e.id,
      'client', e.client,
      'project', e.project,
      'stage', e.checks ->> 'stage',
      'updatedAt', e.updated_at,
      'kickoffMissionId', (
        select m.id from public.mc_missions m
        where m.owner = v_owner
          and m.engagement_id = e.id
          and m.template = 'client_kickoff'
          and m.lifecycle = 'active'
          and exists (select 1 from public.mc_assignments a where a.mission_id = m.id and a.status <> 'accepted')
        order by m.created_at desc, m.id desc
        limit 1
      )
    ) order by e.updated_at desc, e.id) from public.engagements e where e.owner = v_owner), '[]'::jsonb)
  );
end $$;

create or replace function public.cd_apply(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_action text := p_command->>'action';
  v_id uuid;
  v_lead public.cd_leads%rowtype;
  v_out public.cd_outreach%rowtype;
  v_engagement uuid;
  v_row_count bigint;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  if v_action = 'set_ingest_key' then
    if coalesce(p_command->>'key', '') !~ '^[a-f0-9]{64}$' then raise exception 'Invalid key' using errcode = '22023'; end if;
    insert into public.cd_ingest_keys(owner, key_digest)
    values (v_owner, pg_catalog.sha256(pg_catalog.convert_to(p_command->>'key', 'UTF8')))
    on conflict (owner) do update set key_digest = excluded.key_digest, created_at = pg_catalog.now();

  elsif v_action = 'lead_add' then
    insert into public.cd_leads(owner, lead_key, name, company, email, source, channel, note)
    values (
      v_owner, 'manual:' || pg_catalog.gen_random_uuid()::text,
      public.cd_text(p_command, 'name', 160), public.cd_text(p_command, 'company', 160),
      public.cd_text(p_command, 'email', 254), 'manual', public.cd_text(p_command, 'channel', 60),
      public.cd_text(p_command, 'note', 2000)
    );

  elsif v_action = 'lead_edit' then
    if public.cd_text(p_command, 'name', 160) is null then
      raise exception 'Name is required' using errcode = '22023';
    end if;
    update public.cd_leads set
      name = public.cd_text(p_command, 'name', 160),
      company = case when p_command ? 'company' then public.cd_text(p_command, 'company', 160) else company end,
      email = case when p_command ? 'email' then public.cd_text(p_command, 'email', 254) else email end,
      channel = case when p_command ? 'channel' then public.cd_text(p_command, 'channel', 60) else channel end,
      note = case when p_command ? 'note' then public.cd_text(p_command, 'note', 2000) else note end,
      status = coalesce(nullif(p_command->>'status', ''), status),
      updated_at = pg_catalog.now()
    where id = (p_command->>'id')::uuid and owner = v_owner;
    get diagnostics v_row_count = row_count;
    if v_row_count = 0 then raise exception 'Lead not found' using errcode = 'P0002'; end if;

  elsif v_action = 'lead_status' then
    update public.cd_leads set status = p_command->>'status', updated_at = pg_catalog.now()
    where id = (p_command->>'id')::uuid and owner = v_owner;
    get diagnostics v_row_count = row_count;
    if v_row_count = 0 then raise exception 'Lead not found' using errcode = 'P0002'; end if;

  elsif v_action = 'lead_to_outreach' then
    select * into v_lead from public.cd_leads where id = (p_command->>'id')::uuid and owner = v_owner for update;
    if not found then raise exception 'Lead not found' using errcode = 'P0002'; end if;
    if not exists(select 1 from public.cd_outreach where owner = v_owner and lead_id = v_lead.id) then
      insert into public.cd_outreach(owner, lead_id, engagement_id, name, company, channel, likely_problem, is_sample, next_action, next_action_on)
      values (v_owner, v_lead.id, v_lead.engagement_id, v_lead.name, v_lead.company, v_lead.channel, pg_catalog.left(v_lead.note, 500), v_lead.is_sample,
              'First message', (pg_catalog.now() at time zone 'Asia/Manila')::date);
    elsif v_lead.engagement_id is not null then
      update public.cd_outreach set engagement_id = v_lead.engagement_id, updated_at = pg_catalog.now()
      where owner = v_owner and lead_id = v_lead.id and engagement_id is null;
    end if;
    update public.cd_leads set status = 'qualified', updated_at = pg_catalog.now() where id = v_lead.id and status = 'new';

  elsif v_action = 'lead_delete' then
    delete from public.cd_leads where id = (p_command->>'id')::uuid and owner = v_owner;
    get diagnostics v_row_count = row_count;
    if v_row_count = 0 then raise exception 'Lead not found' using errcode = 'P0002'; end if;

  elsif v_action = 'lead_to_client' then
    select * into v_lead from public.cd_leads where id = (p_command->>'id')::uuid and owner = v_owner for update;
    if not found then raise exception 'Lead not found' using errcode = 'P0002'; end if;

    select e.id into v_engagement from public.engagements e
    where e.id = v_lead.engagement_id and e.owner = v_owner;
    if v_engagement is null then
      select e.id into v_engagement
      from public.cd_outreach o
      join public.engagements e on e.id = o.engagement_id and e.owner = v_owner
      where o.owner = v_owner and o.lead_id = v_lead.id
      order by o.updated_at desc
      limit 1;
    end if;
    if v_engagement is null then
      insert into public.engagements(owner, client, project)
      values (v_owner, pg_catalog.left(coalesce(nullif(pg_catalog.btrim(v_lead.company), ''), v_lead.name), 200), 'First project')
      returning id into v_engagement;
    end if;

    update public.cd_leads set engagement_id = v_engagement, status = 'won', updated_at = pg_catalog.now() where id = v_lead.id;
    update public.cd_outreach set engagement_id = v_engagement, status = 'won', updated_at = pg_catalog.now()
    where owner = v_owner and lead_id = v_lead.id;

    update public.mc_missions m
    set engagement_id = v_engagement, updated_at = pg_catalog.clock_timestamp()
    where m.owner = v_owner
      and m.engagement_id is null
      and exists (
        select 1 from public.mc_inbox i
        left join public.mc_inbox d on d.id = i.duplicate_of
        where i.owner = v_owner
          and coalesce(i.mission_id, d.mission_id) = m.id
          and i.payload ->> 'leadId' = v_lead.id::text
      );

  elsif v_action = 'outreach_to_client' then
    select * into v_out from public.cd_outreach where id = (p_command->>'id')::uuid and owner = v_owner for update;
    if not found then raise exception 'Outreach row not found' using errcode = 'P0002'; end if;

    if v_out.lead_id is not null then
      select * into v_lead from public.cd_leads where id = v_out.lead_id and owner = v_owner for update;
    end if;

    select e.id into v_engagement from public.engagements e
    where e.id = v_out.engagement_id and e.owner = v_owner;
    if v_engagement is null and v_lead.id is not null then
      select e.id into v_engagement from public.engagements e
      where e.id = v_lead.engagement_id and e.owner = v_owner;
    end if;
    if v_engagement is null and v_out.lead_id is not null then
      select e.id into v_engagement
      from public.cd_outreach o
      join public.engagements e on e.id = o.engagement_id and e.owner = v_owner
      where o.owner = v_owner and o.lead_id = v_out.lead_id
      order by o.updated_at desc
      limit 1;
    end if;
    if v_engagement is null then
      insert into public.engagements(owner, client, project)
      values (v_owner, pg_catalog.left(coalesce(nullif(pg_catalog.btrim(v_out.company), ''), v_out.name), 200), 'First project')
      returning id into v_engagement;
    end if;

    update public.cd_outreach set engagement_id = v_engagement, status = 'won', updated_at = pg_catalog.now()
    where id = v_out.id or (v_out.lead_id is not null and owner = v_owner and lead_id = v_out.lead_id);
    if v_out.lead_id is not null then
      update public.cd_leads set engagement_id = v_engagement, status = 'won', updated_at = pg_catalog.now()
      where id = v_out.lead_id and owner = v_owner;

      update public.mc_missions m
      set engagement_id = v_engagement, updated_at = pg_catalog.clock_timestamp()
      where m.owner = v_owner
        and m.engagement_id is null
        and exists (
          select 1 from public.mc_inbox i
          left join public.mc_inbox d on d.id = i.duplicate_of
          where i.owner = v_owner
            and coalesce(i.mission_id, d.mission_id) = m.id
            and i.payload ->> 'leadId' = v_out.lead_id::text
        );
    end if;

  elsif v_action = 'outreach_save' then
    v_id := nullif(p_command->>'id', '')::uuid;
    if v_id is null then
      insert into public.cd_outreach(owner, name, relationship, company, likely_problem, channel, status, last_touch, next_action, next_action_on)
      values (
        v_owner, public.cd_text(p_command, 'name', 160), public.cd_text(p_command, 'relationship', 120),
        public.cd_text(p_command, 'company', 160), public.cd_text(p_command, 'likelyProblem', 500),
        public.cd_text(p_command, 'channel', 60), coalesce(p_command->>'status', 'to_contact'),
        nullif(p_command->>'lastTouch', '')::date, public.cd_text(p_command, 'nextAction', 300),
        nullif(p_command->>'nextActionOn', '')::date
      );
    else
      update public.cd_outreach set
        name = public.cd_text(p_command, 'name', 160), relationship = public.cd_text(p_command, 'relationship', 120),
        company = public.cd_text(p_command, 'company', 160), likely_problem = public.cd_text(p_command, 'likelyProblem', 500),
        channel = public.cd_text(p_command, 'channel', 60), status = coalesce(p_command->>'status', status),
        last_touch = nullif(p_command->>'lastTouch', '')::date, next_action = public.cd_text(p_command, 'nextAction', 300),
        next_action_on = nullif(p_command->>'nextActionOn', '')::date, updated_at = pg_catalog.now()
      where id = v_id and owner = v_owner;
      get diagnostics v_row_count = row_count;
      if v_row_count = 0 then raise exception 'Outreach row not found' using errcode = 'P0002'; end if;
    end if;

  elsif v_action = 'outreach_delete' then
    delete from public.cd_outreach where id = (p_command->>'id')::uuid and owner = v_owner;
    get diagnostics v_row_count = row_count;
    if v_row_count = 0 then raise exception 'Outreach row not found' using errcode = 'P0002'; end if;

  elsif v_action = 'scorecard_save' then
    insert into public.cd_scorecard(owner, day, outreach_sent, replies, calls_booked, proposals_sent, upwork_proposals, note)
    values (
      v_owner, (p_command->>'day')::date, coalesce((p_command->>'outreachSent')::integer, 0),
      coalesce((p_command->>'replies')::integer, 0), coalesce((p_command->>'callsBooked')::integer, 0),
      coalesce((p_command->>'proposalsSent')::integer, 0), coalesce((p_command->>'upworkProposals')::integer, 0),
      public.cd_text(p_command, 'note', 1000)
    )
    on conflict (owner, day) do update set
      outreach_sent = excluded.outreach_sent, replies = excluded.replies, calls_booked = excluded.calls_booked,
      proposals_sent = excluded.proposals_sent, upwork_proposals = excluded.upwork_proposals,
      note = excluded.note, updated_at = pg_catalog.now();

  elsif v_action in ('upwork_save', 'upwork_edit') then
    v_id := nullif(p_command->>'id', '')::uuid;
    if v_action = 'upwork_edit' and v_id is null then
      raise exception 'Proposal id is required' using errcode = '22023';
    end if;
    if v_id is null then
      insert into public.cd_upwork_proposals(owner, job_title, job_url, sent_on, connects, bid, status, note)
      values (
        v_owner, public.cd_text(p_command, 'jobTitle', 200), public.cd_text(p_command, 'jobUrl', 500),
        coalesce(nullif(p_command->>'sentOn', '')::date, (pg_catalog.now() at time zone 'Asia/Manila')::date),
        nullif(p_command->>'connects', '')::integer, public.cd_text(p_command, 'bid', 60),
        coalesce(p_command->>'status', 'sent'), public.cd_text(p_command, 'note', 1000)
      );
    else
      if public.cd_text(p_command, 'jobTitle', 200) is null then
        raise exception 'Job title is required' using errcode = '22023';
      end if;
      update public.cd_upwork_proposals set
        job_title = public.cd_text(p_command, 'jobTitle', 200),
        job_url = case when p_command ? 'jobUrl' then public.cd_text(p_command, 'jobUrl', 500) else job_url end,
        sent_on = coalesce(nullif(p_command->>'sentOn', '')::date, sent_on),
        connects = case when p_command ? 'connects' then nullif(p_command->>'connects', '')::integer else connects end,
        bid = case when p_command ? 'bid' then public.cd_text(p_command, 'bid', 60) else bid end,
        status = coalesce(nullif(p_command->>'status', ''), status),
        note = case when p_command ? 'note' then public.cd_text(p_command, 'note', 1000) else note end,
        updated_at = pg_catalog.now()
      where id = v_id and owner = v_owner;
      get diagnostics v_row_count = row_count;
      if v_row_count = 0 then raise exception 'Proposal not found' using errcode = 'P0002'; end if;
    end if;

  elsif v_action = 'upwork_delete' then
    delete from public.cd_upwork_proposals where id = (p_command->>'id')::uuid and owner = v_owner;
    get diagnostics v_row_count = row_count;
    if v_row_count = 0 then raise exception 'Proposal not found' using errcode = 'P0002'; end if;

  else
    raise exception 'Unknown action' using errcode = '22023';
  end if;

  return public.cd_snapshot();
end $$;

-- Machine entry point for lead sources (n8n, forms) called via /api/client-desk/leads using the anon key.
-- Access is gated by verifying the 64-char hex p_key's SHA-256 digest against public.cd_ingest_keys;
-- invalid or missing keys raise 42501 and anon has no direct table privileges.
create or replace function public.cd_lead_ingest(p_key text, p_lead jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_id uuid;
  v_accepted boolean;
begin
  select owner into v_owner from public.cd_ingest_keys
  where p_key ~ '^[a-f0-9]{64}$' and key_digest = pg_catalog.sha256(pg_catalog.convert_to(p_key, 'UTF8'));
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  insert into public.cd_leads(owner, lead_key, name, company, email, source, channel, note, is_sample)
  values (
    v_owner, p_lead->>'leadKey', public.cd_text(p_lead, 'name', 160), public.cd_text(p_lead, 'company', 160),
    public.cd_text(p_lead, 'email', 254), coalesce(public.cd_text(p_lead, 'source', 60), 'webhook'),
    public.cd_text(p_lead, 'channel', 60), public.cd_text(p_lead, 'note', 2000),
    coalesce((p_lead->>'isSample')::boolean, false)
  )
  on conflict (owner, lead_key) do nothing
  returning id into v_id;

  v_accepted := v_id is not null;
  if v_id is null then
    select l.id into v_id from public.cd_leads l
    where l.owner = v_owner and l.lead_key = p_lead ->> 'leadKey';
  end if;

  return pg_catalog.jsonb_build_object('accepted', v_accepted, 'duplicate', not v_accepted, 'leadId', v_id);
end $$;

revoke all on function public.cd_snapshot() from public, anon;
revoke all on function public.cd_apply(jsonb) from public, anon;
revoke all on function public.cd_lead_ingest(text, jsonb) from public, authenticated;
grant execute on function public.cd_snapshot() to authenticated;
grant execute on function public.cd_apply(jsonb) to authenticated;
grant execute on function public.cd_lead_ingest(text, jsonb) to anon;

-- =============================================================================
-- 8. Cancel pending follow-up timers when a mission is canceled
-- =============================================================================

create or replace function public.mc_timers_on_mission_cancel()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_timer public.mc_timers%rowtype;
begin
  for v_timer in
    update public.mc_timers
    set status = 'canceled', updated_at = pg_catalog.clock_timestamp()
    where mission_id = new.id and kind = 'follow_up' and status = 'pending'
    returning *
  loop
    insert into public.mc_mission_events (mission_id, action, actor, note)
    values (new.id, 'follow_up_canceled', 'control_plane',
      'Follow-up canceled with the mission: ' || coalesce(v_timer.note, v_timer.title));
  end loop;
  return new;
end;
$function$;

revoke all on function public.mc_timers_on_mission_cancel() from public, anon, authenticated, service_role;
drop trigger if exists mc_timers_mission_cancel on public.mc_missions;
create trigger mc_timers_mission_cancel after update of lifecycle on public.mc_missions
for each row when (old.lifecycle is distinct from new.lifecycle and new.lifecycle = 'canceled')
execute function public.mc_timers_on_mission_cancel();

-- =============================================================================
-- 9. Legacy mc_ingest_business_event merge parity & locking
-- =============================================================================

create or replace function public.mc_ingest_business_event(p_owner uuid, p_credential text, p_event jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_credential public.mc_event_credentials%rowtype;
  v_event public.mc_business_events%rowtype;
  v_template public.mc_mission_templates%rowtype;
  v_type text := p_event ->> 'type';
  v_event_id text := p_event ->> 'eventId';
  v_summary text := pg_catalog.btrim(p_event ->> 'summary');
  v_references jsonb := p_event -> 'references';
  v_occurred_at timestamptz;
  v_template_key text;
  v_expected_source text;
  v_priority text;
  v_title text;
  v_mission uuid;
  v_context text;
  v_workflow_ref text;
  v_workflow_id text;
  v_open_mission uuid;
begin
  if p_owner is null or p_credential is null or p_credential !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '28000', message = 'Invalid intake credential';
  end if;
  select * into v_credential from public.mc_event_credentials
  where owner = p_owner and revoked_at is null
    and key_digest = pg_catalog.sha256(pg_catalog.convert_to(p_credential, 'UTF8'))
  for share;
  if not found then
    raise exception using errcode = '28000', message = 'Invalid intake credential';
  end if;

  if pg_catalog.jsonb_typeof(p_event) is distinct from 'object' or pg_catalog.pg_column_size(p_event) > 8192
    or p_event - array['type', 'eventId', 'occurredAt', 'summary', 'references'] <> '{}'::jsonb
    or pg_catalog.jsonb_typeof(p_event -> 'type') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'eventId') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'occurredAt') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'summary') is distinct from 'string'
    or pg_catalog.jsonb_typeof(v_references) is distinct from 'array'
    or v_event_id !~ '^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$'
    or pg_catalog.char_length(v_summary) not between 1 and 1200
    or v_summary ~ '[[:cntrl:]]'
    or p_event ->> 'occurredAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
  then
    raise exception using errcode = '22023', message = 'Invalid business event';
  end if;

  if pg_catalog.jsonb_array_length(v_references) not between 1 and 5 or exists (
    select 1 from pg_catalog.jsonb_array_elements(v_references) r(reference)
    where pg_catalog.jsonb_typeof(r.reference) <> 'string'
      or r.reference #>> '{}' !~ '^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$'
  ) then
    raise exception using errcode = '22023', message = 'Invalid source references';
  end if;
  v_occurred_at := (p_event ->> 'occurredAt')::timestamptz;

  v_template_key := case v_type
    when 'crm.lead_received' then 'lead_review'
    when 'crm.deal_won' then 'client_kickoff'
    when 'crm.proposal_requested' then 'proposal_review'
    when 'crm.scope_changed' then 'scope_change'
    when 'crm.renewal_due' then 'renewal_review'
    when 'clickup.milestone_completed' then 'milestone_billing'
    when 'service.issue_opened' then 'client_issue'
    when 'incident.workflow_failed' then 'automation_recovery'
    when 'billing.payment_received' then 'milestone_billing'
    when 'billing.payment_failed' then 'milestone_billing'
    when 'contract.signed' then 'client_kickoff'
    when 'onboarding.form_submitted' then 'client_kickoff'
    when 'sales.call_booked' then 'pre_call_brief'
    when 'sales.call_completed' then 'post_call_proposal'
    when 'support.ticket_received' then 'support_triage'
  end;
  if v_template_key is null then
    raise exception using errcode = '22023', message = 'Unsupported business event';
  end if;

  v_expected_source := case
    when v_type = 'contract.signed' then 'esign'
    else pg_catalog.split_part(v_type, '.', 1)
  end;

  if v_credential.source <> v_expected_source
    or (v_credential.engagement_id is null and v_template_key not in (
      'lead_review', 'automation_recovery', 'pre_call_brief', 'post_call_proposal', 'support_triage'
    ))
    or (v_credential.engagement_id is not null and not exists (
      select 1 from public.engagements where owner = p_owner and id = v_credential.engagement_id
    )) then
    raise exception using errcode = '42501', message = 'Event is outside the credential scope';
  end if;

  insert into public.mc_business_events (
    owner, engagement_id, source, source_event_id, event_type, occurred_at, summary, source_references, target_agent_id
  ) values (
    p_owner, v_credential.engagement_id, v_credential.source, v_event_id, v_type, v_occurred_at, v_summary, v_references,
    (select g.id from public.mc_agents g where g.id = v_credential.target_agent_id and g.kind = 'worker' and g.status <> 'retired')
  )
  on conflict (owner, source, engagement_id, source_event_id) do nothing
  returning * into v_event;

  if not found then
    select * into strict v_event from public.mc_business_events
    where owner = p_owner and source = v_credential.source
      and engagement_id is not distinct from v_credential.engagement_id and source_event_id = v_event_id;
    if v_event.event_type <> v_type or v_event.occurred_at <> v_occurred_at
      or v_event.summary <> v_summary or v_event.source_references <> v_references then
      raise exception using errcode = 'MC409', message = 'Event ID already exists with different facts';
    end if;

    return pg_catalog.jsonb_build_object('eventId', v_event.id, 'missionId', coalesce(v_event.mission_id, (
      select x.mission_id from public.mc_mission_events x
      join public.mc_missions m on m.id = x.mission_id and m.owner = p_owner
      where x.action = 'repeat_failure' and x.artifact ->> 'reference' = v_event_id
      order by x.created_at desc limit 1
    )), 'duplicate', true);
  end if;

  -- A workflow that keeps failing reuses its open recovery mission (from mc_business_events or mc_inbox).
  if v_type = 'incident.workflow_failed' then
    select r.reference into v_workflow_ref
    from pg_catalog.jsonb_array_elements_text(v_references) r(reference)
    where r.reference like 'n8n-wf:%'
    limit 1;

    if v_workflow_ref is not null then
      v_workflow_id := pg_catalog.substr(v_workflow_ref, 8);
      select m.id into v_open_mission
      from public.mc_missions m
      where m.owner = p_owner
        and m.template = 'automation_recovery'
        and m.lifecycle = 'active'
        and m.engagement_id is not distinct from v_credential.engagement_id
        and exists (select 1 from public.mc_assignments a where a.mission_id = m.id and a.status <> 'accepted')
        and (
          exists (select 1 from public.mc_business_events e
            where e.owner = p_owner and e.mission_id = m.id and e.source_references ? v_workflow_ref)
          or exists (select 1 from public.mc_inbox i
            where i.owner = p_owner and i.mission_id = m.id and i.kind = 'n8n.failed'
              and (i.session_key = 'workflow:' || v_workflow_id or i.payload ->> 'workflowId' = v_workflow_id))
        )
      order by m.created_at desc, m.id
      limit 1
      for update of m;

      if v_open_mission is not null then
        insert into public.mc_mission_events (mission_id, action, actor, note, artifact)
        values (v_open_mission, 'repeat_failure', v_credential.source, v_type,
          pg_catalog.jsonb_build_object('kind', 'record', 'reference', v_event_id, 'summary', v_summary));

        update public.mc_missions
        set source_context = public.mc_inbox_context_append(
            source_context,
            pg_catalog.format('Repeat failure %s at %s (%s). Facts: %s',
              v_event_id, v_occurred_at, v_workflow_ref, v_summary)
          ),
          version = version + 1,
          updated_at = pg_catalog.clock_timestamp()
        where id = v_open_mission;

        return pg_catalog.jsonb_build_object('eventId', v_event.id, 'missionId', v_open_mission, 'duplicate', false, 'merged', true);
      end if;
    end if;
  end if;

  select * into strict v_template from public.mc_mission_templates where key = v_template_key;
  v_priority := case v_type
    when 'billing.payment_failed' then 'high'
    when 'contract.signed' then 'high'
    else 'normal'
  end;
  v_title := case
    when v_type = 'onboarding.form_submitted' then 'Onboarding intake · ' || v_template.title
    else v_template.title
  end;
  v_context := pg_catalog.format(
    E'Reported event: %s (%s)\nOccurred at: %s\nSource references: %s\nReported facts: %s',
    v_type, v_event_id, v_occurred_at,
    (select pg_catalog.string_agg(r.reference, ', ' order by r.position)
      from pg_catalog.jsonb_array_elements_text(v_references) with ordinality as r(reference, position)),
    v_summary
  );

  insert into public.mc_missions (
    owner, engagement_id, request_id, template, title, objective, definition_of_done, source_context, priority, routed_agent_id
  ) values (
    p_owner, v_credential.engagement_id, v_event.id, v_template.key, v_title,
    v_template.objective, v_template.definition_of_done, v_context, v_priority, v_event.target_agent_id
  )
  returning id into v_mission;
  perform public.mc_seed_assignments(v_mission, v_template.steps);
  update public.mc_business_events set mission_id = v_mission where id = v_event.id;

  insert into public.mc_mission_events (mission_id, action, actor, note, artifact)
  values (v_mission, 'event_received', v_credential.source, v_type,
    pg_catalog.jsonb_build_object('kind', 'record', 'reference', v_event_id, 'summary', v_summary));

  return pg_catalog.jsonb_build_object('eventId', v_event.id, 'missionId', v_mission, 'duplicate', false);
exception
  when invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode = '22023', message = 'Invalid event time';
end;
$function$;

revoke all on function public.mc_ingest_business_event(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_ingest_business_event(uuid, text, jsonb) to anon;

-- =============================================================================
-- 10a. 30-day cadence support in mc_schedules, mc_schedule_save, mc_timers
-- =============================================================================

alter table public.mc_schedules drop constraint if exists mc_schedules_cadence_days_check;
alter table public.mc_schedules add constraint mc_schedules_cadence_days_check check (cadence_days in (1, 7, 30));

create or replace function public.mc_schedule_save(p_template text, p_days integer, p_next timestamptz, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if p_template is null or p_template not in (
    'founder_brief', 'weekly_review', 'lead_review', 'milestone_billing',
    'renewal_review', 'outbound_prospecting', 'content_campaign', 'ops_audit'
  )
    or p_days not in (1, 7, 30) or p_next is null or not isfinite(p_next) or p_enabled is null
    then raise exception 'Invalid schedule' using errcode = '22023'; end if;
  insert into public.mc_schedules (owner, template, cadence_days, next_at, enabled)
    values (auth.uid(), p_template, p_days, p_next, p_enabled)
    on conflict (owner, template) do update set cadence_days = excluded.cadence_days, next_at = excluded.next_at, enabled = excluded.enabled;
end;
$$;

revoke all on function public.mc_schedule_save(text, integer, timestamptz, boolean) from public, anon;
grant execute on function public.mc_schedule_save(text, integer, timestamptz, boolean) to authenticated;

alter table public.mc_timers drop constraint if exists mc_timers_recurrence_check;
alter table public.mc_timers add constraint mc_timers_recurrence_check check (recurrence in ('none', 'daily', 'weekly', 'monthly'));

create or replace function public.mc_timers_adopt(p_owner uuid)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v public.mc_always_on_settings;
  v_count integer;
begin
  select * into v from public.mc_always_on_settings where owner = p_owner for update;
  if not found or v.timers_adopted_at is not null then return 0; end if;

  insert into public.mc_timers (id, owner, kind, due_at, recurrence, session_key, template, title, payload,
    created_by, source_schedule_id)
  select x.id, p_owner, 'schedule', x.next_at,
    case x.cadence_days when 1 then 'daily' when 30 then 'monthly' else 'weekly' end,
    'timer:' || x.id::text, x.template, t.title,
    case when x.target_agent_id is null then '{}'::jsonb
      else pg_catalog.jsonb_build_object('targetAgentId', x.target_agent_id) end,
    'owner', x.schedule_id
  from (
    select pg_catalog.gen_random_uuid() as id, s.id as schedule_id, s.next_at, s.cadence_days, s.template, s.target_agent_id
    from public.mc_schedules s where s.owner = p_owner and s.enabled
  ) x
  join public.mc_mission_templates t on t.key = x.template
  on conflict (owner, template) where kind = 'schedule' and status = 'pending' do nothing;
  get diagnostics v_count = row_count;

  insert into public.mc_timers (id, owner, kind, due_at, recurrence, session_key, template, title, created_by)
  select g.id, p_owner, 'schedule', public.mc_timer_next_sunday(v.timezone), 'weekly', 'timer:' || g.id::text,
    'memory_cleanup', 'Weekly memory clean-up', 'system'
  from (select pg_catalog.gen_random_uuid() as id) g
  on conflict (owner, template) where kind = 'schedule' and status = 'pending' do nothing;

  update public.mc_always_on_settings set timers_adopted_at = pg_catalog.now() where owner = p_owner;
  return v_count;
end;
$function$;

revoke all on function public.mc_timers_adopt(uuid) from public, anon, authenticated, service_role;

create or replace function public.mc_worker_tick_timers(p_key text)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v public.mc_always_on_settings;
  v_now timestamptz := pg_catalog.clock_timestamp();
  t public.mc_timers;
  v_period interval;
  v_count integer := 0;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;
  v := public.mc_always_on_get(v_owner);

  for t in
    select * from public.mc_timers
    where owner = v_owner and status = 'pending' and due_at <= v_now and (kind = 'follow_up' or v.timers_enabled)
    order by due_at, id
    limit 20
    for update skip locked
  loop
    insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload)
    values (v_owner, case t.kind when 'schedule' then 'schedule' else 'timer' end, t.id::text || ':' || t.fired_count,
      'timer.fired', t.session_key,
      pg_catalog.left(case t.kind when 'follow_up' then 'Follow-up due: ' || coalesce(t.note, t.title)
        else 'Scheduled: ' || t.title end, 1200),
      pg_catalog.jsonb_build_object('timerId', t.id, 'timerKind', t.kind, 'template', t.template,
        'occurrence', t.due_at))
    on conflict (owner, source, source_event_id) do nothing;

    v_period := case t.recurrence
      when 'daily' then interval '1 day'
      when 'weekly' then interval '7 days'
      when 'monthly' then interval '30 days'
    end;
    update public.mc_timers
    set fired_count = fired_count + 1, last_fired_at = v_now, updated_at = v_now,
      status = case when t.recurrence = 'none' then 'fired' else 'pending' end,
      due_at = case when t.recurrence = 'none' then due_at
        else t.due_at + (pg_catalog.floor(extract(epoch from (v_now - t.due_at)) / extract(epoch from v_period))::integer + 1) * v_period
      end
    where id = t.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

revoke all on function public.mc_worker_tick_timers(text) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_tick_timers(text) to anon;

-- =============================================================================
-- 10b. Product Suite spend edit/delete & full spend list
-- =============================================================================

create or replace function public.mc_suite_get() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'offer', p.offer,
      'audience', p.audience,
      'priceMinor', p.price_minor,
      'currency', p.currency,
      'stage', p.stage,
      'spendCapMinor', p.spend_cap_minor,
      'spentMinor', coalesce((select pg_catalog.sum(s.amount_minor) from public.mc_suite_spend s where s.project_id = p.id), 0),
      'updatedAt', p.updated_at,
      'spend', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id', r.id, 'amountMinor', r.amount_minor, 'note', r.note, 'spentOn', r.spent_on
        ) order by r.spent_on desc, r.created_at desc)
        from (
          select s.id, s.amount_minor, s.note, s.spent_on, s.created_at
          from public.mc_suite_spend s
          where s.project_id = p.id
          order by s.spent_on desc, s.created_at desc
          limit 200
        ) r
      ), '[]'::jsonb)
    ) order by p.updated_at desc)
    from public.mc_suite_projects p
    where p.owner = v_owner
  ), '[]'::jsonb);
end;
$$;

create or replace function public.mc_suite_spend_update(
  p_id uuid,
  p_amount_minor integer,
  p_note text default null,
  p_spent_on date default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_spend public.mc_suite_spend%rowtype;
  v_cap bigint;
  v_other_spent bigint;
  v_new_spent bigint;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 1000000000 then
    raise exception 'Invalid amount' using errcode = '22023';
  end if;
  if v_note is not null and pg_catalog.char_length(v_note) > 120 then
    raise exception 'Invalid note' using errcode = '22023';
  end if;
  if p_id is null then raise exception 'Spend entry not found' using errcode = 'P0002'; end if;

  select * into v_spend from public.mc_suite_spend where id = p_id and owner = v_owner;
  if not found then raise exception 'Spend entry not found' using errcode = 'P0002'; end if;

  select p.spend_cap_minor into v_cap
  from public.mc_suite_projects p
  where p.id = v_spend.project_id and p.owner = v_owner
  for update;
  if not found then raise exception 'Project not found' using errcode = 'P0002'; end if;

  select * into v_spend from public.mc_suite_spend where id = p_id and owner = v_owner for update;
  if not found then raise exception 'Spend entry not found' using errcode = 'P0002'; end if;

  select coalesce(pg_catalog.sum(s.amount_minor), 0) into v_other_spent
  from public.mc_suite_spend s
  where s.project_id = v_spend.project_id and s.id <> v_spend.id;

  v_new_spent := v_other_spent + p_amount_minor::bigint;
  if v_new_spent > v_cap then
    raise exception 'Over the spend cap' using errcode = 'P0001';
  end if;

  update public.mc_suite_spend
  set amount_minor = p_amount_minor::bigint,
      note = case when p_note is not null then v_note else null end,
      spent_on = coalesce(p_spent_on, spent_on)
  where id = v_spend.id;

  update public.mc_suite_projects set updated_at = pg_catalog.now() where id = v_spend.project_id;

  return pg_catalog.jsonb_build_object(
    'id', v_spend.id,
    'projectId', v_spend.project_id,
    'spentMinor', v_new_spent,
    'spendCapMinor', v_cap
  );
end;
$$;

create or replace function public.mc_suite_spend_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_project uuid;
  v_cap bigint;
  v_spent bigint;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_id is null then raise exception 'Spend entry not found' using errcode = 'P0002'; end if;

  select project_id into v_project from public.mc_suite_spend where id = p_id and owner = v_owner;
  if not found then raise exception 'Spend entry not found' using errcode = 'P0002'; end if;

  select p.spend_cap_minor into v_cap
  from public.mc_suite_projects p
  where p.id = v_project and p.owner = v_owner
  for update;
  if not found then raise exception 'Project not found' using errcode = 'P0002'; end if;

  delete from public.mc_suite_spend where id = p_id and owner = v_owner;
  if not found then raise exception 'Spend entry not found' using errcode = 'P0002'; end if;

  select coalesce(pg_catalog.sum(s.amount_minor), 0) into v_spent
  from public.mc_suite_spend s
  where s.project_id = v_project;

  update public.mc_suite_projects set updated_at = pg_catalog.now() where id = v_project;

  return pg_catalog.jsonb_build_object(
    'id', p_id,
    'projectId', v_project,
    'deleted', true,
    'spentMinor', v_spent,
    'spendCapMinor', v_cap
  );
end;
$$;

revoke all on function public.mc_suite_get() from public, anon;
revoke all on function public.mc_suite_spend_update(uuid, integer, text, date) from public, anon;
revoke all on function public.mc_suite_spend_delete(uuid) from public, anon;
grant execute on function public.mc_suite_get() to authenticated;
grant execute on function public.mc_suite_spend_update(uuid, integer, text, date) to authenticated;
grant execute on function public.mc_suite_spend_delete(uuid) to authenticated;
