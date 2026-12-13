-- Mission Control always-on build, phase 1: the event inbox (docs/mission-control/always-on.md).
--
-- Every switch lives in mc_always_on_settings (one row per owner; no row means everything off with
-- the default numbers). Events from Ask Hermes, the CRM, the support mailbox and n8n's Error to
-- Incident land in mc_inbox first. The worker calls mc_worker_process_inbox every cycle before it
-- leases steps: it claims due rows with skip locked and turns each group (same session and kind)
-- into one mission, or joins an open mission for that session. Nothing here calls a model, and
-- nothing ever sends a client message: lead_triage and client_reply only draft, and any email goes
-- through an approved mc_actions row as before.
--
-- Later phases plug in without replacing this file's functions: the BEFORE INSERT trigger of
-- phase 2 adds dedup and batching, phase 2 and 3 add mc_inbox_route_timer and
-- mc_inbox_route_owner_answer, and phase 3 adds mc_owner_requests_expire. Each is called only when
-- it exists (to_regprocedure), so this file applies and works on its own.
-- Write the file only; apply it after review, in timestamp order.

-- 1. Intake keys may now also have the source `outbox` (phase 5 dispatcher). Existing values stay.
alter table public.mc_event_credentials drop constraint if exists mc_event_credentials_source_check;
alter table public.mc_event_credentials add constraint mc_event_credentials_source_check check (source in (
  'crm', 'clickup', 'service', 'incident', 'billing', 'esign', 'onboarding', 'sales', 'support', 'outbox'
));

create or replace function public.mc_intake_key_create(p_source text, p_label text, p_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_id uuid;
  v_label text := nullif(pg_catalog.btrim(coalesce(p_label, '')), '');
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_key is null or p_key !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid key' using errcode = '22023';
  end if;
  if p_source is null or p_source not in (
    'crm', 'clickup', 'service', 'incident', 'billing', 'esign', 'onboarding', 'sales', 'support', 'outbox'
  ) then
    raise exception 'Unknown event source' using errcode = '22023';
  end if;
  if v_label is not null and (pg_catalog.char_length(v_label) > 80 or v_label ~ '[\u0000-\u001f\u007f]') then
    raise exception 'Invalid label' using errcode = '22023';
  end if;
  if (select pg_catalog.count(*) from public.mc_event_credentials c where c.owner = v_owner and c.revoked_at is null) >= 25 then
    raise exception 'Revoke an old key before making another' using errcode = 'P0001';
  end if;

  insert into public.mc_event_credentials (owner, source, key_digest, label)
  values (v_owner, p_source, pg_catalog.sha256(pg_catalog.convert_to(p_key, 'UTF8')), v_label)
  returning id into v_id;

  return pg_catalog.jsonb_build_object('id', v_id, 'source', p_source, 'label', v_label);
end;
$function$;

revoke all on function public.mc_intake_key_create(text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_intake_key_create(text, text, text) to authenticated;

-- 2. Switches. All phases' columns live here so the row type never changes after this file.
create table public.mc_always_on_settings (
  owner uuid primary key references auth.users (id) on delete cascade,
  inbox_enabled boolean not null default false,
  hub_batch_seconds integer not null default 20 check (hub_batch_seconds between 0 and 300),
  email_batch_seconds integer not null default 120 check (email_batch_seconds between 0 and 900),
  dedup_hours integer not null default 24 check (dedup_hours between 1 and 168),
  timers_enabled boolean not null default false,
  -- Set the first time timers are switched on: schedules are copied into mc_timers only once.
  timers_adopted_at timestamptz,
  outbox_enabled boolean not null default false,
  digest_time time not null default '20:30',
  timezone text not null default 'Asia/Manila' check (pg_catalog.char_length(timezone) between 1 and 64),
  quiet_start time,
  quiet_end time,
  urgent_daily_cap integer not null default 10 check (urgent_daily_cap between 1 and 50),
  muted_until timestamptz,
  last_digest_on date,
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.mc_always_on_settings enable row level security;
revoke all on public.mc_always_on_settings from public, anon, authenticated;
grant select on public.mc_always_on_settings to authenticated;
create policy mc_always_on_settings_owner_read on public.mc_always_on_settings
  for select to authenticated using (owner = (select auth.uid()));

-- The owner's settings, or the defaults (all switches off) when there is no row yet.
create function public.mc_always_on_get(p_owner uuid)
returns public.mc_always_on_settings
language sql stable security definer set search_path = ''
as $function$
  select coalesce(
    (select s from public.mc_always_on_settings s where s.owner = p_owner),
    pg_catalog.jsonb_populate_record(null::public.mc_always_on_settings, pg_catalog.jsonb_build_object(
      'owner', p_owner, 'inbox_enabled', false, 'hub_batch_seconds', 20, 'email_batch_seconds', 120,
      'dedup_hours', 24, 'timers_enabled', false, 'outbox_enabled', false, 'digest_time', '20:30',
      'timezone', 'Asia/Manila', 'urgent_daily_cap', 10, 'updated_at', pg_catalog.now()))
  )
$function$;

revoke all on function public.mc_always_on_get(uuid) from public, anon, authenticated, service_role;

create function public.mc_always_on_json(p_settings public.mc_always_on_settings)
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select pg_catalog.jsonb_build_object(
    'inboxEnabled', p_settings.inbox_enabled,
    'hubBatchSeconds', p_settings.hub_batch_seconds,
    'emailBatchSeconds', p_settings.email_batch_seconds,
    'dedupHours', p_settings.dedup_hours,
    'timersEnabled', p_settings.timers_enabled,
    'outboxEnabled', p_settings.outbox_enabled,
    'digestTime', pg_catalog.left(p_settings.digest_time::text, 5),
    'timezone', p_settings.timezone,
    'quietStart', pg_catalog.left(p_settings.quiet_start::text, 5),
    'quietEnd', pg_catalog.left(p_settings.quiet_end::text, 5),
    'urgentDailyCap', p_settings.urgent_daily_cap,
    'mutedUntil', case when p_settings.muted_until > pg_catalog.now() then p_settings.muted_until end,
    'lastDigestOn', p_settings.last_digest_on
  )
$function$;

revoke all on function public.mc_always_on_json(public.mc_always_on_settings) from public, anon, authenticated, service_role;

create function public.mc_always_on_settings()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  return public.mc_always_on_json(public.mc_always_on_get(v_owner));
end;
$function$;

revoke all on function public.mc_always_on_settings() from public, anon, authenticated, service_role;
grant execute on function public.mc_always_on_settings() to authenticated;

-- Takes any subset of the keys mc_always_on_settings() returns (except lastDigestOn).
-- Turning timersEnabled on calls mc_timers_adopt (phase 2) when it is installed.
create function public.mc_always_on_settings_save(p_settings jsonb)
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
      'outboxEnabled', 'digestTime', 'timezone', 'quietStart', 'quietEnd', 'urgentDailyCap', 'mutedUntil'] <> '{}'::jsonb then
    raise exception using errcode = '22023', message = 'Invalid settings';
  end if;

  -- Serialize saves for this owner (row lock) so the timers switch is copied once.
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
      -- mutedUntil: null clears it, otherwise an ISO time at most a week ahead.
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

-- 3. The inbox.
create table public.mc_inbox (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in (
    'hub', 'lead', 'client_email', 'n8n', 'incident', 'crm', 'support', 'timer', 'owner_answer', 'schedule'
  )),
  source_event_id text not null check (pg_catalog.char_length(source_event_id) between 1 and 200
    and source_event_id !~ '[[:cntrl:][:space:]]'),
  kind text not null check (kind in (
    'hub.question', 'hub.task', 'lead.received', 'client_email.received', 'n8n.failed', 'timer.fired', 'owner.answer'
  )),
  session_key text not null check (pg_catalog.char_length(session_key) between 3 and 240
    and session_key !~ '[[:cntrl:][:space:]]'
    and session_key ~ '^(hub|engagement:[0-9a-f-]{36}|lead:.+|mission:[0-9a-f-]{36}|workflow:.+|thread:.+|timer:[0-9a-f-]{36})$'),
  summary text not null check (pg_catalog.char_length(summary) between 1 and 1200),
  payload jsonb not null default '{}'::jsonb
    check (pg_catalog.jsonb_typeof(payload) = 'object' and pg_catalog.octet_length(payload::text) <= 8192),
  status text not null default 'pending' check (status in ('pending', 'done', 'skipped', 'failed')),
  attempts integer not null default 0 check (attempts between 0 and 100),
  note text check (note is null or pg_catalog.char_length(note) <= 500),
  mission_id uuid references public.mc_missions (id) on delete set null,
  fingerprint text check (fingerprint is null or pg_catalog.char_length(fingerprint) between 1 and 300),
  not_before timestamptz not null default pg_catalog.now(),
  batch_id uuid,
  duplicate_of uuid references public.mc_inbox (id) on delete set null,
  -- When the source says the event happened (intake only); compared when an event ID is replayed.
  occurred_at timestamptz,
  received_at timestamptz not null default pg_catalog.clock_timestamp(),
  done_at timestamptz,
  unique (owner, source, source_event_id),
  check (status not in ('done', 'skipped') or done_at is not null)
);

create index mc_inbox_pending_idx on public.mc_inbox (owner, session_key, kind, received_at) where status = 'pending';
create index mc_inbox_owner_received_idx on public.mc_inbox (owner, received_at desc);
create index mc_inbox_fingerprint_idx on public.mc_inbox (owner, fingerprint, received_at desc) where fingerprint is not null;
create index mc_inbox_batch_idx on public.mc_inbox (batch_id) where batch_id is not null;
create index mc_inbox_mission_idx on public.mc_inbox (mission_id) where mission_id is not null;

alter table public.mc_inbox enable row level security;
revoke all on public.mc_inbox from public, anon, authenticated;
grant select on public.mc_inbox to authenticated;
create policy mc_inbox_owner_read on public.mc_inbox
  for select to authenticated using (owner = (select auth.uid()));

-- 4. New templates. Every step is internal: drafts and proposed actions only, never a send.
insert into public.mc_mission_templates (key, title, objective, definition_of_done, steps)
values
('direct_answer', 'Direct answer', 'Answer the owner''s question directly and briefly.',
 'A short, direct answer in plain text.',
 '[{"key":"answer","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Answer the question","instructions":"Answer Ramon''s question or questions directly and briefly, in plain text. If there are several questions, answer each one in a numbered list in the same order. Do not write a plan, do not propose actions, do not consult colleagues and do not write memories. If something needs more work than an answer, say so in one line.","requires":[]}]'::jsonb),
('lead_triage', 'Lead triage', 'Qualify a new lead and draft the first outreach for the owner to review.',
 'A qualification note and a first-outreach draft, kept internal until the owner approves an action.',
 '[{"key":"triage","department":"Sales & Revenue Ops","assignee":"sales-revenue-ops","mode":"worker","title":"Qualify the lead and draft first outreach","instructions":"Qualify the new lead from the reported facts: who they are, likely need, fit, urgency and the best next step. Then draft a short first outreach message as an internal draft. You may propose one email_draft action for the owner to approve. Never send anything yourself and never contact the lead.","requires":[]}]'::jsonb),
('client_reply', 'Client reply', 'Understand a client email and draft a reply for the owner to approve.',
 'A triage note and a reply draft proposed as an email_draft action for owner approval.',
 '[{"key":"triage","department":"Client Success","assignee":"client-success","mode":"worker","title":"Triage the client email","instructions":"Read the client email facts. Note what the client asks for, the urgency, any commitments or risks, and what the reply must cover. Internal note only; do not draft the reply and do not contact the client.","requires":[]},{"key":"reply","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Draft the reply","instructions":"Draft a clear, friendly reply that answers the client from the triage note. Propose it as one email_draft action for the owner to approve. Never send anything yourself.","requires":["triage"]}]'::jsonb),
('follow_up', 'Follow-up', 'Check back on an earlier mission as its follow-up note asked.',
 'A short status check and, when a nudge is needed, a nudge drafted as a proposed email_draft action.',
 '[{"key":"follow_up","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Check back and draft any nudge","instructions":"Read the follow-up note and the earlier mission it refers to. Say in a few lines where things stand and whether a nudge is needed. If one is, draft it and propose it as one email_draft action for the owner to approve. Never send anything yourself.","requires":[]}]'::jsonb),
('memory_cleanup', 'Weekly memory clean-up', 'Review active memories and propose merges or archives.',
 'A draft listing proposed merges and archives for the owner to review. Nothing is edited.',
 '[{"key":"review","department":"Operations","assignee":"operations","mode":"worker","title":"Review memories","instructions":"Review the active memories you are given. In your draft, list memories that repeat each other (propose one merged wording), memories that look out of date (propose archiving, with the reason) and any that conflict. Do not edit, archive or write memories yourself; the owner decides.","requires":[]}]'::jsonb)
on conflict (key) do update set title = excluded.title, objective = excluded.objective,
  definition_of_done = excluded.definition_of_done, steps = excluded.steps;

-- 5. Small helpers.

-- Free-mail domains group nothing: two people on gmail.com are two leads, not one session.
create function public.mc_inbox_lead_session(p_domain text, p_email text, p_lead text)
returns text
language sql immutable security definer set search_path = ''
as $function$
  select 'lead:' || coalesce(
    pg_catalog.lower(nullif(p_domain, '')),
    case
      when p_email is null then null
      when pg_catalog.lower(pg_catalog.split_part(p_email, '@', 2)) in (
        'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.jp', 'ymail.com', 'outlook.com', 'hotmail.com',
        'live.com', 'msn.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com',
        'mail.com', 'zoho.com'
      ) then pg_catalog.lower(p_email)
      else pg_catalog.lower(pg_catalog.split_part(p_email, '@', 2))
    end,
    p_lead
  )
$function$;

revoke all on function public.mc_inbox_lead_session(text, text, text) from public, anon, authenticated, service_role;

-- First line of a question, at most 80 characters (same rule as the dashboard's askTitle).
create function public.mc_inbox_ask_title(p_prompt text)
returns text
language sql immutable security definer set search_path = ''
as $function$
  select case
    when pg_catalog.char_length(t) > 80 then pg_catalog.rtrim(pg_catalog.left(t, 77)) || '...'
    else coalesce(nullif(t, ''), 'Hub question')
  end
  from (
    select pg_catalog.btrim(pg_catalog.regexp_replace(coalesce((
      select l from pg_catalog.regexp_split_to_table(pg_catalog.btrim(coalesce(p_prompt, '')), E'\r?\n') l
      where pg_catalog.btrim(l) <> '' limit 1), ''), '\s+', ' ', 'g')) as t
  ) x
$function$;

revoke all on function public.mc_inbox_ask_title(text) from public, anon, authenticated, service_role;

-- Appends a line to a mission's source context within the 3000-character cap. When full, the
-- original head is kept and the middle is cut so the newest line always fits.
create function public.mc_inbox_context_append(p_context text, p_line text)
returns text
language sql immutable security definer set search_path = ''
as $function$
  select case
    when p_context is null or p_context = '' then pg_catalog.left(p_line, 3000)
    when pg_catalog.char_length(p_context) + 1 + pg_catalog.char_length(p_line) <= 3000 then p_context || E'\n' || p_line
    else pg_catalog.left(p_context, greatest(0, 3000 - 5 - pg_catalog.char_length(pg_catalog.left(p_line, 2000))))
      || E'\n…\n' || pg_catalog.left(p_line, 2000)
  end
$function$;

revoke all on function public.mc_inbox_context_append(text, text) from public, anon, authenticated, service_role;

create function public.mc_inbox_item_json(p_row public.mc_inbox)
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select pg_catalog.jsonb_build_object(
    'id', p_row.id, 'source', p_row.source, 'kind', p_row.kind, 'sessionKey', p_row.session_key,
    'summary', p_row.summary, 'status', p_row.status, 'note', p_row.note, 'attempts', p_row.attempts,
    'missionId', p_row.mission_id,
    'missionTitle', (select m.title from public.mc_missions m where m.id = p_row.mission_id and m.owner = p_row.owner),
    'batchId', p_row.batch_id,
    'batchSize', case when p_row.batch_id is null then 1 else (
      select pg_catalog.count(*)::integer from public.mc_inbox b where b.owner = p_row.owner and b.batch_id = p_row.batch_id) end,
    'duplicateOf', p_row.duplicate_of, 'receivedAt', p_row.received_at, 'notBefore', p_row.not_before,
    'doneAt', p_row.done_at
  )
$function$;

revoke all on function public.mc_inbox_item_json(public.mc_inbox) from public, anon, authenticated, service_role;

-- 6. Intake: the n8n and integration side. Same credential check as mc_ingest_business_event.
create function public.mc_inbox_ingest(p_owner uuid, p_credential text, p_event jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_credential public.mc_event_credentials%rowtype;
  v_row public.mc_inbox%rowtype;
  v_kind text := p_event ->> 'kind';
  v_event_id text := p_event ->> 'eventId';
  v_summary text := pg_catalog.btrim(p_event ->> 'summary');
  v_payload jsonb := coalesce(nullif(p_event -> 'payload', 'null'::jsonb), '{}'::jsonb);
  v_allowed text[];
  v_occurred_at timestamptz;
  v_session text;
  v_fingerprint text;
  v_source text;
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

  if pg_catalog.jsonb_typeof(p_event) is distinct from 'object' or pg_catalog.octet_length(p_event::text) > 12288
    or p_event - array['kind', 'eventId', 'occurredAt', 'summary', 'payload'] <> '{}'::jsonb
    or pg_catalog.jsonb_typeof(p_event -> 'kind') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'eventId') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'occurredAt') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'summary') is distinct from 'string'
    or v_event_id !~ '^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$'
    or pg_catalog.char_length(v_summary) not between 1 and 1200
    or pg_catalog.translate(v_summary, E'\n\r\t', '') ~ '[[:cntrl:]]'
    or p_event ->> 'occurredAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
    or pg_catalog.jsonb_typeof(v_payload) is distinct from 'object'
    or pg_catalog.octet_length(v_payload::text) > 8192
  then
    raise exception using errcode = '22023', message = 'Invalid inbox event';
  end if;

  -- The key's source decides which kind it may send.
  if v_kind not in ('n8n.failed', 'lead.received', 'client_email.received') then
    raise exception using errcode = '22023', message = 'Unsupported inbox event';
  end if;
  if (v_credential.source, v_kind) not in (
    ('incident', 'n8n.failed'), ('crm', 'lead.received'), ('support', 'client_email.received')
  ) or (v_credential.engagement_id is not null and not exists (
    select 1 from public.engagements where owner = p_owner and id = v_credential.engagement_id
  )) then
    raise exception using errcode = '42501', message = 'Event is outside the credential scope';
  end if;

  v_allowed := case v_kind
    when 'n8n.failed' then array['workflowId', 'executionId', 'workflowName', 'node']
    when 'lead.received' then array['leadId', 'email', 'domain', 'company', 'name', 'channel']
    else array['messageId', 'threadId', 'from', 'subject']
  end;
  if v_payload - v_allowed <> '{}'::jsonb or exists (
    select 1 from pg_catalog.jsonb_each(v_payload) e
    where pg_catalog.jsonb_typeof(e.value) is distinct from 'string'
      or pg_catalog.char_length(e.value #>> '{}') not between 1 and 300
      or (e.value #>> '{}') ~ '[[:cntrl:]]'
  ) then
    raise exception using errcode = '22023', message = 'Invalid inbox payload';
  end if;

  if v_kind = 'n8n.failed' then
    if coalesce(v_payload ->> 'workflowId', '') !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$'
      or coalesce(v_payload ->> 'executionId', 'x') !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$' then
      raise exception using errcode = '22023', message = 'Invalid inbox payload';
    end if;
    v_session := 'workflow:' || (v_payload ->> 'workflowId');
    v_fingerprint := 'n8n:' || (v_payload ->> 'workflowId') || ':' || coalesce(v_payload ->> 'executionId', v_event_id);
  elsif v_kind = 'lead.received' then
    if (v_payload ->> 'email') is null and (v_payload ->> 'domain') is null and (v_payload ->> 'leadId') is null
      or coalesce(v_payload ->> 'email', 'a@b') !~ '^[^@[:space:]]{1,64}@[A-Za-z0-9.-]{1,190}$'
      or coalesce(v_payload ->> 'domain', 'a.b') !~ '^[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?([.][A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?)+$'
      or coalesce(v_payload ->> 'leadId', 'x') !~ '^[A-Za-z0-9._:@+-]{1,160}$' then
      raise exception using errcode = '22023', message = 'Invalid inbox payload';
    end if;
    v_session := public.mc_inbox_lead_session(v_payload ->> 'domain', v_payload ->> 'email', v_payload ->> 'leadId');
    v_fingerprint := v_session;
  else
    if coalesce(v_payload ->> 'messageId', '') !~ '^[^[:space:]]{1,200}$'
      or coalesce(v_payload ->> 'threadId', '') !~ '^[^[:space:]]{1,200}$' then
      raise exception using errcode = '22023', message = 'Invalid inbox payload';
    end if;
    v_session := coalesce('engagement:' || v_credential.engagement_id::text, 'thread:' || (v_payload ->> 'threadId'));
    v_fingerprint := 'email:' || (v_payload ->> 'messageId');
  end if;
  if pg_catalog.char_length(v_session) > 240 then
    raise exception using errcode = '22023', message = 'Invalid inbox payload';
  end if;
  v_occurred_at := (p_event ->> 'occurredAt')::timestamptz;
  v_source := v_credential.source;

  insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload, fingerprint, occurred_at)
  values (p_owner, v_source, v_event_id, v_kind, v_session, v_summary, v_payload, v_fingerprint, v_occurred_at)
  on conflict (owner, source, source_event_id) do nothing
  returning * into v_row;

  if not found then
    select * into strict v_row from public.mc_inbox
    where owner = p_owner and source = v_source and source_event_id = v_event_id;
    if v_row.kind <> v_kind or v_row.summary <> v_summary or v_row.payload <> v_payload
      or v_row.occurred_at is distinct from v_occurred_at then
      raise exception using errcode = 'MC409', message = 'Event ID already exists with different facts';
    end if;
    return pg_catalog.jsonb_build_object('inboxId', v_row.id, 'status', v_row.status, 'duplicate', true,
      'duplicateOf', v_row.duplicate_of);
  end if;

  return pg_catalog.jsonb_build_object('inboxId', v_row.id, 'status', v_row.status, 'duplicate', false,
    'duplicateOf', v_row.duplicate_of);
exception
  when invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode = '22023', message = 'Invalid event time';
end;
$function$;

revoke all on function public.mc_inbox_ingest(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_inbox_ingest(uuid, text, jsonb) to anon;

-- 7. Ask Hermes with the inbox on: the prompt waits a few seconds so quick follow-ups merge.
create function public.mc_inbox_submit_hub(p_prompt text, p_mode text)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_prompt text := pg_catalog.btrim(p_prompt);
  v_mode text := coalesce(p_mode, 'answer');
  v_row public.mc_inbox%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if v_mode not in ('answer', 'plan') or v_prompt is null
    or pg_catalog.char_length(v_prompt) not between 1 and 3000
    or pg_catalog.translate(v_prompt, E'\n\r\t', '') ~ '[[:cntrl:]]'
    or pg_catalog.octet_length(v_prompt) > 8000 then
    raise exception using errcode = '22023', message = 'Invalid question';
  end if;
  if not (public.mc_always_on_get(v_owner)).inbox_enabled then
    raise exception using errcode = '42501', message = 'The inbox is switched off';
  end if;
  -- A runaway client cannot pile up questions: 25 waiting is plenty for one person.
  if (select pg_catalog.count(*) from public.mc_inbox where owner = v_owner and status = 'pending' and source = 'hub') >= 25 then
    raise exception using errcode = 'MC409', message = 'Too many questions are waiting';
  end if;

  insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload)
  values (v_owner, 'hub', pg_catalog.gen_random_uuid()::text,
    case v_mode when 'plan' then 'hub.task' else 'hub.question' end, 'hub',
    pg_catalog.left(v_prompt, 1200),
    case when pg_catalog.char_length(v_prompt) > 1200 then pg_catalog.jsonb_build_object('prompt', v_prompt) else '{}'::jsonb end)
  returning * into v_row;

  return pg_catalog.jsonb_build_object('inboxId', v_row.id, 'notBefore', v_row.not_before);
end;
$function$;

revoke all on function public.mc_inbox_submit_hub(text, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_inbox_submit_hub(text, text) to authenticated;

-- 8. Owner views.
create function public.mc_inbox_snapshot(p_limit integer default 50)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_limit is null or p_limit not between 1 and 200 then
    raise exception using errcode = '22023', message = 'Invalid limit';
  end if;

  return pg_catalog.jsonb_build_object(
    'settings', public.mc_always_on_json(public.mc_always_on_get(v_owner)),
    'counts', (
      select pg_catalog.jsonb_build_object(
        'pending', pg_catalog.count(*) filter (where i.status = 'pending'),
        'done', pg_catalog.count(*) filter (where i.status = 'done'),
        'skipped', pg_catalog.count(*) filter (where i.status = 'skipped'),
        'failed', pg_catalog.count(*) filter (where i.status = 'failed'))
      from public.mc_inbox i where i.owner = v_owner
    ),
    'items', coalesce((
      select pg_catalog.jsonb_agg(public.mc_inbox_item_json(x) order by x.received_at desc, x.id)
      from (select i.* from public.mc_inbox i where i.owner = v_owner order by i.received_at desc, i.id limit p_limit) x
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.mc_inbox_snapshot(integer) from public, anon, authenticated, service_role;
grant execute on function public.mc_inbox_snapshot(integer) to authenticated;

create function public.mc_inbox_retry(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_row public.mc_inbox%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  select * into v_row from public.mc_inbox where id = p_id and owner = v_owner for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Inbox item not found';
  end if;
  if v_row.status = 'pending' then
    return public.mc_inbox_item_json(v_row);
  end if;
  if v_row.status <> 'failed' then
    raise exception using errcode = 'MC409', message = 'Only a failed item can be retried';
  end if;

  update public.mc_inbox
  set status = 'pending', attempts = 0, done_at = null, not_before = pg_catalog.now(),
    note = 'Retry requested by the owner.'
  where id = v_row.id
  returning * into v_row;
  return public.mc_inbox_item_json(v_row);
end;
$function$;

revoke all on function public.mc_inbox_retry(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_inbox_retry(uuid) to authenticated;

create function public.mc_inbox_item(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_row public.mc_inbox%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  select * into v_row from public.mc_inbox where id = p_id and owner = v_owner;
  if not found then
    raise exception using errcode = 'P0002', message = 'Inbox item not found';
  end if;
  return pg_catalog.jsonb_build_object('id', v_row.id, 'status', v_row.status, 'missionId', v_row.mission_id,
    'note', v_row.note);
end;
$function$;

revoke all on function public.mc_inbox_item(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_inbox_item(uuid) to authenticated;

-- 9. Routing. One call routes one unit: a whole group for hub, n8n, lead and email rows, a single
-- row for timer and owner-answer rows. Returns {status, missionId, created, joined, note}. Raises
-- on failure; the caller counts the attempt.
create function public.mc_inbox_route(p_owner uuid, p_ids uuid[], p_kind text, p_session text, p_batch uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_rows public.mc_inbox[];
  v_row public.mc_inbox;
  v_first public.mc_inbox;
  v_template public.mc_mission_templates%rowtype;
  v_template_key text;
  v_mission uuid;
  v_engagement uuid;
  v_title text;
  v_objective text;
  v_context text;
  v_line text;
  v_lines text := '';
  v_leased boolean;
  v_count integer;
begin
  if p_kind = 'timer.fired' then
    if to_regprocedure('public.mc_inbox_route_timer(uuid,uuid)') is null then
      raise exception 'Timers are not installed yet';
    end if;
    return public.mc_inbox_route_timer(p_owner, p_ids[1]);
  elsif p_kind = 'owner.answer' then
    if to_regprocedure('public.mc_inbox_route_owner_answer(uuid,uuid)') is null then
      raise exception 'Owner answers are not installed yet';
    end if;
    return public.mc_inbox_route_owner_answer(p_owner, p_ids[1]);
  end if;

  select pg_catalog.array_agg(i order by i.received_at, i.id) into v_rows
  from public.mc_inbox i where i.owner = p_owner and i.id = any (p_ids);
  v_count := coalesce(pg_catalog.cardinality(v_rows), 0);
  if v_count = 0 then raise exception 'Nothing to route'; end if;
  v_first := v_rows[1];

  -- Ask Hermes never joins: one run for the whole batch, marked as a hub run for the dashboard.
  if p_kind in ('hub.question', 'hub.task') then
    v_template_key := case p_kind when 'hub.question' then 'direct_answer' else 'custom_mission' end;
    select * into strict v_template from public.mc_mission_templates where key = v_template_key;
    if v_count = 1 then
      v_objective := coalesce(v_first.payload ->> 'prompt', v_first.summary);
    else
      select pg_catalog.string_agg(n || '. ' || coalesce((v_rows[n]).payload ->> 'prompt', (v_rows[n]).summary), E'\n\n' order by n)
      into v_objective
      from pg_catalog.generate_subscripts(v_rows, 1) n;
    end if;
    v_objective := pg_catalog.left(v_objective, 3000);
    v_title := public.mc_inbox_ask_title(coalesce(v_first.payload ->> 'prompt', v_first.summary));

    insert into public.mc_missions (owner, request_id, template, title, objective, definition_of_done, source_context, priority)
    values (p_owner, p_batch, v_template.key, v_title, v_objective, v_template.definition_of_done,
      'Hub ask · ' || p_batch::text, 'normal')
    returning id into v_mission;
    perform public.mc_seed_assignments(v_mission, v_template.steps);
    insert into public.mc_mission_events (mission_id, action, actor, note)
    values (v_mission, 'created', 'inbox', case when v_count = 1 then 'From Ask Hermes.'
      else 'From Ask Hermes: ' || v_count || ' messages merged into one run.' end);

    return pg_catalog.jsonb_build_object('status', 'done', 'missionId', v_mission, 'created', true, 'joined', false,
      'note', case when v_count = 1 then 'Started a run.' else 'Merged ' || v_count || ' messages into one run.' end);
  end if;

  v_template_key := case p_kind
    when 'n8n.failed' then 'automation_recovery'
    when 'lead.received' then 'lead_triage'
    when 'client_email.received' then 'client_reply'
  end;
  if v_template_key is null then raise exception 'Unknown inbox kind %', p_kind; end if;

  foreach v_row in array v_rows loop
    v_line := case p_kind
      when 'n8n.failed' then pg_catalog.format('Workflow failed: %s (%s), execution %s, node %s. Event %s at %s. Facts: %s',
        coalesce(v_row.payload ->> 'workflowName', 'unnamed'), v_row.payload ->> 'workflowId',
        coalesce(v_row.payload ->> 'executionId', 'unknown'), coalesce(v_row.payload ->> 'node', 'unknown'),
        v_row.source_event_id, coalesce(v_row.occurred_at, v_row.received_at), v_row.summary)
      when 'lead.received' then pg_catalog.format('New lead %s: name %s, company %s, email %s, domain %s, channel %s. Facts: %s',
        coalesce(v_row.payload ->> 'leadId', v_row.source_event_id), coalesce(v_row.payload ->> 'name', 'unknown'),
        coalesce(v_row.payload ->> 'company', 'unknown'), coalesce(v_row.payload ->> 'email', 'unknown'),
        coalesce(v_row.payload ->> 'domain', 'unknown'), coalesce(v_row.payload ->> 'channel', 'unknown'), v_row.summary)
      else pg_catalog.format('Client email %s on thread %s from %s, subject "%s", received %s. Facts: %s',
        coalesce(v_row.payload ->> 'messageId', v_row.source_event_id), coalesce(v_row.payload ->> 'threadId', 'unknown'),
        coalesce(v_row.payload ->> 'from', 'unknown'), coalesce(v_row.payload ->> 'subject', 'no subject'),
        coalesce(v_row.occurred_at, v_row.received_at), v_row.summary)
    end;
    v_lines := v_lines || case when v_lines = '' then '' else E'\n' end || v_line;
  end loop;

  -- An open mission for the same session (made from the inbox, or for n8n also from the older
  -- business-event path) gets the rows instead of a new mission.
  select m.id into v_mission
  from public.mc_missions m
  where m.owner = p_owner and m.template = v_template_key and m.lifecycle = 'active'
    and exists (select 1 from public.mc_assignments a where a.mission_id = m.id and a.status <> 'accepted')
    and (
      exists (select 1 from public.mc_inbox i where i.owner = p_owner and i.mission_id = m.id
        and i.session_key = p_session and i.kind = p_kind)
      or (p_kind = 'n8n.failed' and exists (select 1 from public.mc_business_events e
        where e.owner = p_owner and e.mission_id = m.id
          and e.source_references ? ('n8n-wf:' || pg_catalog.substr(p_session, 10))))
    )
  order by m.created_at desc, m.id
  limit 1
  for update of m;

  if v_mission is not null then
    foreach v_row in array v_rows loop
      insert into public.mc_mission_events (mission_id, action, actor, note, artifact)
      values (v_mission, case when p_kind = 'n8n.failed' then 'repeat_failure' else 'event_joined' end, v_row.source,
        p_kind, pg_catalog.jsonb_build_object('kind', 'record', 'reference', v_row.source_event_id, 'summary', v_row.summary));
    end loop;
    select exists (
      select 1 from public.mc_hermes_attempts r join public.mc_assignments a on a.id = r.assignment_id
      where a.mission_id = v_mission and r.status in ('leased', 'running')
    ) into v_leased;
    update public.mc_missions
    set source_context = public.mc_inbox_context_append(source_context, v_lines),
      version = version + 1, updated_at = pg_catalog.clock_timestamp()
    where id = v_mission;
    return pg_catalog.jsonb_build_object('status', 'done', 'missionId', v_mission, 'created', false, 'joined', true,
      'note', case when v_leased then 'Arrived during a run; added for the next step.' else 'Joined an open mission.' end);
  end if;

  select * into strict v_template from public.mc_mission_templates where key = v_template_key;
  if p_kind = 'client_email.received' and p_session like 'engagement:%' then
    select e.id into v_engagement from public.engagements e
    where e.owner = p_owner and e.id = pg_catalog.substr(p_session, 12)::uuid;
  end if;
  v_title := pg_catalog.left(case p_kind
    when 'n8n.failed' then 'Automation recovery · ' || coalesce(v_first.payload ->> 'workflowName', v_first.payload ->> 'workflowId')
    when 'lead.received' then 'Lead triage · ' || coalesce(v_first.payload ->> 'company', v_first.payload ->> 'name',
      v_first.payload ->> 'domain', v_first.payload ->> 'email', pg_catalog.substr(p_session, 6))
    else 'Client reply · ' || coalesce(v_first.payload ->> 'subject', v_first.payload ->> 'from', 'new email')
  end, 200);
  v_context := pg_catalog.left('Inbox session: ' || p_session || E'\n' || v_lines, 3000);

  insert into public.mc_missions (
    owner, engagement_id, request_id, template, title, objective, definition_of_done, source_context, priority
  ) values (
    p_owner, v_engagement, p_batch, v_template.key, v_title, v_template.objective, v_template.definition_of_done,
    v_context, 'normal'
  )
  returning id into v_mission;
  perform public.mc_seed_assignments(v_mission, v_template.steps);
  foreach v_row in array v_rows loop
    insert into public.mc_mission_events (mission_id, action, actor, note, artifact)
    values (v_mission, 'event_received', v_row.source, p_kind,
      pg_catalog.jsonb_build_object('kind', 'record', 'reference', v_row.source_event_id, 'summary', v_row.summary));
  end loop;

  return pg_catalog.jsonb_build_object('status', 'done', 'missionId', v_mission, 'created', true, 'joined', false,
    'note', case when v_count = 1 then 'Started a new mission.' else 'Merged ' || v_count || ' events into a new mission.' end);
end;
$function$;

revoke all on function public.mc_inbox_route(uuid, uuid[], text, text, uuid) from public, anon, authenticated, service_role;

-- 10. Worker: route every due group. A group is due when its oldest row's not_before has passed and
-- takes every pending row of the same session and kind. A unit that fails is retried on the next
-- cycles and marked failed after its third attempt; the other units still go through.
create function public.mc_worker_process_inbox(p_key text, p_limit integer default 10)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_group record;
  v_ids uuid[];
  v_unit uuid[];
  v_units uuid[][];
  v_id uuid;
  v_batch uuid;
  v_result jsonb;
  v_processed integer := 0;
  v_joined integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_missions uuid[] := '{}';
  v_count integer;
  v_error text;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception using errcode = '22023', message = 'Invalid limit';
  end if;

  -- Phase 3: overdue owner questions expire before anything else is routed.
  if to_regprocedure('public.mc_owner_requests_expire(uuid)') is not null then
    perform public.mc_owner_requests_expire(v_owner);
  end if;

  for v_group in
    select i.session_key, i.kind, pg_catalog.min(i.received_at) as first_at
    from public.mc_inbox i
    where i.owner = v_owner and i.status = 'pending'
    group by i.session_key, i.kind
    having pg_catalog.min(i.not_before) <= v_now
    order by first_at, i.session_key, i.kind
    limit p_limit
  loop
    select pg_catalog.array_agg(x.id order by x.received_at, x.id) into v_ids
    from (
      select i.id, i.received_at from public.mc_inbox i
      where i.owner = v_owner and i.status = 'pending' and i.session_key = v_group.session_key and i.kind = v_group.kind
      order by i.received_at, i.id
      limit 25
      for update skip locked
    ) x;
    continue when v_ids is null;

    -- Timer and owner-answer rows each act on their own item; everything else is one unit.
    foreach v_id in array v_ids loop
      if v_group.kind in ('timer.fired', 'owner.answer') then
        v_unit := array[v_id];
      elsif v_id = v_ids[1] then
        v_unit := v_ids;
      else
        continue;
      end if;
      v_count := pg_catalog.cardinality(v_unit);
      v_batch := pg_catalog.gen_random_uuid();

      begin
        v_result := public.mc_inbox_route(v_owner, v_unit, v_group.kind, v_group.session_key, v_batch);
        update public.mc_inbox
        set status = v_result ->> 'status', mission_id = coalesce((v_result ->> 'missionId')::uuid, mission_id),
          batch_id = v_batch, note = pg_catalog.left(v_result ->> 'note', 500), done_at = pg_catalog.clock_timestamp()
        where id = any (v_unit);
        if v_result ->> 'status' = 'skipped' then
          v_skipped := v_skipped + v_count;
        else
          v_processed := v_processed + v_count;
          if (v_result ->> 'joined')::boolean then v_joined := v_joined + v_count; end if;
          if (v_result ->> 'created')::boolean then
            v_missions := v_missions || (v_result ->> 'missionId')::uuid;
          end if;
        end if;
      exception when others then
        v_error := pg_catalog.left(sqlerrm, 300);
        update public.mc_inbox
        set attempts = attempts + 1,
          status = case when attempts + 1 >= 3 then 'failed' else 'pending' end,
          note = case when attempts + 1 >= 3 then 'Could not route this item after 3 tries: ' || v_error
            else 'Routing failed, will retry: ' || v_error end
        where id = any (v_unit);
        select pg_catalog.count(*) into v_count from public.mc_inbox where id = any (v_unit) and status = 'failed';
        v_failed := v_failed + v_count;
      end;
    end loop;
  end loop;

  return pg_catalog.jsonb_build_object('processed', v_processed, 'missions', pg_catalog.to_jsonb(v_missions),
    'joined', v_joined, 'skipped', v_skipped, 'failed', v_failed);
end;
$function$;

revoke all on function public.mc_worker_process_inbox(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_process_inbox(text, integer) to anon;

-- 11. A direct answer is accepted as soon as Nash submits it, so the run completes on its own.
-- Internal text only: nothing is sent and nothing was proposed, so no owner stop is needed.
create function public.mc_accept_direct_answer()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_mission public.mc_missions%rowtype;
begin
  if new.step_key <> 'answer' or new.status <> 'submitted' then return new; end if;
  select * into v_mission from public.mc_missions where id = new.mission_id;
  if v_mission.template <> 'direct_answer' or v_mission.lifecycle <> 'active' then return new; end if;
  if pg_catalog.char_length(pg_catalog.btrim(coalesce(new.artifact ->> 'summary', ''))) = 0 then return new; end if;

  update public.mc_assignments
  set status = 'accepted', version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = new.id and status = 'submitted';
  if not found then return new; end if;
  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
  values (new.mission_id, new.id, 'answer_accepted', 'control_plane',
    'Nash answered the question. The answer was accepted automatically.');
  perform public.mc_release_dependencies(new.mission_id, new.id);
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = new.mission_id;
  return new;
end;
$function$;

revoke all on function public.mc_accept_direct_answer() from public, anon, authenticated, service_role;
create trigger mc_direct_answer_on_submit after update of status on public.mc_assignments
for each row when (old.status is distinct from new.status and new.status = 'submitted' and new.step_key = 'answer')
execute function public.mc_accept_direct_answer();

-- 12. New Client Desk leads (not samples) go through the inbox when it is on. The trigger is only
-- created where cd_leads exists, so this file also applies where Client Desk is not installed.
create function public.mc_inbox_on_cd_lead()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_payload jsonb;
  v_session text;
begin
  if new.is_sample or not (public.mc_always_on_get(new.owner)).inbox_enabled then return new; end if;
  v_session := public.mc_inbox_lead_session(null,
    case when new.email ~ '^[^@[:space:]]{1,64}@[A-Za-z0-9.-]{1,190}$' then new.email end, new.id::text);
  v_payload := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'leadId', new.id::text,
    'email', case when new.email ~ '^[^@[:space:]]{1,64}@[A-Za-z0-9.-]{1,190}$' then new.email end,
    'company', nullif(pg_catalog.left(pg_catalog.regexp_replace(coalesce(new.company, ''), '[[:cntrl:]]', ' ', 'g'), 300), ''),
    'name', pg_catalog.left(pg_catalog.regexp_replace(new.name, '[[:cntrl:]]', ' ', 'g'), 300),
    'channel', nullif(pg_catalog.left(pg_catalog.regexp_replace(coalesce(new.channel, new.source, ''), '[[:cntrl:]]', ' ', 'g'), 300), '')
  ));

  insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload, fingerprint, occurred_at)
  values (new.owner, 'lead', new.id::text, 'lead.received', pg_catalog.left(v_session, 240),
    pg_catalog.left('New lead: ' || pg_catalog.regexp_replace(new.name, '[[:cntrl:]]', ' ', 'g')
      || coalesce(' (' || pg_catalog.regexp_replace(new.company, '[[:cntrl:]]', ' ', 'g') || ')', '')
      || coalesce(' via ' || pg_catalog.regexp_replace(coalesce(new.channel, new.source), '[[:cntrl:]]', ' ', 'g'), '')
      || coalesce(E'\n' || new.note, ''), 1200),
    v_payload, pg_catalog.left(v_session, 300), new.received_at)
  on conflict (owner, source, source_event_id) do nothing;
  return new;
end;
$function$;

revoke all on function public.mc_inbox_on_cd_lead() from public, anon, authenticated, service_role;

do $do$
begin
  if to_regclass('public.cd_leads') is not null then
    execute 'drop trigger if exists mc_inbox_cd_lead on public.cd_leads';
    execute 'create trigger mc_inbox_cd_lead after insert on public.cd_leads for each row '
      || 'when (not new.is_sample) execute function public.mc_inbox_on_cd_lead()';
  end if;
end;
$do$;

-- 13. Lead states for the Leads & Pipeline page (followUpDue arrives with phase 2's timers).
create function public.mc_lead_states()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  return pg_catalog.jsonb_build_object('leads', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'leadId', x.lead_id, 'state', x.state, 'missionId', x.mission_id, 'followUpDue', null
    ) order by x.received_at desc)
    from (
      select distinct on (i.payload ->> 'leadId') i.payload ->> 'leadId' as lead_id, i.received_at,
        coalesce(i.mission_id, d.mission_id) as mission_id,
        case
          when i.status = 'pending' then 'queued'
          when i.status = 'failed' then 'failed'
          when coalesce(i.mission_id, d.mission_id) is null then 'done'
          when m.lifecycle = 'canceled' then 'done'
          when c.total > 0 and c.accepted = c.total then 'done'
          when c.blocked > 0 then 'failed'
          when c.submitted > 0 then 'draft_ready'
          else 'drafting'
        end as state
      from public.mc_inbox i
      left join public.mc_inbox d on d.id = i.duplicate_of
      left join public.mc_missions m on m.id = coalesce(i.mission_id, d.mission_id)
      left join lateral (
        select pg_catalog.count(*) as total,
          pg_catalog.count(*) filter (where a.status = 'accepted') as accepted,
          pg_catalog.count(*) filter (where a.status = 'blocked') as blocked,
          pg_catalog.count(*) filter (where a.status = 'submitted') as submitted
        from public.mc_assignments a where a.mission_id = m.id
      ) c on true
      where i.owner = v_owner and i.kind = 'lead.received' and i.payload ? 'leadId'
      order by i.payload ->> 'leadId', i.received_at desc
    ) x
  ), '[]'::jsonb));
end;
$function$;

revoke all on function public.mc_lead_states() from public, anon, authenticated, service_role;
grant execute on function public.mc_lead_states() to authenticated;
