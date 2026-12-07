-- Mission Control agent memory (Gap 7): durable client facts, decisions and preferences that agents
-- propose and the owner accepts, injected into later runs as operating context.
--
-- A draft may carry up to three memories. mc_worker_memories (a new worker RPC, called by the worker
-- after mc_worker_finish, so mc_worker_finish and its action and library paths stay untouched) stores
-- them as `proposed`, tied to the assignment and attempt. They become `active` only when the assignment
-- is accepted: by the owner, or by the existing automatic reviewer acceptance (accepted_by tells which).
-- An assignment that leaves `submitted` any other way (returned, blocked, retried), a mission that is
-- cancelled, and a newer attempt for the same assignment all archive the proposed memories.
--
-- Never writes: consult children, review runs, and route_plan/replan steps. Those are dropped and logged
-- as a `memories_dropped` event; nothing raises inside the worker path, as for consult actions.
--
-- Scope: engagement_id null means general (every mission of the owner). subject_kind/subject_id are
-- reserved for the Phase 7 person/agent scope (design spec 2026-12-07): they stay null today, the owner
-- RPCs never set them, and the context RPC returns only rows where subject_kind is null, so a later
-- person- or agent-scoped row cannot leak into engagement missions. No Phase 7 behavior is built here.
-- Write the file only; apply it after review, in timestamp order.

create table public.mc_memories (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  engagement_id uuid references public.engagements (id) on delete cascade,
  subject_kind text check (subject_kind is null or subject_kind in ('person', 'agent')),
  subject_id text check (subject_id is null or pg_catalog.char_length(subject_id) between 1 and 64),
  profile text not null check (pg_catalog.char_length(profile) between 1 and 64),
  kind text not null check (kind in ('fact', 'decision', 'preference')),
  content text not null check (pg_catalog.char_length(content) between 10 and 500),
  source_mission_id uuid references public.mc_missions (id) on delete set null,
  source_assignment_id uuid references public.mc_assignments (id) on delete set null,
  source_attempt_id uuid references public.mc_hermes_attempts (id) on delete set null,
  status text not null default 'proposed' check (status in ('proposed', 'active', 'archived')),
  accepted_by text check (accepted_by is null or accepted_by in ('owner', 'auto')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  archived_at timestamptz,
  check ((subject_kind is null) = (subject_id is null)),
  check (status <> 'proposed' or accepted_by is null),
  check (status <> 'active' or accepted_by is not null),
  check ((status = 'archived') = (archived_at is not null))
);

create index mc_memories_owner_scope_idx on public.mc_memories (owner, engagement_id, status, created_at desc);
create index mc_memories_assignment_idx on public.mc_memories (source_assignment_id) where status = 'proposed';
create index mc_memories_attempt_idx on public.mc_memories (source_attempt_id) where source_attempt_id is not null;

alter table public.mc_memories enable row level security;
revoke all on public.mc_memories from public, anon, authenticated;
grant select on public.mc_memories to authenticated;

-- Owner read only. Rows are written by the functions below and never edited directly.
create policy mc_memories_owner_read on public.mc_memories
  for select to authenticated using (owner = (select auth.uid()));

-- 1. Worker RPC: store the memories a submitted draft proposed. Refusals return {ok:false, reason}
--    (and log a memories_dropped event for the cases the owner should see) instead of raising.
--    Idempotent per attempt. Invalid items are skipped; more than three items drops the whole list.
create function public.mc_worker_memories(p_key text, p_attempt uuid, p_memories jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_mission public.mc_missions%rowtype;
  v_assignment public.mc_assignments%rowtype;
  v_attempt public.mc_hermes_attempts%rowtype;
  v_item jsonb;
  v_kind text;
  v_content text;
  v_stored integer := 0;
  v_reason text;
  v_status text;
  v_accepted_by text;
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  select m.* into v_mission
  from public.mc_missions m
  join public.mc_assignments a on a.mission_id = m.id
  join public.mc_hermes_attempts r on r.assignment_id = a.id
  where m.owner = v_owner and r.id = p_attempt for update of m;
  if not found then return pg_catalog.jsonb_build_object('ok', false, 'reason', 'attempt_not_found'); end if;

  select a.* into v_assignment from public.mc_assignments a
  join public.mc_hermes_attempts r on r.assignment_id = a.id where r.id = p_attempt for update of a;
  select * into v_attempt from public.mc_hermes_attempts where id = p_attempt for update;

  -- A repeated call for the same attempt returns what it already stored.
  if exists (select 1 from public.mc_memories where source_attempt_id = p_attempt) then
    return pg_catalog.jsonb_build_object('ok', true, 'stored',
      (select pg_catalog.count(*) from public.mc_memories where source_attempt_id = p_attempt));
  end if;

  v_reason := case
    when v_attempt.purpose <> 'assignment' then 'review_runs_cannot_write_memories'
    when v_assignment.step_key ~ '^consult_[0-9]+$'
      or exists (select 1 from public.mc_consults where child_assignment_id = v_assignment.id)
      then 'consults_cannot_write_memories'
    when v_assignment.step_key in ('route_plan', 'replan') then 'planning_steps_cannot_write_memories'
    when v_attempt.status <> 'submitted' or v_assignment.status not in ('submitted', 'accepted')
      or v_mission.lifecycle <> 'active' then 'attempt_not_current'
    when pg_catalog.jsonb_typeof(p_memories) is distinct from 'array'
      or pg_catalog.jsonb_array_length(p_memories) not between 1 and 3 then 'invalid_memory_list'
  end;

  if v_reason is not null then
    -- Only the rule violations are worth the owner's attention; a stale attempt is just ignored.
    if v_reason <> 'attempt_not_current' then
      insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
      values (v_mission.id, v_assignment.id, 'memories_dropped', 'control_plane',
        'Memories from this run were discarded: ' || replace(v_reason, '_', ' ') || '.');
    end if;
    return pg_catalog.jsonb_build_object('ok', false, 'reason', v_reason);
  end if;

  -- A newer attempt for the same assignment supersedes memories proposed by an earlier one.
  update public.mc_memories set status = 'archived', archived_at = pg_catalog.clock_timestamp()
  where source_assignment_id = v_assignment.id and status = 'proposed';

  -- The race where the reviewer accepted the step between finish and this call: store as active.
  v_status := case when v_assignment.status = 'accepted' then 'active' else 'proposed' end;
  v_accepted_by := case when v_status = 'active' then 'auto' end;

  for v_item in select value from pg_catalog.jsonb_array_elements(p_memories) loop
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object'
      or v_item - array['kind', 'content'] <> '{}'::jsonb
      or pg_catalog.jsonb_typeof(v_item -> 'kind') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_item -> 'content') is distinct from 'string' then
      continue;
    end if;
    v_kind := v_item ->> 'kind';
    v_content := pg_catalog.btrim(v_item ->> 'content');
    if v_kind not in ('fact', 'decision', 'preference')
      or pg_catalog.char_length(v_content) not between 10 and 500 or v_content ~ '[[:cntrl:]]' then
      continue;
    end if;
    -- The same sentence is never stored twice for one scope (proposed or active).
    if exists (
      select 1 from public.mc_memories
      where owner = v_owner and status in ('proposed', 'active') and subject_kind is null
        and engagement_id is not distinct from v_mission.engagement_id
        and pg_catalog.lower(content) = pg_catalog.lower(v_content)
    ) then
      continue;
    end if;
    insert into public.mc_memories(owner, engagement_id, profile, kind, content, source_mission_id,
      source_assignment_id, source_attempt_id, status, accepted_by)
    values (v_owner, v_mission.engagement_id, v_attempt.profile, v_kind, v_content, v_mission.id,
      v_assignment.id, p_attempt, v_status, v_accepted_by);
    v_stored := v_stored + 1;
  end loop;

  if v_stored > 0 then
    insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
    values (v_mission.id, v_assignment.id, case when v_status = 'active' then 'memory_accepted' else 'memory_proposed' end,
      v_attempt.profile,
      v_stored || case when v_stored = 1 then ' memory' else ' memories' end
        || case when v_status = 'active' then ' saved (step already accepted).' else ' proposed. They are kept only if the step is accepted.' end);
  end if;
  -- Nothing was stored but the call is valid (all invalid or duplicates): nothing to record.
  return pg_catalog.jsonb_build_object('ok', true, 'stored', v_stored);
end;
$fn$;
revoke all on function public.mc_worker_memories(text, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_memories(text, uuid, jsonb) to anon;

-- 2. Acceptance and archival follow the assignment. Owner accept (an authenticated session) is `owner`;
--    the reviewer profile's accept, which runs without a user session, is `auto`.
create function public.mc_memory_sync() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  v_count integer;
begin
  if new.status = 'accepted' then
    update public.mc_memories
    set status = 'active', accepted_by = case when auth.uid() is not null then 'owner' else 'auto' end
    where source_assignment_id = new.id and status = 'proposed';
    get diagnostics v_count = row_count;
    if v_count > 0 then
      insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
      values (new.mission_id, new.id, 'memory_accepted',
        case when auth.uid() is not null then 'owner' else 'control_plane' end,
        v_count || case when v_count = 1 then ' memory' else ' memories' end || ' kept with the accepted step.');
    end if;
  elsif old.status = 'submitted' then
    update public.mc_memories
    set status = 'archived', archived_at = pg_catalog.clock_timestamp()
    where source_assignment_id = new.id and status = 'proposed';
    get diagnostics v_count = row_count;
    if v_count > 0 then
      insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
      values (new.mission_id, new.id, 'memory_archived', 'control_plane',
        v_count || case when v_count = 1 then ' proposed memory' else ' proposed memories' end
          || ' discarded because the step was not accepted.');
    end if;
  end if;
  return new;
end $fn$;
revoke all on function public.mc_memory_sync() from public, anon, authenticated, service_role;
create trigger mc_memory_on_status after update of status on public.mc_assignments
for each row when (old.status is distinct from new.status)
execute function public.mc_memory_sync();

create function public.mc_memory_on_cancel() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  update public.mc_memories set status = 'archived', archived_at = pg_catalog.clock_timestamp()
  where source_mission_id = new.id and status = 'proposed';
  return new;
end $fn$;
revoke all on function public.mc_memory_on_cancel() from public, anon, authenticated, service_role;
create trigger mc_memory_on_mission_cancel after update of lifecycle on public.mc_missions
for each row when (old.lifecycle is distinct from new.lifecycle and new.lifecycle = 'canceled')
execute function public.mc_memory_on_cancel();

-- 3. Worker input: the latest active memories for the mission's engagement plus general ones, newest
--    first, at most 4,000 characters of memory text in total (an item that would overflow ends the
--    list; items are never cut). Returns null when there are none or for review runs. Data, not
--    instructions: the worker labels it as such.
create function public.mc_worker_memory_context(p_key text, p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $fn$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_engagement uuid;
  v_found boolean;
  v_row record;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Invalid worker credential'; end if;

  select true, m.engagement_id into v_found, v_engagement
  from public.mc_hermes_attempts t
  join public.mc_assignments a on a.id = t.assignment_id
  join public.mc_missions m on m.id = a.mission_id and m.owner = v_owner
  where t.id = p_attempt and t.purpose = 'assignment';
  if v_found is not true then return null; end if;

  for v_row in
    select kind, content, engagement_id from public.mc_memories
    where owner = v_owner and status = 'active' and subject_kind is null
      and (engagement_id is null or engagement_id = v_engagement)
    order by created_at desc, id desc limit 50
  loop
    exit when v_total + pg_catalog.char_length(v_row.content) > 4000;
    v_total := v_total + pg_catalog.char_length(v_row.content);
    v_items := v_items || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'kind', v_row.kind, 'content', v_row.content,
      'scope', case when v_row.engagement_id is null then 'general' else 'engagement' end));
  end loop;

  if pg_catalog.jsonb_array_length(v_items) = 0 then return null; end if;
  return pg_catalog.jsonb_build_object('memories', v_items);
end;
$fn$;
revoke all on function public.mc_worker_memory_context(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_memory_context(text, uuid) to anon;

-- 4. Owner RPCs. List is oldest-last (newest first), optionally for one engagement (plus general
--    memories) and/or one status. Add creates an active owner memory. Update edits the text of a
--    proposed or active memory. Archive retires a memory in any non-archived state.
create function public.mc_memories_list(p_engagement uuid default null, p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $fn$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if p_status is not null and p_status not in ('proposed', 'active', 'archived') then
    raise exception using errcode = '22023', message = 'Invalid memory status';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', x.id, 'engagementId', x.engagement_id, 'profile', x.profile, 'kind', x.kind,
      'content', x.content, 'status', x.status, 'acceptedBy', x.accepted_by,
      'missionId', x.source_mission_id, 'assignmentId', x.source_assignment_id,
      'createdAt', x.created_at, 'archivedAt', x.archived_at) order by x.created_at desc, x.id desc)
    from (
      select * from public.mc_memories m
      where m.owner = auth.uid() and m.subject_kind is null
        and (p_engagement is null or m.engagement_id = p_engagement or m.engagement_id is null)
        and (p_status is null or m.status = p_status)
      order by m.created_at desc, m.id desc limit 200
    ) x
  ), '[]'::jsonb);
end;
$fn$;
revoke all on function public.mc_memories_list(uuid, text) from public, anon, service_role;
grant execute on function public.mc_memories_list(uuid, text) to authenticated;

create function public.mc_memory_add(p_engagement uuid, p_kind text, p_content text) returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_owner uuid := auth.uid();
  v_content text := pg_catalog.btrim(p_content);
  v_id uuid;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if p_kind is null or p_kind not in ('fact', 'decision', 'preference') or v_content is null
    or pg_catalog.char_length(v_content) not between 10 and 500 or v_content ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Invalid memory';
  end if;
  if p_engagement is not null then
    perform 1 from public.engagements where id = p_engagement and owner = v_owner for key share;
    if not found then raise exception using errcode = 'P0002', message = 'Engagement not found'; end if;
  end if;
  if exists (
    select 1 from public.mc_memories
    where owner = v_owner and status in ('proposed', 'active') and subject_kind is null
      and engagement_id is not distinct from p_engagement and pg_catalog.lower(content) = pg_catalog.lower(v_content)
  ) then
    raise exception using errcode = 'MC409', message = 'That memory already exists';
  end if;
  insert into public.mc_memories(owner, engagement_id, profile, kind, content, status, accepted_by)
  values (v_owner, p_engagement, 'owner', p_kind, v_content, 'active', 'owner')
  returning id into v_id;
  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id);
end;
$fn$;
revoke all on function public.mc_memory_add(uuid, text, text) from public, anon, service_role;
grant execute on function public.mc_memory_add(uuid, text, text) to authenticated;

create function public.mc_memory_update(p_id uuid, p_content text) returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_owner uuid := auth.uid();
  v_content text := pg_catalog.btrim(p_content);
  m public.mc_memories%rowtype;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select * into m from public.mc_memories where id = p_id and owner = v_owner and subject_kind is null for update;
  if not found then raise exception using errcode = 'P0002', message = 'Memory not found'; end if;
  if m.status = 'archived' then raise exception using errcode = 'MC409', message = 'Memory is archived'; end if;
  if v_content is null or pg_catalog.char_length(v_content) not between 10 and 500 or v_content ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Invalid memory';
  end if;
  update public.mc_memories set content = v_content where id = m.id;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$fn$;
revoke all on function public.mc_memory_update(uuid, text) from public, anon, service_role;
grant execute on function public.mc_memory_update(uuid, text) to authenticated;

create function public.mc_memory_archive(p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_owner uuid := auth.uid();
  m public.mc_memories%rowtype;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select * into m from public.mc_memories where id = p_id and owner = v_owner and subject_kind is null for update;
  if not found then raise exception using errcode = 'P0002', message = 'Memory not found'; end if;
  if m.status = 'archived' then raise exception using errcode = 'MC409', message = 'Memory is already archived'; end if;
  update public.mc_memories set status = 'archived', archived_at = pg_catalog.clock_timestamp() where id = m.id;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$fn$;
revoke all on function public.mc_memory_archive(uuid) from public, anon, service_role;
grant execute on function public.mc_memory_archive(uuid) to authenticated;
