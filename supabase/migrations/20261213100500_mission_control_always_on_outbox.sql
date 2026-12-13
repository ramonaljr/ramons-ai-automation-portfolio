-- Mission Control always-on build, phase 5: outbox and pacing (docs/mission-control/always-on.md).
--
-- Notifications for Ramon are queued in mc_outbox (only while outbox_enabled; the settings columns
-- were added in phase 1) and sent by the n8n Outbox dispatcher with an intake key whose source is
-- `outbox`. Urgent rows go to Slack straight away unless muted, inside quiet hours (they wait) or over
-- the daily cap (they are held for the digest). Normal and held rows go out once a day in the digest
-- after digest_time. Low rows are dashboard only and count as sent at once. Every sent row is written
-- to mc_reported, so agents know what Ramon has already been told.
--
-- Sources: a routed n8n failure (urgent), a new owner request (normal; urgent when it expires within
-- 24 hours), a mission whose last step waits for review (normal), a worker `notify` block, and a
-- verified email_draft action (audience client, channel email_draft, recorded as sent: the Gmail draft
-- workflow already made the draft). Nothing here sends a client message.
-- Write the file only; apply it after review, in timestamp order.

-- 1. The queue.
create table public.mc_outbox (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  audience text not null check (audience in ('owner', 'client')),
  channel text not null check (channel in ('dashboard', 'slack', 'email_draft')),
  session_key text check (session_key is null or pg_catalog.char_length(session_key) between 1 and 240),
  mission_id uuid references public.mc_missions (id) on delete set null,
  action_id uuid references public.mc_actions (id) on delete set null,
  priority text not null check (priority in ('urgent', 'normal', 'low')),
  title text not null check (pg_catalog.char_length(title) between 1 and 160),
  body text check (body is null or pg_catalog.char_length(body) <= 2000),
  dedupe_key text not null check (pg_catalog.char_length(dedupe_key) between 1 and 300),
  day date not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'held', 'failed', 'canceled')),
  send_after timestamptz not null default pg_catalog.clock_timestamp(),
  attempts integer not null default 0 check (attempts between 0 and 10),
  claim_token uuid,
  claimed_at timestamptz,
  -- Which dispatcher pass holds the claim (urgent or digest); a digest that is marked sent sets
  -- last_digest_on.
  claim_mode text check (claim_mode is null or claim_mode in ('urgent', 'digest')),
  sent_at timestamptz,
  error text check (error is null or pg_catalog.char_length(error) <= 500),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  unique (owner, dedupe_key, day),
  check ((claim_token is null) = (claimed_at is null)),
  check ((status = 'sent') = (sent_at is not null))
);

create index mc_outbox_open_idx on public.mc_outbox (owner, priority, created_at) where status in ('queued', 'held');
create index mc_outbox_owner_day_idx on public.mc_outbox (owner, day desc, created_at desc);

alter table public.mc_outbox enable row level security;
revoke all on public.mc_outbox from public, anon, authenticated;
grant select on public.mc_outbox to authenticated;
create policy mc_outbox_owner_read on public.mc_outbox
  for select to authenticated using (owner = (select auth.uid()));

create function public.mc_outbox_item_json(p_row public.mc_outbox)
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select pg_catalog.jsonb_build_object(
    'id', p_row.id, 'audience', p_row.audience, 'channel', p_row.channel, 'priority', p_row.priority,
    'title', p_row.title, 'body', p_row.body, 'status', p_row.status, 'missionId', p_row.mission_id,
    'missionTitle', (select m.title from public.mc_missions m where m.id = p_row.mission_id and m.owner = p_row.owner),
    'engagementId', (select m.engagement_id from public.mc_missions m where m.id = p_row.mission_id and m.owner = p_row.owner),
    'sessionKey', p_row.session_key, 'actionId', p_row.action_id, 'attempts', p_row.attempts, 'error', p_row.error, 'day', p_row.day,
    'sendAfter', p_row.send_after, 'sentAt', p_row.sent_at, 'createdAt', p_row.created_at
  )
$function$;

revoke all on function public.mc_outbox_item_json(public.mc_outbox) from public, anon, authenticated, service_role;

-- 2. Enqueue. Returns the row ID, or null while the outbox is off. The same dedupe key twice in one
-- local day is one row. Low rows and client email drafts are recorded as sent at once.
create function public.mc_outbox_enqueue(p_owner uuid, p_audience text, p_channel text, p_priority text, p_title text,
  p_body text, p_dedupe_key text, p_session text, p_mission uuid, p_action uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v public.mc_always_on_settings;
  v_row public.mc_outbox%rowtype;
  v_channel text := case when p_priority = 'low' then 'dashboard' else p_channel end;
  v_sent boolean := p_priority = 'low' or p_channel = 'email_draft';
  v_title text := pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_title, ''), '[[:cntrl:]]+', ' ', 'g')), 160);
begin
  v := public.mc_always_on_get(p_owner);
  if not v.outbox_enabled then return null; end if;

  insert into public.mc_outbox (owner, audience, channel, session_key, mission_id, action_id, priority, title, body,
    dedupe_key, day, status, sent_at)
  values (p_owner, p_audience, v_channel, pg_catalog.left(p_session, 240),
    (select m.id from public.mc_missions m where m.id = p_mission and m.owner = p_owner),
    (select x.id from public.mc_actions x where x.id = p_action and x.owner = p_owner),
    p_priority, coalesce(nullif(v_title, ''), 'Update from Mission Control'),
    nullif(pg_catalog.left(pg_catalog.regexp_replace(coalesce(p_body, ''), E'[\\x01-\\x09\\x0b-\\x1f\\x7f]', ' ', 'g'), 2000), ''),
    pg_catalog.left(p_dedupe_key, 300), (pg_catalog.clock_timestamp() at time zone v.timezone)::date,
    case when v_sent then 'sent' else 'queued' end, case when v_sent then pg_catalog.clock_timestamp() end)
  on conflict (owner, dedupe_key, day) do nothing
  returning * into v_row;

  if not found then
    return (select o.id from public.mc_outbox o
      where o.owner = p_owner and o.dedupe_key = pg_catalog.left(p_dedupe_key, 300)
        and o.day = (pg_catalog.clock_timestamp() at time zone v.timezone)::date);
  end if;
  if v_sent then
    perform public.mc_reported_record(p_owner, v_row.session_key, v_row.dedupe_key, v_row.title, v_row.channel, v_row.mission_id);
  end if;
  return v_row.id;
end;
$function$;

revoke all on function public.mc_outbox_enqueue(uuid, text, text, text, text, text, text, text, uuid, uuid)
  from public, anon, authenticated, service_role;

-- 3. Sources.

-- A routed n8n failure: urgent, one per workflow per day.
create function public.mc_outbox_on_failure()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  perform public.mc_outbox_enqueue(new.owner, 'owner', 'slack', 'urgent',
    'Automation failed: ' || coalesce(new.payload ->> 'workflowName', new.payload ->> 'workflowId',
      pg_catalog.substr(new.session_key, 10)),
    new.summary || coalesce(E'\nMission: ' || (select m.title from public.mc_missions m where m.id = new.mission_id), ''),
    'n8n:' || new.session_key, new.session_key, new.mission_id, null);
  return new;
end;
$function$;

revoke all on function public.mc_outbox_on_failure() from public, anon, authenticated, service_role;
create trigger mc_outbox_inbox_failure after update of status on public.mc_inbox
for each row when (old.status is distinct from new.status and new.status = 'done' and new.kind = 'n8n.failed')
execute function public.mc_outbox_on_failure();

-- A new question or approval for Ramon.
create function public.mc_outbox_on_request()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  perform public.mc_outbox_enqueue(new.owner, 'owner', 'slack',
    case when new.expires_at <= pg_catalog.clock_timestamp() + interval '24 hours' then 'urgent' else 'normal' end,
    case when new.kind = 'approve_action' then 'Approval needed: ' else 'Question for you: ' end || new.question,
    pg_catalog.concat_ws(E'\n', 'Mission: ' || (select m.title from public.mc_missions m where m.id = new.mission_id),
      case when new.options is not null then 'Options: ' || pg_catalog.array_to_string(new.options, ' / ') end,
      new.context),
    'request:' || new.id::text, 'mission:' || new.mission_id::text, new.mission_id, new.action_id);
  return new;
end;
$function$;

revoke all on function public.mc_outbox_on_request() from public, anon, authenticated, service_role;
create trigger mc_outbox_owner_request after insert on public.mc_owner_requests
for each row execute function public.mc_outbox_on_request();

-- A mission whose last open step was submitted and still waits for review (an automatic accept,
-- which fires first, leaves nothing to report).
create function public.mc_outbox_on_review()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_mission public.mc_missions%rowtype;
begin
  if new.step_key ~ '^consult_[0-9]+$' then return new; end if;
  if not exists (select 1 from public.mc_assignments where id = new.id and status = 'submitted') then return new; end if;
  select * into v_mission from public.mc_missions where id = new.mission_id;
  if v_mission.lifecycle <> 'active' or exists (
    select 1 from public.mc_assignments a where a.mission_id = new.mission_id and a.id <> new.id and a.status <> 'accepted'
  ) then
    return new;
  end if;
  perform public.mc_outbox_enqueue(v_mission.owner, 'owner', 'slack', 'normal',
    'Ready for review: ' || v_mission.title, pg_catalog.left(new.artifact ->> 'summary', 600),
    'review:' || new.id::text || ':' || new.version, 'mission:' || v_mission.id::text, v_mission.id, null);
  return new;
end;
$function$;

revoke all on function public.mc_outbox_on_review() from public, anon, authenticated, service_role;
create trigger mc_outbox_review_ready after update of status on public.mc_assignments
for each row when (old.status is distinct from new.status and new.status = 'submitted')
execute function public.mc_outbox_on_review();

-- An email draft the owner approved and n8n verified: recorded for the client, never sent from here.
create function public.mc_outbox_on_email_draft()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  perform public.mc_outbox_enqueue(new.owner, 'client', 'email_draft', 'normal', 'Email draft ready: ' || new.title,
    case when new.destination is not null then 'To: ' || new.destination end,
    'action:' || new.id::text, 'mission:' || new.mission_id::text, new.mission_id, new.id);
  return new;
end;
$function$;

revoke all on function public.mc_outbox_on_email_draft() from public, anon, authenticated, service_role;
create trigger mc_outbox_email_draft after update of status on public.mc_actions
for each row when (old.status is distinct from new.status and new.status = 'verified' and new.action_type = 'email_draft')
execute function public.mc_outbox_on_email_draft();

-- 4. Worker: a `notify` block on a submitted draft, or null from a final step with nothing to send.
create function public.mc_worker_outbox(p_key text, p_attempt uuid, p_item jsonb)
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
      or pg_catalog.char_length(v_body) > 2000 or pg_catalog.translate(coalesce(v_body, ''), E'\n', '') ~ '[[:cntrl:]]'))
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

-- 5. Dispatcher (n8n). The intake key must have the source `outbox`.
create function public.mc_outbox_credential(p_owner uuid, p_credential text)
returns void
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_source text;
begin
  if p_owner is null or p_credential is null or p_credential !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '28000', message = 'Invalid intake credential';
  end if;
  select source into v_source from public.mc_event_credentials
  where owner = p_owner and revoked_at is null
    and key_digest = pg_catalog.sha256(pg_catalog.convert_to(p_credential, 'UTF8'));
  if not found then
    raise exception using errcode = '28000', message = 'Invalid intake credential';
  end if;
  if v_source <> 'outbox' then
    raise exception using errcode = '42501', message = 'This key is not an outbox key';
  end if;
end;
$function$;

revoke all on function public.mc_outbox_credential(uuid, text) from public, anon, authenticated, service_role;

create function public.mc_outbox_claim(p_owner uuid, p_credential text, p_mode text)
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

  if p_mode = 'urgent' then
    v_quiet := v.quiet_start is not null and v.quiet_end is not null and v.quiet_start <> v.quiet_end and case
      when v.quiet_start < v.quiet_end then v_local::time >= v.quiet_start and v_local::time < v.quiet_end
      else v_local::time >= v.quiet_start or v_local::time < v.quiet_end end;
    if (v.muted_until is not null and v.muted_until > v_now) or v_quiet then
      return pg_catalog.jsonb_build_object('claimToken', null, 'mode', p_mode, 'items', '[]'::jsonb);
    end if;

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

create function public.mc_outbox_mark(p_owner uuid, p_credential text, p_claim uuid, p_ids uuid[], p_status text,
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
    or pg_catalog.char_length(v_error) > 500 or v_error ~ '[[:cntrl:]]' then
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
      -- The dispatcher's own trouble lands in the inbox like any n8n failure (fingerprinted, so it is
      -- not repeated within dedup_hours).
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

-- 6. Owner views and controls.
create function public.mc_outbox_snapshot()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v public.mc_always_on_settings;
  v_today date;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  v := public.mc_always_on_get(v_owner);
  v_today := (pg_catalog.clock_timestamp() at time zone v.timezone)::date;

  return pg_catalog.jsonb_build_object(
    'settings', public.mc_always_on_json(v),
    'today', (
      select pg_catalog.jsonb_build_object(
        'queued', pg_catalog.count(*) filter (where o.status = 'queued'),
        'held', pg_catalog.count(*) filter (where o.status = 'held'),
        'sent', pg_catalog.count(*) filter (where o.status = 'sent'),
        'failed', pg_catalog.count(*) filter (where o.status = 'failed'))
      from public.mc_outbox o where o.owner = v_owner and o.day = v_today
    ),
    'items', coalesce((
      select pg_catalog.jsonb_agg(public.mc_outbox_item_json(x) order by x.created_at desc, x.id)
      from (select o.* from public.mc_outbox o
        where o.owner = v_owner and (o.day = v_today or o.status in ('failed', 'queued', 'held'))
        order by o.created_at desc, o.id limit 100) x
    ), '[]'::jsonb),
    'week', (
      select pg_catalog.jsonb_build_object(
        'sent', pg_catalog.count(*),
        -- Acted on: Ramon did something on the mission (owner event) after it was sent.
        'actedOn', pg_catalog.count(*) filter (where o.mission_id is not null and exists (
          select 1 from public.mc_mission_events e where e.mission_id = o.mission_id
            and e.actor in ('owner', 'Owner') and e.created_at >= o.sent_at)))
      from public.mc_outbox o
      where o.owner = v_owner and o.audience = 'owner' and o.status = 'sent'
        and o.sent_at >= pg_catalog.clock_timestamp() - interval '7 days'
    )
  );
end;
$function$;

revoke all on function public.mc_outbox_snapshot() from public, anon, authenticated, service_role;
grant execute on function public.mc_outbox_snapshot() to authenticated;

create function public.mc_outbox_mute(p_minutes integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_minutes is null or p_minutes not between 0 and 1440 then
    raise exception using errcode = '22023', message = 'Mute for 0 to 1440 minutes';
  end if;
  insert into public.mc_always_on_settings (owner, muted_until, updated_at)
  values (v_owner, case when p_minutes > 0 then pg_catalog.clock_timestamp() + pg_catalog.make_interval(mins => p_minutes) end,
    pg_catalog.now())
  on conflict (owner) do update set muted_until = excluded.muted_until, updated_at = excluded.updated_at;
  return public.mc_always_on_json(public.mc_always_on_get(v_owner));
end;
$function$;

revoke all on function public.mc_outbox_mute(integer) from public, anon, authenticated, service_role;
grant execute on function public.mc_outbox_mute(integer) to authenticated;

create function public.mc_outbox_cancel(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_row public.mc_outbox%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  select * into v_row from public.mc_outbox where id = p_id and owner = v_owner for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Outbox item not found';
  end if;
  if v_row.status = 'canceled' then return public.mc_outbox_item_json(v_row); end if;
  if v_row.status not in ('queued', 'held') then
    raise exception using errcode = 'MC409', message = 'Only a waiting item can be canceled';
  end if;
  update public.mc_outbox set status = 'canceled', claim_token = null, claimed_at = null, claim_mode = null
  where id = v_row.id returning * into v_row;
  return public.mc_outbox_item_json(v_row);
end;
$function$;

revoke all on function public.mc_outbox_cancel(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_outbox_cancel(uuid) to authenticated;
