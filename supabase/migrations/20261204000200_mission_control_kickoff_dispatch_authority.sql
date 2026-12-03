-- A separately provisioned, hashed control key gates all write operations.
-- No key material is seeded by this migration.

create table public.mc_kickoff_control_key (
  singleton boolean primary key default true check (singleton),
  key_digest bytea not null
);

alter table public.mc_kickoff_control_key enable row level security;
revoke all on table public.mc_kickoff_control_key from public, anon, authenticated;

alter table public.mc_kickoff_approvals
  add column dispatch_granted_at timestamptz;

revoke all on function public.mc_kickoff_approve() from public, anon, authenticated;
revoke all on function public.mc_kickoff_reject() from public, anon, authenticated;
revoke all on function public.mc_kickoff_finish(uuid, text, text) from public, anon, authenticated;
revoke all on function public.mc_kickoff_reconcile(text) from public, anon, authenticated;

create or replace function public.mc_kickoff_key_valid(p_control_key text)
returns boolean
language sql
security definer
set search_path = ''
as $function$
  select p_control_key is not null
    and p_control_key ~ '^[0-9a-f]{64}$'
    and exists (
      select 1
      from public.mc_kickoff_control_key as k
      where k.singleton
        and k.key_digest = pg_catalog.sha256(pg_catalog.convert_to(p_control_key, 'UTF8'))
    );
$function$;
revoke all on function public.mc_kickoff_key_valid(text) from public, anon, authenticated;

create or replace function public.mc_kickoff_approve_v2(p_control_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not public.mc_kickoff_key_valid(p_control_key) then
    raise exception using errcode = '28000', message = 'Invalid control key';
  end if;
  return public.mc_kickoff_approve();
end;
$function$;

create or replace function public.mc_kickoff_reject_v2(p_control_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not public.mc_kickoff_key_valid(p_control_key) then
    raise exception using errcode = '28000', message = 'Invalid control key';
  end if;
  return public.mc_kickoff_reject();
end;
$function$;

create or replace function public.mc_kickoff_finish_v2(
  p_control_key text, p_claim_token uuid, p_status text, p_task_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
begin
  if not public.mc_kickoff_key_valid(p_control_key) then
    raise exception using errcode = '28000', message = 'Invalid control key';
  end if;
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_status = 'verified' and not exists (
    select 1 from public.mc_kickoff_approvals as a
    where a.owner = v_owner
      and a.action_key = 'clickup-kickoff-sandbox-v1'
      and a.status = 'dispatching'
      and a.claim_token = p_claim_token
      and a.dispatch_granted_at is not null
  ) then
    raise exception using errcode = '42501', message = 'Dispatch was not authorized';
  end if;
  return public.mc_kickoff_finish(p_claim_token, p_status, p_task_id);
end;
$function$;

create or replace function public.mc_kickoff_reconcile_v2(p_control_key text, p_task_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not public.mc_kickoff_key_valid(p_control_key) then
    raise exception using errcode = '28000', message = 'Invalid control key';
  end if;
  return public.mc_kickoff_reconcile(p_task_id);
end;
$function$;

create or replace function public.mc_kickoff_consume_v2(
  p_control_key text, p_owner uuid, p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows bigint;
begin
  if not public.mc_kickoff_key_valid(p_control_key) then
    raise exception using errcode = '28000', message = 'Invalid control key';
  end if;
  if p_owner is null or p_claim_token is null then
    return false;
  end if;

  update public.mc_kickoff_approvals as a
  set dispatch_granted_at = pg_catalog.clock_timestamp()
  where a.owner = p_owner
    and a.action_key = 'clickup-kickoff-sandbox-v1'
    and a.status = 'dispatching'
    and a.claim_token = p_claim_token
    and a.dispatch_granted_at is null
    and a.updated_at >= pg_catalog.clock_timestamp() - interval '2 minutes';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$function$;

revoke all on function public.mc_kickoff_approve_v2(text) from public, anon;
revoke all on function public.mc_kickoff_reject_v2(text) from public, anon;
revoke all on function public.mc_kickoff_finish_v2(text, uuid, text, text) from public, anon;
revoke all on function public.mc_kickoff_reconcile_v2(text, text) from public, anon;
revoke all on function public.mc_kickoff_consume_v2(text, uuid, uuid) from public;
grant execute on function public.mc_kickoff_approve_v2(text) to authenticated;
grant execute on function public.mc_kickoff_reject_v2(text) to authenticated;
grant execute on function public.mc_kickoff_finish_v2(text, uuid, text, text) to authenticated;
grant execute on function public.mc_kickoff_reconcile_v2(text, text) to authenticated;
grant execute on function public.mc_kickoff_consume_v2(text, uuid, uuid) to anon, authenticated;
