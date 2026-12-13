-- Mission Control always-on build, phase 2: dedup, batching and follow-up timers
-- (docs/mission-control/always-on.md).
--
-- Dedup and batching are a BEFORE INSERT trigger on mc_inbox, so every writer (intake, the hub,
-- Client Desk leads, timers, the outbox) gets the same rules without its own copy:
--   - not_before is received_at + hub_batch_seconds for hub rows, + email_batch_seconds for client
--     emails, and received_at for everything else; mc_worker_process_inbox already treats a group as
--     due when its oldest row is due and takes every pending row of the same session and kind.
--   - an n8n failure, lead or client email whose fingerprint matches a pending or done row from the
--     last dedup_hours is stored as skipped with duplicate_of. Hub rows are never deduplicated.
--
-- mc_timers holds follow-ups (always ticked) and schedules (ticked only when timers_enabled, and then
-- the old mc_schedules tick stops for that owner). A due timer writes one timer.fired inbox row whose
-- source_event_id is <timer id>:<fired_count> and moves on in the same transaction, so it fires once
-- even across a worker restart.
-- Write the file only; apply it after review, in timestamp order.

-- 1. Batching and dedup for every inbox insert.
create function public.mc_inbox_before_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v public.mc_always_on_settings;
  v_duplicate uuid;
begin
  v := public.mc_always_on_get(new.owner);
  if new.kind in ('hub.question', 'hub.task') then
    new.not_before := new.received_at + pg_catalog.make_interval(secs => v.hub_batch_seconds);
  elsif new.kind = 'client_email.received' then
    new.not_before := new.received_at + pg_catalog.make_interval(secs => v.email_batch_seconds);
  end if;

  if new.status = 'pending' and new.fingerprint is not null
    and new.kind in ('n8n.failed', 'lead.received', 'client_email.received') then
    select i.id into v_duplicate from public.mc_inbox i
    where i.owner = new.owner and i.fingerprint = new.fingerprint and i.status in ('pending', 'done')
      and i.received_at >= new.received_at - pg_catalog.make_interval(hours => v.dedup_hours)
    order by i.received_at, i.id
    limit 1;
    if v_duplicate is not null then
      new.status := 'skipped';
      new.duplicate_of := v_duplicate;
      new.done_at := pg_catalog.clock_timestamp();
      new.note := 'Already received in the last ' || v.dedup_hours || ' hours, so it was skipped.';
    end if;
  end if;
  return new;
end;
$function$;

revoke all on function public.mc_inbox_before_insert() from public, anon, authenticated, service_role;
create trigger mc_inbox_batch_dedup before insert on public.mc_inbox
for each row execute function public.mc_inbox_before_insert();

-- 2. Timers.
create table public.mc_timers (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('follow_up', 'schedule')),
  due_at timestamptz not null,
  recurrence text not null default 'none' check (recurrence in ('none', 'daily', 'weekly')),
  session_key text not null check (pg_catalog.char_length(session_key) between 3 and 240
    and session_key !~ '[[:cntrl:][:space:]]'),
  template text not null references public.mc_mission_templates (key),
  title text not null check (pg_catalog.char_length(title) between 1 and 200),
  note text check (note is null or pg_catalog.char_length(note) <= 500),
  payload jsonb not null default '{}'::jsonb
    check (pg_catalog.jsonb_typeof(payload) = 'object' and pg_catalog.octet_length(payload::text) <= 4096),
  status text not null default 'pending' check (status in ('pending', 'fired', 'canceled')),
  created_by text not null check (created_by in ('agent', 'owner', 'system')),
  -- Follow-up: the mission it checks back on. Schedule: the latest mission it started.
  mission_id uuid references public.mc_missions (id) on delete set null,
  -- The mc_schedules row a schedule timer was copied from, when timers were switched on.
  source_schedule_id uuid references public.mc_schedules (id) on delete set null,
  fired_count integer not null default 0 check (fired_count >= 0),
  last_fired_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  check ((kind = 'follow_up') = (recurrence = 'none'))
);

create index mc_timers_due_idx on public.mc_timers (owner, due_at) where status = 'pending';
create index mc_timers_mission_idx on public.mc_timers (mission_id) where mission_id is not null;
create unique index mc_timers_one_schedule on public.mc_timers (owner, template)
  where kind = 'schedule' and status = 'pending';

alter table public.mc_timers enable row level security;
revoke all on public.mc_timers from public, anon, authenticated;
grant select on public.mc_timers to authenticated;
create policy mc_timers_owner_read on public.mc_timers
  for select to authenticated using (owner = (select auth.uid()));

create function public.mc_timer_json(p_timer public.mc_timers)
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select pg_catalog.jsonb_build_object(
    'id', p_timer.id, 'kind', p_timer.kind, 'title', p_timer.title, 'note', p_timer.note, 'dueAt', p_timer.due_at,
    'recurrence', p_timer.recurrence, 'status', p_timer.status, 'createdBy', p_timer.created_by,
    'missionId', p_timer.mission_id,
    'missionTitle', (select m.title from public.mc_missions m where m.id = p_timer.mission_id and m.owner = p_timer.owner),
    'template', p_timer.template, 'firedCount', p_timer.fired_count, 'lastFiredAt', p_timer.last_fired_at
  )
$function$;

revoke all on function public.mc_timer_json(public.mc_timers) from public, anon, authenticated, service_role;

-- Next Sunday 09:00 in the owner's time zone, strictly in the future.
create function public.mc_timer_next_sunday(p_timezone text)
returns timestamptz
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_local timestamp := pg_catalog.now() at time zone p_timezone;
  v_day date := v_local::date;
  v_at timestamp;
begin
  v_at := (v_day + ((7 - extract(dow from v_day)::integer) % 7)) + time '09:00';
  if v_at <= v_local then v_at := v_at + interval '7 days'; end if;
  return v_at at time zone p_timezone;
end;
$function$;

revoke all on function public.mc_timer_next_sunday(text) from public, anon, authenticated, service_role;

-- 3. Turning timers on: copy the owner's enabled schedules once and add the weekly memory clean-up.
-- Called by mc_always_on_settings_save under the settings row lock.
create function public.mc_timers_adopt(p_owner uuid)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v public.mc_always_on_settings;
  v_count integer;
begin
  select * into v from public.mc_always_on_settings where owner = p_owner for update;
  if not found or v.timers_adopted_at is not null then return 0; end if;

  insert into public.mc_timers (id, owner, kind, due_at, recurrence, session_key, template, title, payload,
    created_by, source_schedule_id)
  select x.id, p_owner, 'schedule', x.next_at, case when x.cadence_days = 1 then 'daily' else 'weekly' end,
    'timer:' || x.id::text, x.template, t.title,
    case when x.target_agent_id is null then '{}'::jsonb
      else pg_catalog.jsonb_build_object('targetAgentId', x.target_agent_id) end,
    'owner', x.schedule_id
  from (
    select pg_catalog.gen_random_uuid() as id, s.id as schedule_id, s.next_at, s.cadence_days, s.template, s.target_agent_id
    from public.mc_schedules s where s.owner = p_owner and s.enabled
  ) x
  join public.mc_mission_templates t on t.key = x.template
  on conflict (owner, template) where kind = 'schedule' and status = 'pending' do nothing;
  get diagnostics v_count = row_count;

  insert into public.mc_timers (id, owner, kind, due_at, recurrence, session_key, template, title, created_by)
  select g.id, p_owner, 'schedule', public.mc_timer_next_sunday(v.timezone), 'weekly', 'timer:' || g.id::text,
    'memory_cleanup', 'Weekly memory clean-up', 'system'
  from (select pg_catalog.gen_random_uuid() as id) g
  on conflict (owner, template) where kind = 'schedule' and status = 'pending' do nothing;

  update public.mc_always_on_settings set timers_adopted_at = pg_catalog.now() where owner = p_owner;
  return v_count;
end;
$function$;

revoke all on function public.mc_timers_adopt(uuid) from public, anon, authenticated, service_role;

-- 4. Worker: fire due timers into the inbox.
create function public.mc_worker_tick_timers(p_key text)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v public.mc_always_on_settings;
  v_now timestamptz := pg_catalog.clock_timestamp();
  t public.mc_timers;
  v_period interval;
  v_count integer := 0;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;
  v := public.mc_always_on_get(v_owner);

  for t in
    select * from public.mc_timers
    where owner = v_owner and status = 'pending' and due_at <= v_now and (kind = 'follow_up' or v.timers_enabled)
    order by due_at, id
    limit 20
    for update skip locked
  loop
    insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload)
    values (v_owner, case t.kind when 'schedule' then 'schedule' else 'timer' end, t.id::text || ':' || t.fired_count,
      'timer.fired', t.session_key,
      pg_catalog.left(case t.kind when 'follow_up' then 'Follow-up due: ' || coalesce(t.note, t.title)
        else 'Scheduled: ' || t.title end, 1200),
      pg_catalog.jsonb_build_object('timerId', t.id, 'timerKind', t.kind, 'template', t.template,
        'occurrence', t.due_at))
    on conflict (owner, source, source_event_id) do nothing;

    v_period := case t.recurrence when 'daily' then interval '1 day' when 'weekly' then interval '7 days' end;
    update public.mc_timers
    set fired_count = fired_count + 1, last_fired_at = v_now, updated_at = v_now,
      status = case when t.recurrence = 'none' then 'fired' else 'pending' end,
      due_at = case when t.recurrence = 'none' then due_at
        else t.due_at + (pg_catalog.floor(extract(epoch from (v_now - t.due_at)) / extract(epoch from v_period))::integer + 1) * v_period
      end
    where id = t.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

revoke all on function public.mc_worker_tick_timers(text) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_tick_timers(text) to anon;

-- 5. Routing a timer.fired row (called by mc_inbox_route). Follow-ups start a follow_up mission on
-- the mission they check back on; schedules start a mission from the timer's template.
create function public.mc_inbox_route_timer(p_owner uuid, p_inbox uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_row public.mc_inbox%rowtype;
  t public.mc_timers%rowtype;
  v_source public.mc_missions%rowtype;
  v_template public.mc_mission_templates%rowtype;
  v_mission uuid;
  v_context text;
begin
  select * into strict v_row from public.mc_inbox where id = p_inbox and owner = p_owner;
  select * into t from public.mc_timers
  where owner = p_owner and id = (v_row.payload ->> 'timerId')::uuid for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'skipped', 'note', 'The timer no longer exists.');
  end if;
  if t.status = 'canceled' then
    return pg_catalog.jsonb_build_object('status', 'skipped', 'note', 'The timer was canceled.');
  end if;
  select * into strict v_template from public.mc_mission_templates where key = t.template;

  if t.kind = 'follow_up' then
    select * into v_source from public.mc_missions where id = t.mission_id and owner = p_owner;
    if not found or v_source.lifecycle = 'canceled' then
      return pg_catalog.jsonb_build_object('status', 'skipped', 'note', 'The mission it followed up on was canceled.');
    end if;
    v_context := pg_catalog.left(pg_catalog.format(E'Follow-up note: %s\nEarlier mission: %s (%s)\nLatest work: %s',
      coalesce(t.note, t.title), v_source.title, v_source.id,
      coalesce((select pg_catalog.left(a.artifact ->> 'summary', 1500) from public.mc_assignments a
        where a.mission_id = v_source.id and a.artifact is not null order by a.updated_at desc, a.position desc limit 1),
        'No saved work yet.')), 3000);

    insert into public.mc_missions (owner, engagement_id, request_id, template, title, objective, definition_of_done,
      source_context, priority)
    values (p_owner, v_source.engagement_id, v_row.id, v_template.key,
      pg_catalog.left('Follow-up · ' || v_source.title, 200), v_template.objective, v_template.definition_of_done,
      v_context, 'normal')
    returning id into v_mission;
    perform public.mc_seed_assignments(v_mission, v_template.steps);
    insert into public.mc_mission_events (mission_id, action, actor, note)
    values (v_mission, 'created', 'timer', 'Follow-up on "' || pg_catalog.left(v_source.title, 120) || '" came due.');
    insert into public.mc_mission_events (mission_id, action, actor, note)
    values (v_source.id, 'follow_up_started', 'timer', 'The follow-up came due and started its own run.');
    return pg_catalog.jsonb_build_object('status', 'done', 'missionId', v_mission, 'created', true, 'joined', false,
      'note', 'Started the follow-up.');
  end if;

  -- Schedule: memory clean-up reviews the owner's active memories; other templates get the current
  -- work, as the old schedule tick did.
  if t.template = 'memory_cleanup' then
    select pg_catalog.left(coalesce(pg_catalog.string_agg(pg_catalog.format('[%s · %s] %s', x.kind,
      case when x.engagement_id is null then 'general' else 'engagement' end, x.content), E'\n'),
      'No active memories.'), 2900)
    into v_context
    from (select kind, engagement_id, content from public.mc_memories
      where owner = p_owner and status = 'active' order by created_at desc limit 60) x;
    v_context := 'Active memories to review:' || E'\n' || v_context;
  else
    select pg_catalog.left(pg_catalog.string_agg(pg_catalog.format('%s [%s] %s · %s%s', x.title, x.step_key, x.status,
      x.assignee, case when x.due_at is not null then ' · due ' || x.due_at::text else '' end), E'\n'), 3000)
    into v_context
    from (select m.title, a.step_key, a.status, a.assignee, a.due_at from public.mc_assignments a
      join public.mc_missions m on m.id = a.mission_id
      where m.owner = p_owner and m.lifecycle = 'active' and a.status <> 'waiting'
      order by case a.status when 'blocked' then 0 when 'returned' then 1 when 'submitted' then 2 else 3 end,
        a.updated_at desc limit 25) x;
  end if;

  insert into public.mc_missions (owner, request_id, template, title, objective, definition_of_done, source_context,
    due_at, routed_agent_id)
  values (p_owner, v_row.id, v_template.key, v_template.title, v_template.objective, v_template.definition_of_done,
    coalesce(v_context, 'No current assignment evidence available. Check for missing business records.'),
    pg_catalog.clock_timestamp() + interval '1 day',
    (select g.id from public.mc_agents g where g.owner = p_owner and g.id::text = t.payload ->> 'targetAgentId'
      and g.kind = 'worker' and g.status <> 'retired'))
  returning id into v_mission;
  perform public.mc_seed_assignments(v_mission, v_template.steps);
  insert into public.mc_mission_events (mission_id, action, actor, note)
  values (v_mission, 'scheduled', 'timer', 'Scheduled occurrence ' || coalesce(v_row.payload ->> 'occurrence', '')
    || '. Missed intervals are coalesced into one current review.');
  update public.mc_timers set mission_id = v_mission, updated_at = pg_catalog.clock_timestamp() where id = t.id;
  return pg_catalog.jsonb_build_object('status', 'done', 'missionId', v_mission, 'created', true, 'joined', false,
    'note', 'Started the scheduled run.');
end;
$function$;

revoke all on function public.mc_inbox_route_timer(uuid, uuid) from public, anon, authenticated, service_role;

-- 6. The attempt a worker call may act on. Strict: the live attempt exactly as mc_worker_finish
-- checks it. With p_after_finish, also the attempt that just finished (submitted or blocked) in the
-- last 15 minutes, for the best-effort calls the worker makes after finishing. Never another owner's.
create function public.mc_worker_attempt_scope(p_owner uuid, p_attempt uuid, p_after_finish boolean)
returns public.mc_hermes_attempts
language sql stable security definer set search_path = ''
as $function$
  select r.* from public.mc_hermes_attempts r
  join public.mc_assignments a on a.id = r.assignment_id
  join public.mc_missions m on m.id = a.mission_id
  where r.id = p_attempt and m.owner = p_owner and r.purpose = 'assignment' and m.lifecycle = 'active'
    and (
      (r.status in ('leased', 'running') and r.lease_until > pg_catalog.clock_timestamp()
        and r.assignment_version = a.version and a.status = 'in_progress')
      or (p_after_finish and r.status in ('submitted', 'blocked')
        and r.finished_at >= pg_catalog.clock_timestamp() - interval '15 minutes')
    )
$function$;

revoke all on function public.mc_worker_attempt_scope(uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- 7. Worker: a submitted draft may ask to check back in 1 to 14 days (at most 3 pending per mission).
create function public.mc_worker_follow_up(p_key text, p_attempt uuid, p_follow_up jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_attempt public.mc_hermes_attempts;
  v_assignment public.mc_assignments%rowtype;
  v_mission public.mc_missions%rowtype;
  v_days numeric;
  v_note text := pg_catalog.btrim(p_follow_up ->> 'note');
  v_timer public.mc_timers%rowtype;
  v_id uuid := pg_catalog.gen_random_uuid();
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;
  if pg_catalog.jsonb_typeof(p_follow_up) is distinct from 'object'
    or p_follow_up - array['inDays', 'note'] <> '{}'::jsonb
    or pg_catalog.jsonb_typeof(p_follow_up -> 'inDays') is distinct from 'number'
    or pg_catalog.jsonb_typeof(p_follow_up -> 'note') is distinct from 'string'
    or pg_catalog.char_length(v_note) not between 10 and 500
    or pg_catalog.translate(v_note, E'\n', '') ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Invalid follow-up';
  end if;
  v_days := (p_follow_up ->> 'inDays')::numeric;
  if v_days <> pg_catalog.trunc(v_days) or v_days not between 1 and 14 then
    raise exception using errcode = '22023', message = 'Invalid follow-up';
  end if;

  v_attempt := public.mc_worker_attempt_scope(v_owner, p_attempt, true);
  if v_attempt.id is null or v_attempt.status = 'blocked' then
    raise exception using errcode = 'P0002', message = 'Attempt not found or no longer active';
  end if;
  select a.* into strict v_assignment from public.mc_assignments a where a.id = v_attempt.assignment_id;
  select m.* into strict v_mission from public.mc_missions m where m.id = v_assignment.mission_id for update;
  if v_assignment.step_key in ('answer', 'prompt_review', 'route_plan', 'replan') or v_assignment.step_key ~ '^consult_[0-9]+$' then
    raise exception using errcode = '42501', message = 'This step cannot set a follow-up';
  end if;

  select * into v_timer from public.mc_timers
  where owner = v_owner and kind = 'follow_up' and payload ->> 'attemptId' = p_attempt::text;
  if found then
    return pg_catalog.jsonb_build_object('timerId', v_timer.id, 'dueAt', v_timer.due_at);
  end if;
  if (select pg_catalog.count(*) from public.mc_timers
      where mission_id = v_mission.id and kind = 'follow_up' and status = 'pending') >= 3 then
    raise exception using errcode = 'MC409', message = 'This mission already has 3 follow-ups waiting';
  end if;

  insert into public.mc_timers (id, owner, kind, due_at, recurrence, session_key, template, title, note, payload,
    created_by, mission_id)
  values (v_id, v_owner, 'follow_up', pg_catalog.clock_timestamp() + pg_catalog.make_interval(days => v_days::integer),
    'none', 'mission:' || v_mission.id::text, 'follow_up', pg_catalog.left('Follow up: ' || v_mission.title, 200), v_note,
    pg_catalog.jsonb_build_object('attemptId', p_attempt, 'assignmentId', v_assignment.id), 'agent', v_mission.id)
  returning * into v_timer;

  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_assignment.id, 'follow_up_set', v_attempt.profile,
    'Follow-up in ' || v_days::integer || case when v_days = 1 then ' day: ' else ' days: ' end || v_note);
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp() where id = v_mission.id;

  return pg_catalog.jsonb_build_object('timerId', v_timer.id, 'dueAt', v_timer.due_at);
end;
$function$;

revoke all on function public.mc_worker_follow_up(text, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_follow_up(text, uuid, jsonb) to anon;

-- 8. Owner views.
create function public.mc_timers_snapshot()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  return pg_catalog.jsonb_build_object('timers', coalesce((
    select pg_catalog.jsonb_agg(public.mc_timer_json(x) order by x.status <> 'pending', x.due_at, x.id)
    from (select t.* from public.mc_timers t where t.owner = v_owner
      order by t.status <> 'pending', case when t.status = 'pending' then t.due_at end, t.updated_at desc limit 200) x
  ), '[]'::jsonb));
end;
$function$;

revoke all on function public.mc_timers_snapshot() from public, anon, authenticated, service_role;
grant execute on function public.mc_timers_snapshot() to authenticated;

create function public.mc_timer_cancel(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_timer public.mc_timers%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  select * into v_timer from public.mc_timers where id = p_id and owner = v_owner for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Timer not found';
  end if;
  if v_timer.status = 'canceled' then return public.mc_timer_json(v_timer); end if;
  if v_timer.status <> 'pending' then
    raise exception using errcode = 'MC409', message = 'Only a waiting timer can be canceled';
  end if;
  update public.mc_timers set status = 'canceled', updated_at = pg_catalog.clock_timestamp()
  where id = v_timer.id returning * into v_timer;
  if v_timer.mission_id is not null and v_timer.kind = 'follow_up' then
    insert into public.mc_mission_events (mission_id, action, actor, note)
    values (v_timer.mission_id, 'follow_up_canceled', 'owner', 'Follow-up canceled: ' || coalesce(v_timer.note, v_timer.title));
  end if;
  return public.mc_timer_json(v_timer);
end;
$function$;

revoke all on function public.mc_timer_cancel(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_timer_cancel(uuid) to authenticated;

-- 9. The old schedule tick stops for owners whose schedules now run from mc_timers.
-- Same function as 20261209000300 plus the early return.
create or replace function public.mc_worker_tick_schedules(p_key text)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare o uuid:=public.mc_worker_owner(p_key); s public.mc_schedules; t public.mc_mission_templates;
  disp timestamptz := clock_timestamp(); mid uuid; count_created integer:=0; context_text text;
begin
  if o is null then raise insufficient_privilege; end if;
  if exists (select 1 from public.mc_always_on_settings x where x.owner = o and x.timers_enabled) then return 0; end if;
  for s in select * from public.mc_schedules where owner=o and enabled and next_at<=disp order by next_at limit 10 for update skip locked loop
    select * into strict t from public.mc_mission_templates where key=s.template;
    select left(string_agg(format('%s [%s] %s · %s%s',x.title,x.step_key,x.status,x.assignee,
      case when x.due_at is not null then ' · due '||x.due_at::text else '' end), E'\n'),3000)
    into context_text from (select m.title,a.step_key,a.status,a.assignee,a.due_at from public.mc_assignments a
      join public.mc_missions m on m.id=a.mission_id where m.owner=o and m.lifecycle='active' and a.status<>'waiting'
      order by case a.status when 'blocked' then 0 when 'returned' then 1 when 'submitted' then 2 else 3 end,a.updated_at desc limit 25) x;
    insert into public.mc_missions(owner,request_id,template,title,objective,definition_of_done,source_context,due_at,routed_agent_id)
      values(o,gen_random_uuid(),t.key,t.title,t.objective,t.definition_of_done,
        coalesce(context_text,'No current assignment evidence available. Check for missing business records.'),disp+interval '1 day',
        (select g.id from public.mc_agents g where g.id=s.target_agent_id and g.kind='worker' and g.status<>'retired'))
      returning id into mid;
    perform public.mc_seed_assignments(mid,t.steps);
    insert into public.mc_mission_events(mission_id,action,actor,note) values(mid,'scheduled','scheduler',
      'Scheduled occurrence '||s.next_at::text||'. Missed intervals are coalesced into one current review.');
    update public.mc_schedules set last_mission=mid,last_at=disp,
      next_at=s.next_at+((floor(extract(epoch from (disp-s.next_at))/(86400*s.cadence_days))::int+1)*s.cadence_days)*interval '24 hours'
      where id=s.id;
    count_created:=count_created+1;
  end loop;
  return count_created;
end;
$function$;

revoke all on function public.mc_worker_tick_schedules(text) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_tick_schedules(text) to anon;

-- 10. Lead states now report the next waiting follow-up.
create or replace function public.mc_lead_states()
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
      'leadId', x.lead_id, 'state', x.state, 'missionId', x.mission_id,
      'followUpDue', (select pg_catalog.min(t.due_at) from public.mc_timers t
        where t.owner = v_owner and t.mission_id = x.mission_id and t.kind = 'follow_up' and t.status = 'pending')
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
