-- Durable, owner-scoped, single-action approval gate for the ClickUp sandbox.
-- Authenticated clients interact through the RPCs below; the backing table is
-- not directly accessible to API roles.

create table public.mc_kickoff_approvals (
  owner uuid not null references auth.users (id) on delete cascade,
  action_key text not null check (action_key = 'clickup-kickoff-sandbox-v1'),
  status text not null check (status in ('dispatching', 'verified', 'needs_review', 'rejected')),
  claim_token uuid,
  task_id text,
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (owner, action_key),
  check ((status = 'dispatching') = (claim_token is not null)),
  check (task_id is null or task_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  check (status <> 'verified' or task_id is not null)
);

alter table public.mc_kickoff_approvals enable row level security;
revoke all on table public.mc_kickoff_approvals from public, anon, authenticated;

create or replace function public.mc_kickoff_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_row public.mc_kickoff_approvals%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  select a.* into v_row
  from public.mc_kickoff_approvals as a
  where a.owner = v_owner and a.action_key = 'clickup-kickoff-sandbox-v1';

  if not found then
    return pg_catalog.jsonb_build_object('status', 'pending');
  end if;

  return pg_catalog.jsonb_build_object('status', v_row.status, 'updatedAt', v_row.updated_at)
    || case when v_row.task_id is null then '{}'::jsonb
            else pg_catalog.jsonb_build_object('taskId', v_row.task_id) end;
end;
$function$;

create or replace function public.mc_kickoff_approve()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_token uuid := pg_catalog.gen_random_uuid();
  v_row public.mc_kickoff_approvals%rowtype;
  v_claimed boolean;
  v_row_count bigint;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  insert into public.mc_kickoff_approvals (owner, action_key, status, claim_token)
  values (v_owner, 'clickup-kickoff-sandbox-v1', 'dispatching', v_token)
  on conflict (owner, action_key) do nothing;
  get diagnostics v_row_count = row_count;
  v_claimed := v_row_count = 1;

  select a.* into strict v_row
  from public.mc_kickoff_approvals as a
  where a.owner = v_owner and a.action_key = 'clickup-kickoff-sandbox-v1';

  return pg_catalog.jsonb_build_object('claimed', v_claimed, 'status', v_row.status, 'updatedAt', v_row.updated_at)
    || case when v_claimed then pg_catalog.jsonb_build_object('claimToken', v_row.claim_token)
            else '{}'::jsonb end
    || case when v_row.task_id is null then '{}'::jsonb
            else pg_catalog.jsonb_build_object('taskId', v_row.task_id) end;
end;
$function$;

create or replace function public.mc_kickoff_reject()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_row public.mc_kickoff_approvals%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  insert into public.mc_kickoff_approvals (owner, action_key, status)
  values (v_owner, 'clickup-kickoff-sandbox-v1', 'rejected')
  on conflict (owner, action_key) do nothing;

  select a.* into strict v_row
  from public.mc_kickoff_approvals as a
  where a.owner = v_owner and a.action_key = 'clickup-kickoff-sandbox-v1';

  return pg_catalog.jsonb_build_object('status', v_row.status, 'updatedAt', v_row.updated_at)
    || case when v_row.task_id is null then '{}'::jsonb
            else pg_catalog.jsonb_build_object('taskId', v_row.task_id) end;
end;
$function$;

create or replace function public.mc_kickoff_finish(p_claim_token uuid, p_status text, p_task_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_row public.mc_kickoff_approvals%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_status is null or p_status not in ('verified', 'needs_review') then
    raise exception using errcode = '22023', message = 'Invalid completion status';
  end if;
  if p_status = 'verified' and (p_task_id is null or p_task_id !~ '^[A-Za-z0-9_-]{1,64}$') then
    raise exception using errcode = '22023', message = 'A safe ClickUp task ID is required';
  end if;
  if p_task_id is not null and p_task_id !~ '^[A-Za-z0-9_-]{1,64}$' then
    raise exception using errcode = '22023', message = 'Unsafe ClickUp task ID';
  end if;

  update public.mc_kickoff_approvals as a
  set status = p_status,
      task_id = p_task_id,
      claim_token = null,
      updated_at = pg_catalog.now()
  where a.owner = v_owner
    and a.action_key = 'clickup-kickoff-sandbox-v1'
    and a.status = 'dispatching'
    and a.claim_token = p_claim_token;

  select a.* into v_row
  from public.mc_kickoff_approvals as a
  where a.owner = v_owner and a.action_key = 'clickup-kickoff-sandbox-v1';

  if not found then
    return pg_catalog.jsonb_build_object('status', 'pending');
  end if;
  return pg_catalog.jsonb_build_object('status', v_row.status, 'updatedAt', v_row.updated_at)
    || case when v_row.task_id is null then '{}'::jsonb
            else pg_catalog.jsonb_build_object('taskId', v_row.task_id) end;
end;
$function$;

create or replace function public.mc_kickoff_reconcile(p_task_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_row public.mc_kickoff_approvals%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_task_id is null or p_task_id !~ '^[A-Za-z0-9_-]{1,64}$' then
    raise exception using errcode = '22023', message = 'A safe ClickUp task ID is required';
  end if;

  update public.mc_kickoff_approvals as a
  set status = 'verified', task_id = p_task_id, claim_token = null, updated_at = pg_catalog.now()
  where a.owner = v_owner
    and a.action_key = 'clickup-kickoff-sandbox-v1'
    and a.status in ('dispatching', 'needs_review');

  select a.* into v_row
  from public.mc_kickoff_approvals as a
  where a.owner = v_owner and a.action_key = 'clickup-kickoff-sandbox-v1';

  if not found then
    return pg_catalog.jsonb_build_object('status', 'pending');
  end if;
  return pg_catalog.jsonb_build_object('status', v_row.status, 'updatedAt', v_row.updated_at)
    || case when v_row.task_id is null then '{}'::jsonb
            else pg_catalog.jsonb_build_object('taskId', v_row.task_id) end;
end;
$function$;

revoke all on function public.mc_kickoff_status() from public, anon;
revoke all on function public.mc_kickoff_approve() from public, anon;
revoke all on function public.mc_kickoff_reject() from public, anon;
revoke all on function public.mc_kickoff_finish(uuid, text, text) from public, anon;
revoke all on function public.mc_kickoff_reconcile(text) from public, anon;
grant execute on function public.mc_kickoff_status() to authenticated;
grant execute on function public.mc_kickoff_approve() to authenticated;
grant execute on function public.mc_kickoff_reject() to authenticated;
grant execute on function public.mc_kickoff_finish(uuid, text, text) to authenticated;
grant execute on function public.mc_kickoff_reconcile(text) to authenticated;
