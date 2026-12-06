-- Private client dashboard (/dashboard) — run once in the Supabase SQL editor.
--
-- One row per client engagement: checklist ticks, Opportunity Matrix rows and
-- ROI calculator inputs. Row-level security limits every row to the account
-- that created it, so the public anon key in the browser can read nothing
-- without a signed-in session, and a second account would only ever see its
-- own (empty) list.
--
-- After running this:
--   1. Authentication → Users → Add user: create your login (email + password,
--      tick "Auto Confirm User").
--   2. Authentication → Sign In / Providers → turn OFF "Allow new users to sign up",
--      so nobody else can create an account.
--   3. Project Settings → API: copy the Project URL and the anon / publishable
--      key into Vercel as NEXT_PUBLIC_SUPABASE_URL and
--      NEXT_PUBLIC_SUPABASE_ANON_KEY, then redeploy.

create table if not exists public.engagements (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client      text not null check (char_length(client) between 1 and 200),
  project     text not null default '' check (char_length(project) <= 200),
  checks      jsonb not null default '{}'::jsonb,
  opps        jsonb not null default '[]'::jsonb,
  roi         jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists engagements_owner_idx on public.engagements (owner, created_at);

alter table public.engagements enable row level security;

drop policy if exists "Owner reads own engagements" on public.engagements;
drop policy if exists "Owner creates own engagements" on public.engagements;
drop policy if exists "Owner updates own engagements" on public.engagements;
drop policy if exists "Owner deletes own engagements" on public.engagements;

create policy "Owner reads own engagements" on public.engagements
  for select to authenticated using (owner = auth.uid());

create policy "Owner creates own engagements" on public.engagements
  for insert to authenticated with check (owner = auth.uid());

create policy "Owner updates own engagements" on public.engagements
  for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

create policy "Owner deletes own engagements" on public.engagements
  for delete to authenticated using (owner = auth.uid());

-- Keep updated_at honest without trusting the browser's clock.
-- Empty search_path, per Supabase's security advisor for functions.
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists engagements_touch on public.engagements;
create trigger engagements_touch before update on public.engagements
  for each row execute function public.touch_updated_at();

-- ── Redesigned desk (2026-11-22) ─────────────────────────────────────
-- Safe to re-run. Adds timeline tasks and meetings to each engagement,
-- per-account desk settings, and a private bucket for uploaded wallpapers.

alter table public.engagements
  add column if not exists tasks  jsonb not null default '[]'::jsonb,
  add column if not exists events jsonb not null default '[]'::jsonb;

create table if not exists public.desk_settings (
  owner       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

alter table public.desk_settings enable row level security;

drop policy if exists "Owner reads own desk settings" on public.desk_settings;
drop policy if exists "Owner creates own desk settings" on public.desk_settings;
drop policy if exists "Owner updates own desk settings" on public.desk_settings;

create policy "Owner reads own desk settings" on public.desk_settings
  for select to authenticated using (owner = (select auth.uid()));
create policy "Owner creates own desk settings" on public.desk_settings
  for insert to authenticated with check (owner = (select auth.uid()));
create policy "Owner updates own desk settings" on public.desk_settings
  for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

drop trigger if exists desk_settings_touch on public.desk_settings;
create trigger desk_settings_touch before update on public.desk_settings
  for each row execute function public.touch_updated_at();

-- Private bucket; each account only reads and writes its own folder (<uid>/...).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('desk-wallpapers', 'desk-wallpapers', false, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "Owner reads own wallpapers" on storage.objects;
drop policy if exists "Owner uploads own wallpapers" on storage.objects;
drop policy if exists "Owner deletes own wallpapers" on storage.objects;

create policy "Owner reads own wallpapers" on storage.objects
  for select to authenticated
  using (bucket_id = 'desk-wallpapers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owner uploads own wallpapers" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'desk-wallpapers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owner deletes own wallpapers" on storage.objects
  for delete to authenticated
  using (bucket_id = 'desk-wallpapers' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- Desk content key (2026-11-23)
--
-- The playbook text and app code ship encrypted inside public/dashboard/index.html
-- (this repo is public). The page fetches this key after sign-in and decrypts in
-- the browser. Read-only for the owner; set or rotate it from the SQL editor.
-- The key value itself is never committed here.
-- ---------------------------------------------------------------------------

create table if not exists public.desk_keys (
  owner uuid primary key references auth.users (id) on delete cascade,
  content_key text not null,
  updated_at timestamptz not null default now()
);

alter table public.desk_keys enable row level security;

drop policy if exists "desk_keys: owner reads" on public.desk_keys;
create policy "desk_keys: owner reads" on public.desk_keys
  for select to authenticated using (owner = (select auth.uid()));

revoke insert, update, delete on public.desk_keys from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Idea Generator runs (2026-11-30)
--
-- Backs the dashboard's Ideas tab. One row per imported run.json; owner only.
-- Same owner-only RLS pattern as desk_settings.
-- ---------------------------------------------------------------------------

create table if not exists public.idea_runs (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  run         text not null check (char_length(run) between 1 and 200),
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (owner, run)
);

alter table public.idea_runs enable row level security;

drop policy if exists "Owner reads own idea runs" on public.idea_runs;
drop policy if exists "Owner creates own idea runs" on public.idea_runs;
drop policy if exists "Owner updates own idea runs" on public.idea_runs;
drop policy if exists "Owner deletes own idea runs" on public.idea_runs;

create policy "Owner reads own idea runs" on public.idea_runs
  for select to authenticated using (owner = (select auth.uid()));
create policy "Owner creates own idea runs" on public.idea_runs
  for insert to authenticated with check (owner = (select auth.uid()));
create policy "Owner updates own idea runs" on public.idea_runs
  for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "Owner deletes own idea runs" on public.idea_runs
  for delete to authenticated using (owner = (select auth.uid()));

drop trigger if exists idea_runs_touch on public.idea_runs;
create trigger idea_runs_touch before update on public.idea_runs
  for each row execute function public.touch_updated_at();

-- ---------- live idea runs (worker on Ramon's Mac) ----------
alter table public.idea_runs alter column data set default '{}'::jsonb;
alter table public.idea_runs add column if not exists input  jsonb;
alter table public.idea_runs add column if not exists status text;
alter table public.idea_runs add column if not exists stage  text;
alter table public.idea_runs add column if not exists gate   jsonb;
alter table public.idea_runs add column if not exists answer jsonb;
alter table public.idea_runs add column if not exists log    jsonb not null default '[]'::jsonb;
alter table public.idea_runs add column if not exists error  text;

alter table public.idea_runs drop constraint if exists idea_runs_status_check;
alter table public.idea_runs add constraint idea_runs_status_check check (
  status is null or status in ('queued','running','waiting_gate1','waiting_gate2','answered','done','failed','cancelled'));

create index if not exists idea_runs_status_idx on public.idea_runs (status) where status in ('queued','answered','running');

create table if not exists public.idea_worker (
  owner    uuid primary key references auth.users (id) on delete cascade,
  seen_at  timestamptz not null default now(),
  version  text
);
alter table public.idea_worker enable row level security;
revoke insert, update, delete on public.idea_worker from anon, authenticated;
drop policy if exists "Owner reads own worker" on public.idea_worker;
create policy "Owner reads own worker" on public.idea_worker
  for select to authenticated using (owner = (select auth.uid()));

alter table public.idea_worker add column if not exists paused boolean not null default false;

-- Update only the account's own pause switch. A first pause must not look like a heartbeat.
create or replace function public.set_idea_worker_paused(p_paused boolean)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare account uuid := auth.uid();
begin
  if account is null or p_paused is null then
    raise exception 'A signed-in account and pause setting are required';
  end if;
  insert into public.idea_worker (owner, seen_at, paused)
    values (account, 'epoch'::timestamptz, p_paused)
    on conflict (owner) do update set paused = excluded.paused;
  return p_paused;
end;
$$;

-- ---------- v2: chat messages, waiting_reply, usage-limit pause ----------
alter table public.idea_runs add column if not exists retry_after timestamptz;
alter table public.idea_runs drop constraint if exists idea_runs_status_check;
alter table public.idea_runs add constraint idea_runs_status_check check (
  status is null or status in ('queued','running','waiting_gate1','waiting_gate2','waiting_reply','answered','done','failed','cancelled'));

-- Serialize the pause switch and a claim on the same worker row.
create or replace function public.claim_idea_run(p_owner uuid, p_id uuid, p_status text)
returns setof public.idea_runs
language plpgsql set search_path = ''
as $$
declare stop_new_runs boolean;
begin
  if p_status is null or p_status not in ('queued', 'answered', 'waiting_reply') then
    return;
  end if;
  select w.paused into stop_new_runs from public.idea_worker w
    where w.owner = p_owner for update;
  if not found or stop_new_runs then
    return;
  end if;
  return query update public.idea_runs r set status = 'running', retry_after = null
    where r.owner = p_owner and r.id = p_id and r.status = p_status
    returning r.*;
end;
$$;

revoke all on function public.set_idea_worker_paused(boolean) from public, anon, authenticated;
grant execute on function public.set_idea_worker_paused(boolean) to authenticated;
revoke all on function public.claim_idea_run(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_idea_run(uuid, uuid, text) to service_role;

create table if not exists public.idea_messages (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  run_id uuid not null references public.idea_runs(id) on delete cascade,
  at timestamptz not null default now(),
  role text not null check (role in ('ai','user','system')),
  kind text not null check (kind in ('text','question','gate','status','note')),
  body text not null default '',
  options jsonb,
  answer jsonb,
  answered_at timestamptz,
  meta jsonb
);
create index if not exists idea_messages_run_at on public.idea_messages (run_id, at);
alter table public.idea_messages enable row level security;
drop policy if exists idea_messages_select on public.idea_messages;
create policy idea_messages_select on public.idea_messages for select using (owner = auth.uid());
drop policy if exists idea_messages_insert on public.idea_messages;
create policy idea_messages_insert on public.idea_messages for insert
  with check (owner = auth.uid() and role = 'user' and kind in ('text','note'));
drop policy if exists idea_messages_answer on public.idea_messages;
create policy idea_messages_answer on public.idea_messages for update
  using (owner = auth.uid() and kind in ('question','gate') and answered_at is null)
  with check (owner = auth.uid());
revoke update on public.idea_messages from authenticated;
grant update (answer, answered_at) on public.idea_messages to authenticated;
revoke delete on public.idea_messages from authenticated;

-- ---------- v2.1 hardening: idea_messages ----------
-- Safe to re-run. The adapter inserts only run_id, role, kind, body (owner, id, at come from defaults),
-- so the column grant below is enough for it.
drop policy if exists idea_messages_select on public.idea_messages;
create policy idea_messages_select on public.idea_messages for select
  using (owner = (select auth.uid()));
drop policy if exists idea_messages_insert on public.idea_messages;
create policy idea_messages_insert on public.idea_messages for insert
  with check (
    owner = (select auth.uid())
    and role = 'user' and kind in ('text','note')
    and exists (select 1 from public.idea_runs r where r.id = run_id and r.owner = (select auth.uid()))
  );
drop policy if exists idea_messages_answer on public.idea_messages;
create policy idea_messages_answer on public.idea_messages for update
  using (owner = (select auth.uid()) and kind in ('question','gate') and answered_at is null)
  with check (owner = (select auth.uid()));
revoke all on public.idea_messages from anon;
revoke insert on public.idea_messages from authenticated;
grant insert (run_id, role, kind, body) on public.idea_messages to authenticated;


-- ---------- v3: scoped worker RPCs, leases, waiting_reply index, hardening ----------
revoke all on public.desk_keys, public.idea_runs, public.idea_worker from anon;

drop policy if exists idea_messages_answer on public.idea_messages;
create policy idea_messages_answer on public.idea_messages for update to authenticated
  using (owner = (select auth.uid()) and kind in ('question','gate') and answered_at is null)
  with check (owner = (select auth.uid()) and answered_at is not null);

alter table public.idea_runs
  add column if not exists lease_owner text,
  add column if not exists lease_expires_at timestamptz;

create index if not exists idea_runs_waiting_reply_idx
  on public.idea_runs (owner, created_at)
  where status = 'waiting_reply';

create or replace function public.claim_idea_run(p_owner uuid, p_id uuid, p_status text)
returns setof public.idea_runs
language plpgsql set search_path = ''
as $$
declare stop_new_runs boolean;
begin
  if p_status is null or p_status not in ('queued', 'answered', 'waiting_reply') then
    return;
  end if;
  select w.paused into stop_new_runs from public.idea_worker w
    where w.owner = p_owner for update;
  if not found or stop_new_runs then
    return;
  end if;
  return query update public.idea_runs r
    set status = 'running', retry_after = null
    where r.owner = p_owner
      and r.id = p_id
      and r.status = p_status
      and (r.retry_after is null or r.retry_after <= now())
    returning r.*;
end;
$$;

create table if not exists public.idea_worker_keys (
  owner uuid primary key references auth.users(id) on delete cascade,
  key_digest bytea not null unique check (octet_length(key_digest) = 32),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.idea_worker_keys enable row level security;
revoke all on public.idea_worker_keys from anon, authenticated;

drop trigger if exists idea_worker_keys_touch on public.idea_worker_keys;
create trigger idea_worker_keys_touch before update on public.idea_worker_keys
  for each row execute function public.touch_updated_at();

create or replace function public.idea_worker_owner(p_key text) returns uuid
language sql stable security definer set search_path = ''
as $$
  select owner from public.idea_worker_keys
  where p_key ~ '^[a-f0-9]{64}$' and key_digest = sha256(convert_to(p_key, 'UTF8'))
$$;
revoke all on function public.idea_worker_owner(text) from public, anon, authenticated;

create or replace function public.idea_worker_heartbeat(
  p_key text, p_version text, p_worker_id text default null, p_lease_seconds integer default 120
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := public.idea_worker_owner(p_key);
  v_paused boolean := false;
  v_lease integer := greatest(30, least(coalesce(p_lease_seconds, 120), 900));
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  insert into public.idea_worker (owner, seen_at, version)
    values (v_owner, now(), coalesce(nullif(trim(p_version), ''), '2'))
    on conflict (owner) do update
      set seen_at = now(), version = coalesce(nullif(trim(excluded.version), ''), public.idea_worker.version)
    returning paused into v_paused;
  if p_worker_id is not null and trim(p_worker_id) <> '' then
    update public.idea_runs
      set lease_expires_at = now() + make_interval(secs => v_lease)
      where owner = v_owner and status = 'running' and lease_owner = p_worker_id;
  end if;
  return jsonb_build_object('owner', v_owner, 'paused', v_paused);
end;
$$;

create or replace function public.idea_worker_claim_next(
  p_key text, p_worker_id text, p_lease_seconds integer default 120
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := public.idea_worker_owner(p_key);
  v_paused boolean;
  v_lease integer := greatest(30, least(coalesce(p_lease_seconds, 120), 900));
  v_run public.idea_runs;
  v_reply public.idea_messages;
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  select w.paused into v_paused from public.idea_worker w where w.owner = v_owner for update;
  if not found or v_paused then return null; end if;

  update public.idea_runs
    set status = 'queued', lease_owner = null, lease_expires_at = null
    where owner = v_owner and status = 'running'
      and lease_expires_at is not null and lease_expires_at < now();

  select r.* into v_run from public.idea_runs r
    where r.owner = v_owner and r.status in ('queued', 'answered')
      and (r.retry_after is null or r.retry_after <= now())
    order by r.created_at asc limit 1 for update skip locked;
  if found then
    update public.idea_runs
      set status = 'running', retry_after = null, lease_owner = p_worker_id,
          lease_expires_at = now() + make_interval(secs => v_lease)
      where id = v_run.id;
    return jsonb_build_object('run', to_jsonb(v_run), 'pre_status', v_run.status, 'reply_message', null);
  end if;

  select r.* into v_run from public.idea_runs r
    where r.owner = v_owner and r.status = 'waiting_reply'
      and exists (
        select 1 from public.idea_messages msg
        where msg.run_id = r.id and msg.owner = v_owner and msg.kind = 'question'
          and msg.answered_at is not null
          and (msg.meta is null or not (msg.meta ? 'consumed') or msg.meta ->> 'consumed' is null)
      )
    order by r.created_at asc limit 1 for update skip locked;
  if not found then return null; end if;

  select msg.* into v_reply from public.idea_messages msg
    where msg.run_id = v_run.id and msg.owner = v_owner and msg.kind = 'question'
      and msg.answered_at is not null
      and (msg.meta is null or not (msg.meta ? 'consumed') or msg.meta ->> 'consumed' is null)
    order by msg.at desc limit 1;

  update public.idea_runs
    set status = 'running', retry_after = null, lease_owner = p_worker_id,
        lease_expires_at = now() + make_interval(secs => v_lease)
    where id = v_run.id;
  return jsonb_build_object('run', to_jsonb(v_run), 'pre_status', 'waiting_reply', 'reply_message', to_jsonb(v_reply));
end;
$$;

create or replace function public.idea_worker_get_run_status(p_key text, p_run_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := public.idea_worker_owner(p_key); v_status text;
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  select status into v_status from public.idea_runs where id = p_run_id and owner = v_owner;
  return v_status;
end;
$$;

create or replace function public.idea_worker_update_run(
  p_key text, p_run_id uuid, p_expected_statuses text[], p_patch jsonb
) returns setof public.idea_runs language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := public.idea_worker_owner(p_key);
  v_next_status text := case when p_patch ? 'status' then p_patch ->> 'status' else null end;
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  return query update public.idea_runs r
    set status = case when p_patch ? 'status' then p_patch ->> 'status' else r.status end,
        stage = case when p_patch ? 'stage' then p_patch ->> 'stage' else r.stage end,
        gate = case when p_patch ? 'gate' then p_patch -> 'gate' else r.gate end,
        answer = case when p_patch ? 'answer' then p_patch -> 'answer' else r.answer end,
        data = case when p_patch ? 'data' then coalesce(p_patch -> 'data', '{}'::jsonb) else r.data end,
        log = case when p_patch ? 'log' then coalesce(p_patch -> 'log', '[]'::jsonb) else r.log end,
        error = case when p_patch ? 'error' then p_patch ->> 'error' else r.error end,
        retry_after = case when p_patch ? 'retry_after' then (p_patch ->> 'retry_after')::timestamptz else r.retry_after end,
        lease_owner = case when v_next_status is not null and v_next_status <> 'running' then null
                           when p_patch ? 'lease_owner' then p_patch ->> 'lease_owner' else r.lease_owner end,
        lease_expires_at = case when v_next_status is not null and v_next_status <> 'running' then null
                                when p_patch ? 'lease_expires_at' then (p_patch ->> 'lease_expires_at')::timestamptz else r.lease_expires_at end
    where r.id = p_run_id and r.owner = v_owner
      and (p_expected_statuses is null or r.status = any(p_expected_statuses))
    returning r.*;
end;
$$;

create or replace function public.idea_worker_post_message(
  p_key text, p_run_id uuid, p_role text, p_kind text, p_body text, p_options jsonb default null, p_meta jsonb default null
) returns setof public.idea_messages language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := public.idea_worker_owner(p_key); v_status text;
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  select status into v_status from public.idea_runs where id = p_run_id and owner = v_owner;
  if not found or v_status = 'cancelled' then return; end if;
  return query insert into public.idea_messages (owner, run_id, role, kind, body, options, meta)
    values (v_owner, p_run_id, p_role, p_kind, left(coalesce(p_body, ''), 4000), p_options, p_meta)
    returning *;
end;
$$;

create or replace function public.idea_worker_list_messages(p_key text, p_run_id uuid, p_since timestamptz default null)
returns setof public.idea_messages language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := public.idea_worker_owner(p_key);
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  return query select m.* from public.idea_messages m
    where m.owner = v_owner and m.run_id = p_run_id and (p_since is null or m.at >= p_since)
    order by m.at asc;
end;
$$;

create or replace function public.idea_worker_consume_message(p_key text, p_message_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := public.idea_worker_owner(p_key); v_count integer;
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  update public.idea_messages set meta = coalesce(meta, '{}'::jsonb) || '{"consumed":true}'::jsonb
    where id = p_message_id and owner = v_owner;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

revoke all on function public.idea_worker_heartbeat(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.idea_worker_heartbeat(text, text, text, integer) to anon, service_role;
revoke all on function public.idea_worker_claim_next(text, text, integer) from public, anon, authenticated;
grant execute on function public.idea_worker_claim_next(text, text, integer) to anon, service_role;
revoke all on function public.idea_worker_get_run_status(text, uuid) from public, anon, authenticated;
grant execute on function public.idea_worker_get_run_status(text, uuid) to anon, service_role;
revoke all on function public.idea_worker_update_run(text, uuid, text[], jsonb) from public, anon, authenticated;
grant execute on function public.idea_worker_update_run(text, uuid, text[], jsonb) to anon, service_role;
revoke all on function public.idea_worker_post_message(text, uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.idea_worker_post_message(text, uuid, text, text, text, jsonb, jsonb) to anon, service_role;
revoke all on function public.idea_worker_list_messages(text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.idea_worker_list_messages(text, uuid, timestamptz) to anon, service_role;
revoke all on function public.idea_worker_consume_message(text, uuid) from public, anon, authenticated;
grant execute on function public.idea_worker_consume_message(text, uuid) to anon, service_role;

do $$
begin
  execute 'alter publication supabase_realtime add table public.idea_runs, public.idea_messages';
exception
  when undefined_object or duplicate_object then null;
end $$;
