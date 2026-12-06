-- Ideas worker scoped RPCs, leases, waiting_reply index, and RLS hardening.
-- Safe to re-run (idempotent).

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

-- Update claim_idea_run to also enforce retry_after.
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

-- Scoped worker keys (mirrors mc_worker_keys). The worker authenticates with anon key + 64-hex key.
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
  p_key text,
  p_version text,
  p_worker_id text default null,
  p_lease_seconds integer default 120
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.idea_worker_owner(p_key);
  v_paused boolean := false;
  v_lease integer := greatest(30, least(coalesce(p_lease_seconds, 120), 900));
begin
  if v_owner is null then
    raise exception 'unauthorized';
  end if;
  insert into public.idea_worker (owner, seen_at, version)
    values (v_owner, now(), coalesce(nullif(trim(p_version), ''), '2'))
    on conflict (owner) do update
      set seen_at = now(),
          version = coalesce(nullif(trim(excluded.version), ''), public.idea_worker.version)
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
  p_key text,
  p_worker_id text,
  p_lease_seconds integer default 120
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.idea_worker_owner(p_key);
  v_paused boolean;
  v_lease integer := greatest(30, least(coalesce(p_lease_seconds, 120), 900));
  v_run public.idea_runs;
  v_reply public.idea_messages;
begin
  if v_owner is null then
    raise exception 'unauthorized';
  end if;
  select w.paused into v_paused from public.idea_worker w
    where w.owner = v_owner for update;
  if not found or v_paused then
    return null;
  end if;

  -- Reclaim expired leases on abandoned running rows.
  update public.idea_runs
    set status = 'queued', lease_owner = null, lease_expires_at = null
    where owner = v_owner and status = 'running'
      and lease_expires_at is not null and lease_expires_at < now();

  -- 1. Oldest due queued or answered run.
  select r.* into v_run
    from public.idea_runs r
    where r.owner = v_owner
      and r.status in ('queued', 'answered')
      and (r.retry_after is null or r.retry_after <= now())
    order by r.created_at asc
    limit 1
    for update skip locked;

  if found then
    update public.idea_runs
      set status = 'running',
          retry_after = null,
          lease_owner = p_worker_id,
          lease_expires_at = now() + make_interval(secs => v_lease)
      where id = v_run.id;
    return jsonb_build_object('run', to_jsonb(v_run), 'pre_status', v_run.status, 'reply_message', null);
  end if;

  -- 2. Any waiting_reply run with an answered, unconsumed question (no 20-row cap starvation).
  select r.* into v_run
    from public.idea_runs r
    where r.owner = v_owner and r.status = 'waiting_reply'
      and exists (
        select 1 from public.idea_messages msg
        where msg.run_id = r.id
          and msg.owner = v_owner
          and msg.kind = 'question'
          and msg.answered_at is not null
          and (msg.meta is null or not (msg.meta ? 'consumed') or msg.meta ->> 'consumed' is null)
      )
    order by r.created_at asc
    limit 1
    for update skip locked;

  if not found then
    return null;
  end if;

  select msg.* into v_reply
    from public.idea_messages msg
    where msg.run_id = v_run.id
      and msg.owner = v_owner
      and msg.kind = 'question'
      and msg.answered_at is not null
      and (msg.meta is null or not (msg.meta ? 'consumed') or msg.meta ->> 'consumed' is null)
    order by msg.at desc
    limit 1;

  update public.idea_runs
    set status = 'running',
        retry_after = null,
        lease_owner = p_worker_id,
        lease_expires_at = now() + make_interval(secs => v_lease)
    where id = v_run.id;

  return jsonb_build_object('run', to_jsonb(v_run), 'pre_status', 'waiting_reply', 'reply_message', to_jsonb(v_reply));
end;
$$;

create or replace function public.idea_worker_get_run_status(p_key text, p_run_id uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner uuid := public.idea_worker_owner(p_key);
  v_status text;
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  select status into v_status from public.idea_runs where id = p_run_id and owner = v_owner;
  return v_status;
end;
$$;

create or replace function public.idea_worker_update_run(
  p_key text,
  p_run_id uuid,
  p_expected_statuses text[],
  p_patch jsonb
) returns setof public.idea_runs
language plpgsql security definer set search_path = ''
as $$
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
                           when p_patch ? 'lease_owner' then p_patch ->> 'lease_owner'
                           else r.lease_owner end,
        lease_expires_at = case when v_next_status is not null and v_next_status <> 'running' then null
                                when p_patch ? 'lease_expires_at' then (p_patch ->> 'lease_expires_at')::timestamptz
                                else r.lease_expires_at end
    where r.id = p_run_id
      and r.owner = v_owner
      and (p_expected_statuses is null or r.status = any(p_expected_statuses))
    returning r.*;
end;
$$;

create or replace function public.idea_worker_post_message(
  p_key text,
  p_run_id uuid,
  p_role text,
  p_kind text,
  p_body text,
  p_options jsonb default null,
  p_meta jsonb default null
) returns setof public.idea_messages
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.idea_worker_owner(p_key);
  v_status text;
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  select status into v_status from public.idea_runs where id = p_run_id and owner = v_owner;
  if not found or v_status = 'cancelled' then
    return;
  end if;
  return query insert into public.idea_messages (owner, run_id, role, kind, body, options, meta)
    values (v_owner, p_run_id, p_role, p_kind, left(coalesce(p_body, ''), 4000), p_options, p_meta)
    returning *;
end;
$$;

create or replace function public.idea_worker_list_messages(p_key text, p_run_id uuid, p_since timestamptz default null)
returns setof public.idea_messages
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner uuid := public.idea_worker_owner(p_key);
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  return query select m.* from public.idea_messages m
    where m.owner = v_owner and m.run_id = p_run_id
      and (p_since is null or m.at >= p_since)
    order by m.at asc;
end;
$$;

create or replace function public.idea_worker_consume_message(p_key text, p_message_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.idea_worker_owner(p_key);
  v_count integer;
begin
  if v_owner is null then raise exception 'unauthorized'; end if;
  update public.idea_messages
    set meta = coalesce(meta, '{}'::jsonb) || '{"consumed":true}'::jsonb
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
