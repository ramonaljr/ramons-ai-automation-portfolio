-- Mission Control always-on build, phase 4: memory in layers (docs/mission-control/always-on.md).
--
-- The worker's context now comes in layers, each with its own character budget:
--   rules (2,000)     Ramon's standing rules, edited only by him (mc_owner_rules)
--   index (800)       the client and project list
--   reported (1,500)  what was already reported to him in the last 14 days (mc_reported, written by
--                     the phase 5 outbox), so agents do not repeat themselves
--   memories (4,000)  active memories, scoped exactly as mc_worker_memory_context does
--   progress (1,500)  the mission's saved progress note (mc_mission_progress)
-- Rules, index and reported do not depend on the step, so the prompt prefix stays the same between
-- runs. The worker falls back to mc_worker_memory_context when this function is missing.
-- Write the file only; apply it after review, in timestamp order.

-- 1. Tables.
create table public.mc_owner_rules (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  content text not null check (pg_catalog.char_length(content) between 1 and 500),
  position integer not null check (position between 1 and 1000),
  enabled boolean not null default true,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index mc_owner_rules_owner_idx on public.mc_owner_rules (owner, position);

alter table public.mc_owner_rules enable row level security;
revoke all on public.mc_owner_rules from public, anon, authenticated;
grant select on public.mc_owner_rules to authenticated;
create policy mc_owner_rules_owner_read on public.mc_owner_rules
  for select to authenticated using (owner = (select auth.uid()));

create table public.mc_reported (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  session_key text check (session_key is null or pg_catalog.char_length(session_key) between 1 and 240),
  fingerprint text check (fingerprint is null or pg_catalog.char_length(fingerprint) between 1 and 300),
  summary text not null check (pg_catalog.char_length(summary) between 1 and 200),
  channel text not null check (channel in ('slack', 'dashboard', 'email_draft')),
  mission_id uuid references public.mc_missions (id) on delete set null,
  reported_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index mc_reported_owner_idx on public.mc_reported (owner, reported_at desc);

alter table public.mc_reported enable row level security;
revoke all on public.mc_reported from public, anon, authenticated;
grant select on public.mc_reported to authenticated;
create policy mc_reported_owner_read on public.mc_reported
  for select to authenticated using (owner = (select auth.uid()));

create table public.mc_mission_progress (
  mission_id uuid primary key references public.mc_missions (id) on delete cascade,
  owner uuid not null references auth.users (id) on delete cascade,
  done text check (done is null or pg_catalog.char_length(done) <= 600),
  remaining text check (remaining is null or pg_catalog.char_length(remaining) <= 600),
  next_step text check (next_step is null or pg_catalog.char_length(next_step) <= 300),
  assignment_id uuid references public.mc_assignments (id) on delete set null,
  attempt_id uuid references public.mc_hermes_attempts (id) on delete set null,
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index mc_mission_progress_owner_idx on public.mc_mission_progress (owner, updated_at desc);

alter table public.mc_mission_progress enable row level security;
revoke all on public.mc_mission_progress from public, anon, authenticated;
grant select on public.mc_mission_progress to authenticated;
create policy mc_mission_progress_owner_read on public.mc_mission_progress
  for select to authenticated using (owner = (select auth.uid()));

-- 2. Records one reported item and drops this owner's items older than 14 days (phase 5 calls it).
create function public.mc_reported_record(p_owner uuid, p_session text, p_fingerprint text, p_summary text,
  p_channel text, p_mission uuid)
returns void
language plpgsql security definer set search_path = ''
as $function$
begin
  delete from public.mc_reported where owner = p_owner and reported_at < pg_catalog.clock_timestamp() - interval '14 days';
  insert into public.mc_reported (owner, session_key, fingerprint, summary, channel, mission_id)
  values (p_owner, pg_catalog.left(p_session, 240), pg_catalog.left(p_fingerprint, 300),
    pg_catalog.left(coalesce(nullif(pg_catalog.btrim(p_summary), ''), 'Update'), 200), p_channel,
    (select m.id from public.mc_missions m where m.id = p_mission and m.owner = p_owner));
end;
$function$;

revoke all on function public.mc_reported_record(uuid, text, text, text, text, uuid) from public, anon, authenticated, service_role;

-- 3. The client and project list, within a character budget (null budget: no limit, 50 rows).
create function public.mc_memory_index(p_owner uuid, p_budget integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_row record;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_size integer;
begin
  for v_row in
    select e.id, e.client, e.project,
      (select pg_catalog.count(*) from public.mc_missions m where m.engagement_id = e.id and m.owner = p_owner
        and m.lifecycle = 'active'
        and exists (select 1 from public.mc_assignments a where a.mission_id = m.id and a.status <> 'accepted')) as open_missions
    from public.engagements e
    where e.owner = p_owner
    order by e.client, e.created_at, e.id
    limit 50
  loop
    v_size := pg_catalog.char_length(v_row.client) + pg_catalog.char_length(v_row.project) + 20;
    exit when p_budget is not null and v_total + v_size > p_budget;
    v_total := v_total + v_size;
    v_items := v_items || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'client', v_row.client, 'project', v_row.project, 'engagementId', v_row.id,
      'notes', case v_row.open_missions when 0 then 'No open missions'
        when 1 then '1 open mission' else v_row.open_missions || ' open missions' end));
  end loop;
  return v_items;
end;
$function$;

revoke all on function public.mc_memory_index(uuid, integer) from public, anon, authenticated, service_role;

-- 4. Owner snapshot of the layers.
create function public.mc_memory_layers()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  return pg_catalog.jsonb_build_object(
    'rules', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', r.id, 'content', r.content, 'position', r.position,
        'enabled', r.enabled, 'updatedAt', r.updated_at) order by r.position, r.created_at)
      from public.mc_owner_rules r where r.owner = v_owner
    ), '[]'::jsonb),
    'index', public.mc_memory_index(v_owner, null),
    'reported', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('summary', x.summary, 'channel', x.channel,
        'sessionKey', x.session_key, 'missionId', x.mission_id, 'at', x.reported_at) order by x.reported_at desc)
      from (select * from public.mc_reported where owner = v_owner
        and reported_at >= pg_catalog.clock_timestamp() - interval '14 days' order by reported_at desc limit 50) x
    ), '[]'::jsonb),
    'progress', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('missionId', x.mission_id, 'missionTitle', x.title,
        'done', x.done, 'remaining', x.remaining, 'nextStep', x.next_step, 'updatedAt', x.updated_at)
        order by x.updated_at desc)
      from (select p.*, m.title from public.mc_mission_progress p
        join public.mc_missions m on m.id = p.mission_id
        where p.owner = v_owner and m.lifecycle <> 'canceled'
        order by p.updated_at desc limit 50) x
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.mc_memory_layers() from public, anon, authenticated, service_role;
grant execute on function public.mc_memory_layers() to authenticated;

-- 5. Owner: edit rules. {action: add|update|delete|move}; returns the layers snapshot.
create function public.mc_owner_rule_apply(p_command jsonb)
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
      or pg_catalog.char_length(v_content) not between 1 and 500 or pg_catalog.translate(v_content, E'\n', '') ~ '[[:cntrl:]]'))
    or (p_command ? 'enabled' and pg_catalog.jsonb_typeof(p_command -> 'enabled') <> 'boolean')
    or (v_action <> 'add' and (pg_catalog.jsonb_typeof(p_command -> 'id') is distinct from 'string'
      or p_command ->> 'id' !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'))
    or (v_action = 'add' and not p_command ? 'content')
    or (v_action = 'update' and not (p_command ? 'content' or p_command ? 'enabled'))
    or (v_action = 'move' and pg_catalog.jsonb_typeof(p_command -> 'position') is distinct from 'number') then
    raise exception using errcode = '22023', message = 'Invalid rule command';
  end if;

  -- One writer at a time per owner keeps positions contiguous.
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

-- 6. Worker: the layered context for the live attempt, or null.
create function public.mc_worker_layered_context(p_key text, p_attempt uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_attempt public.mc_hermes_attempts;
  v_mission public.mc_missions%rowtype;
  v_worker boolean;
  v_row record;
  v_total integer;
  v_rules jsonb := '[]'::jsonb;
  v_reported jsonb := '[]'::jsonb;
  v_memories jsonb := '[]'::jsonb;
  v_progress jsonb;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;
  v_attempt := public.mc_worker_attempt_scope(v_owner, p_attempt, false);
  if v_attempt.id is null then return null; end if;
  select m.* into strict v_mission from public.mc_missions m
  join public.mc_assignments a on a.mission_id = m.id where a.id = v_attempt.assignment_id;
  select exists (select 1 from public.mc_agents g where g.id = v_attempt.agent_id and g.owner = v_owner and g.kind = 'worker')
  into v_worker;

  -- Rules: enabled, in Ramon's order, whole rules only.
  v_total := 0;
  for v_row in select content from public.mc_owner_rules where owner = v_owner and enabled order by position, created_at loop
    exit when v_total + pg_catalog.char_length(v_row.content) > 2000;
    v_total := v_total + pg_catalog.char_length(v_row.content);
    v_rules := v_rules || pg_catalog.to_jsonb(v_row.content);
  end loop;

  -- Already reported in the last 14 days, newest first.
  v_total := 0;
  for v_row in
    select summary, channel, reported_at from public.mc_reported
    where owner = v_owner and reported_at >= pg_catalog.clock_timestamp() - interval '14 days'
    order by reported_at desc, id limit 60
  loop
    exit when v_total + pg_catalog.char_length(v_row.summary) > 1500;
    v_total := v_total + pg_catalog.char_length(v_row.summary);
    v_reported := v_reported || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'summary', v_row.summary, 'channel', v_row.channel, 'at', v_row.reported_at));
  end loop;

  -- Memories: the same scope rules as mc_worker_memory_context.
  v_total := 0;
  for v_row in
    select kind, content, engagement_id, subject_kind from public.mc_memories
    where owner = v_owner and status = 'active'
      and ((subject_kind is null and (engagement_id is null or engagement_id = v_mission.engagement_id))
        or (v_worker and subject_kind = 'owner'))
    order by created_at desc, id desc limit 50
  loop
    exit when v_total + pg_catalog.char_length(v_row.content) > 4000;
    v_total := v_total + pg_catalog.char_length(v_row.content);
    v_memories := v_memories || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'kind', v_row.kind, 'content', v_row.content,
      'scope', case when v_row.subject_kind = 'owner' then 'owner'
        when v_row.engagement_id is null then 'general' else 'engagement' end));
  end loop;

  select pg_catalog.jsonb_build_object('done', p.done, 'remaining', p.remaining, 'nextStep', p.next_step,
    'updatedAt', p.updated_at)
  into v_progress
  from public.mc_mission_progress p where p.mission_id = v_mission.id and p.owner = v_owner;

  return pg_catalog.jsonb_build_object('rules', v_rules, 'index', public.mc_memory_index(v_owner, 800),
    'reported', v_reported, 'memories', v_memories, 'progress', v_progress);
end;
$function$;

revoke all on function public.mc_worker_layered_context(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_layered_context(text, uuid) to anon;

-- 7. Worker: save the mission's progress note from a submitted or blocked draft (best effort).
create function public.mc_worker_progress(p_key text, p_attempt uuid, p_progress jsonb)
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
        or pg_catalog.translate(e.value #>> '{}', E'\n', '') ~ '[[:cntrl:]]'))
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
