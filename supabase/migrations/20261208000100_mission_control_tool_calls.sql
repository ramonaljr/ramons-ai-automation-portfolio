-- Mission Control agent tools: an append-only log of every tool call an agent makes through the
-- Agent Tools MCP workflow in n8n. The workflow writes with a dedicated tool-log key (only its
-- SHA-256 digest is stored); the owner and the worker can read the log per assignment.
-- Write the file only; apply it after review, in timestamp order.

create table public.mc_tool_log_keys (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  key_digest bytea not null unique check (pg_catalog.octet_length(key_digest) = 32),
  created_at timestamptz not null default pg_catalog.now(),
  revoked_at timestamptz
);

create table public.mc_tool_calls (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  mission_id uuid not null references public.mc_missions (id) on delete cascade,
  assignment_id uuid not null references public.mc_assignments (id) on delete cascade,
  profile text not null check (pg_catalog.char_length(profile) between 1 and 64),
  tool text not null check (tool in (
    'crm_lookup', 'drive_search', 'drive_read', 'clickup_task_read', 'sheet_read', 'web_fetch',
    'gmail_create_draft', 'sandbox_sheet_append', 'sandbox_doc_create', 'clickup_comment'
  )),
  args_digest text not null check (args_digest ~ '^[a-f0-9]{64}$'),
  outcome text not null check (outcome in ('ok', 'refused', 'error')),
  detail text check (detail is null or pg_catalog.char_length(detail) <= 300),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index mc_tool_calls_assignment_idx on public.mc_tool_calls (assignment_id, created_at);
create index mc_tool_calls_owner_idx on public.mc_tool_calls (owner, created_at desc);

alter table public.mc_tool_log_keys enable row level security;
alter table public.mc_tool_calls enable row level security;
revoke all on public.mc_tool_log_keys, public.mc_tool_calls from public, anon, authenticated;
grant select on public.mc_tool_calls to authenticated;

-- Owner read only. There is no insert, update or delete policy: rows arrive through
-- mc_tool_log_insert and are never edited.
create policy mc_tool_calls_owner_read on public.mc_tool_calls
  for select to authenticated using (owner = (select auth.uid()));

-- Insert RPC for the n8n tool workflow. The credential is the 64-char hex tool-log key; arguments
-- are never stored, only their digest and a short status detail.
create or replace function public.mc_tool_log_insert(p_owner uuid, p_credential text, p_call jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_mission_id uuid;
  v_assignment_id uuid;
  v_detail text;
  v_assignee text;
  v_id uuid;
begin
  if p_owner is null or p_credential is null or p_credential !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '28000', message = 'Invalid tool log credential';
  end if;

  perform 1 from public.mc_tool_log_keys
  where owner = p_owner and revoked_at is null
    and key_digest = pg_catalog.sha256(pg_catalog.convert_to(p_credential, 'UTF8'))
  for share;
  if not found then
    raise exception using errcode = '28000', message = 'Invalid tool log credential';
  end if;

  if pg_catalog.jsonb_typeof(p_call) is distinct from 'object' or pg_catalog.pg_column_size(p_call) > 4096
    or p_call - array['missionId', 'assignmentId', 'profile', 'tool', 'argsDigest', 'outcome', 'detail'] <> '{}'::jsonb
    or pg_catalog.jsonb_typeof(p_call -> 'missionId') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_call -> 'assignmentId') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_call -> 'profile') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_call -> 'tool') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_call -> 'argsDigest') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_call -> 'outcome') is distinct from 'string'
    or (p_call ? 'detail' and pg_catalog.jsonb_typeof(p_call -> 'detail') not in ('string', 'null'))
    or p_call ->> 'missionId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or p_call ->> 'assignmentId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or p_call ->> 'argsDigest' !~ '^[a-f0-9]{64}$'
    or p_call ->> 'outcome' not in ('ok', 'refused', 'error')
    or p_call ->> 'tool' not in (
      'crm_lookup', 'drive_search', 'drive_read', 'clickup_task_read', 'sheet_read', 'web_fetch',
      'gmail_create_draft', 'sandbox_sheet_append', 'sandbox_doc_create', 'clickup_comment')
    or pg_catalog.char_length(p_call ->> 'profile') not between 1 and 64
  then
    raise exception using errcode = '22023', message = 'Invalid tool call record';
  end if;

  v_mission_id := (p_call ->> 'missionId')::uuid;
  v_assignment_id := (p_call ->> 'assignmentId')::uuid;
  v_detail := pg_catalog.left(pg_catalog.regexp_replace(coalesce(p_call ->> 'detail', ''), '[[:cntrl:]]', ' ', 'g'), 300);

  -- The logged profile is the assignment's assignee, never the agent's own claim.
  select a.assignee into v_assignee
  from public.mc_assignments a
  join public.mc_missions m on m.id = a.mission_id
  where a.id = v_assignment_id and a.mission_id = v_mission_id and m.owner = p_owner;
  if not found then
    raise exception using errcode = '22023', message = 'Unknown assignment';
  end if;

  insert into public.mc_tool_calls (owner, mission_id, assignment_id, profile, tool, args_digest, outcome, detail)
  values (p_owner, v_mission_id, v_assignment_id,
    pg_catalog.left(v_assignee, 64), p_call ->> 'tool', p_call ->> 'argsDigest',
    p_call ->> 'outcome', nullif(v_detail, ''))
  returning id into v_id;

  return pg_catalog.jsonb_build_object('id', v_id);
end;
$function$;

revoke all on function public.mc_tool_log_insert(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_tool_log_insert(uuid, text, jsonb) to anon;

-- Owner read per assignment (dashboard trace view).
create or replace function public.mc_tool_calls_for_assignment(p_assignment uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', c.id, 'profile', c.profile, 'tool', c.tool, 'argsDigest', c.args_digest,
      'outcome', c.outcome, 'detail', c.detail, 'createdAt', c.created_at) order by c.created_at, c.id)
    from public.mc_tool_calls c
    where c.assignment_id = p_assignment and c.owner = auth.uid()
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.mc_tool_calls_for_assignment(uuid) from public, anon, service_role;
grant execute on function public.mc_tool_calls_for_assignment(uuid) to authenticated;

-- Worker read per assignment (scoped worker key, same pattern as the other mc_worker_* RPCs).
create or replace function public.mc_worker_tool_calls(p_key text, p_assignment uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', c.id, 'profile', c.profile, 'tool', c.tool, 'argsDigest', c.args_digest,
      'outcome', c.outcome, 'detail', c.detail, 'createdAt', c.created_at) order by c.created_at, c.id)
    from public.mc_tool_calls c
    where c.assignment_id = p_assignment and c.owner = v_owner
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.mc_worker_tool_calls(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_tool_calls(text, uuid) to anon;

-- The lease payload carries no mission or assignment id. Under the read_safe_write policy the
-- worker resolves them from its own attempt so the tool server can log against them.
create or replace function public.mc_worker_attempt_ids(p_key text, p_attempt uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_result jsonb;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;

  select pg_catalog.jsonb_build_object('missionId', a.mission_id, 'assignmentId', a.id) into v_result
  from public.mc_hermes_attempts t
  join public.mc_assignments a on a.id = t.assignment_id
  join public.mc_missions m on m.id = a.mission_id
  where t.id = p_attempt and m.owner = v_owner;

  return v_result;
end;
$function$;

revoke all on function public.mc_worker_attempt_ids(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_attempt_ids(text, uuid) to anon;
