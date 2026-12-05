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
