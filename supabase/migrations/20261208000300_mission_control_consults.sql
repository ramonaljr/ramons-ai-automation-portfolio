-- Mission Control agent-to-agent consults (Gap 3), logged in Supabase and visible on the dashboard.
--
-- A specialist that needs another specialist's expertise ends its run with a `consult` draft instead
-- of a result. mc_worker_consult (a new worker RPC, so mc_worker_finish and its typed-action and
-- library paths stay untouched) turns that into a child assignment for the target profile and keeps
-- the asking step `in_progress` until the consult resolves. The child is an ordinary lease: dispatch
-- pause, concurrency and budgets apply. When the child submits, the answer is recorded automatically
-- without owner review (consults are internal, bounded and carry no actions) and the parent goes back
-- to `ready`. When the child blocks, expires or the owner cancels, the parent goes back to `ready`
-- with the reason. The parent stays `in_progress` while waiting so a replan, which only removes
-- `waiting` and `ready` steps, can never delete it.
--
-- Limits: one open consult per assignment, three per mission, depth one (a consult cannot consult),
-- never from review runs, never from route_plan or replan (plan materialization requires that the
-- plan is the only assignment before it), never to itself, only to the eight specialist profiles.
-- Write the file only; apply it after review, in timestamp order.

create table public.mc_consults (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  mission_id uuid not null references public.mc_missions (id) on delete cascade,
  parent_assignment_id uuid not null,
  child_assignment_id uuid not null,
  parent_attempt_id uuid not null unique references public.mc_hermes_attempts (id) on delete cascade,
  asking_profile text not null check (pg_catalog.char_length(asking_profile) between 1 and 64),
  target_profile text not null check (pg_catalog.char_length(target_profile) between 1 and 64),
  question text not null check (pg_catalog.char_length(question) between 10 and 1500),
  answer text check (answer is null or pg_catalog.char_length(answer) between 1 and 16000),
  decline_reason text check (decline_reason is null or pg_catalog.char_length(decline_reason) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'answered', 'declined')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  resolved_at timestamptz,
  foreign key (mission_id, parent_assignment_id) references public.mc_assignments (mission_id, id) on delete cascade,
  foreign key (mission_id, child_assignment_id) references public.mc_assignments (mission_id, id) on delete cascade,
  unique (child_assignment_id),
  check (asking_profile <> target_profile),
  check (parent_assignment_id <> child_assignment_id),
  check ((status = 'answered') = (answer is not null)),
  check ((status = 'declined') = (decline_reason is not null)),
  check ((status = 'open') = (resolved_at is null))
);

create unique index mc_consults_one_open_per_assignment on public.mc_consults (parent_assignment_id)
  where status = 'open';
create index mc_consults_mission_idx on public.mc_consults (mission_id, created_at);
create index mc_consults_owner_idx on public.mc_consults (owner, created_at desc);

alter table public.mc_consults enable row level security;
revoke all on public.mc_consults from public, anon, authenticated;
grant select on public.mc_consults to authenticated;

-- Owner read only. Rows are written by the functions below and never edited directly.
create policy mc_consults_owner_read on public.mc_consults
  for select to authenticated using (owner = (select auth.uid()));

-- 1. Worker RPC: open a consult for the attempt's assignment. Refusals return {ok:false, reason}
--    instead of raising, so the worker can finish the asking step cleanly. Idempotent per attempt.
create function public.mc_worker_consult(p_key text, p_attempt uuid, p_profile text, p_question text)
returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_mission public.mc_missions%rowtype;
  v_assignment public.mc_assignments%rowtype;
  v_attempt public.mc_hermes_attempts%rowtype;
  v_question text;
  v_count integer;
  v_child uuid;
  v_consult uuid;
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

  -- A repeated call for the same attempt returns the consult it already opened.
  select id into v_consult from public.mc_consults where parent_attempt_id = p_attempt;
  if found then return pg_catalog.jsonb_build_object('ok', true, 'consultId', v_consult); end if;

  if v_attempt.purpose <> 'assignment' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'review_runs_cannot_consult');
  end if;
  if v_attempt.status not in ('leased', 'running') or v_attempt.run_id is null
    or v_attempt.lease_until <= pg_catalog.clock_timestamp()
    or v_assignment.version <> v_attempt.assignment_version or v_assignment.status <> 'in_progress'
    or v_mission.lifecycle <> 'active' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'attempt_not_current');
  end if;
  if v_assignment.step_key ~ '^consult_[0-9]+$' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'consult_depth');
  end if;
  if v_assignment.step_key in ('route_plan', 'replan') then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'planning_steps_cannot_consult');
  end if;
  if public.mc_plan_department(p_profile) is null then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'profile_not_allowed');
  end if;
  if p_profile = v_assignment.assignee then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'self_consult');
  end if;
  v_question := pg_catalog.btrim(p_question);
  if v_question is null or pg_catalog.char_length(v_question) not between 10 and 1500
    or pg_catalog.translate(v_question, E'\n\t', '') ~ '[[:cntrl:]]' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'invalid_question');
  end if;
  if exists (select 1 from public.mc_consults where parent_assignment_id = v_assignment.id and status = 'open') then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'open_consult');
  end if;
  select pg_catalog.count(*) into v_count from public.mc_consults where mission_id = v_mission.id;
  if v_count >= 3 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'mission_limit');
  end if;

  insert into public.mc_assignments(mission_id, step_key, position, department, assignee, title, instructions,
    execution_mode, status, due_at)
  select v_mission.id, 'consult_' || (v_count + 1), coalesce(max(position), 0) + 1,
    public.mc_plan_department(p_profile), p_profile,
    'Consult: ' || pg_catalog.left(v_question, 80),
    'A colleague (' || v_assignment.assignee || ') asked you a question while working on "' || v_assignment.title
      || E'". Answer it from your specialty. Question: ' || v_question
      || E'\nAnswer only. Internal draft only: no external actions, no proposed actions, no library entry.',
    'worker', 'ready', v_mission.due_at
  from public.mc_assignments where mission_id = v_mission.id
  returning id into v_child;

  insert into public.mc_consults(owner, mission_id, parent_assignment_id, child_assignment_id, parent_attempt_id,
    asking_profile, target_profile, question)
  values (v_owner, v_mission.id, v_assignment.id, v_child, p_attempt, v_assignment.assignee, p_profile, v_question)
  returning id into v_consult;

  -- The asking step stays in progress (never waiting) and its attempt is closed as submitted.
  update public.mc_assignments set version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = v_assignment.id;
  update public.mc_hermes_attempts set status = 'submitted', finished_at = pg_catalog.clock_timestamp(),
    error_code = null where id = p_attempt;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_assignment.id, 'consult_requested', v_assignment.assignee,
    'Asked ' || p_profile || ': ' || pg_catalog.left(v_question, 200));
  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_child, 'consult_opened', 'control_plane',
    'Consult from ' || v_assignment.assignee || ' for "' || v_assignment.title
      || '". Its answer is recorded without owner review and no actions are accepted from it.');
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = v_mission.id;

  return pg_catalog.jsonb_build_object('ok', true, 'consultId', v_consult);
end;
$fn$;
revoke all on function public.mc_worker_consult(text, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_consult(text, uuid, text, text) to anon;

-- 2. Resolution when the child submits: record the answer, accept the child without owner review,
--    drop anything it tried to stage, and return the asking step to ready.
create function public.mc_consult_resolve() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  c public.mc_consults%rowtype;
  v_answer text;
  v_usable boolean;
  v_resumed integer;
begin
  select * into c from public.mc_consults where child_assignment_id = new.id and status = 'open' for update;
  if not found then return new; end if;

  v_answer := nullif(pg_catalog.btrim(new.artifact ->> 'summary'), '');
  v_usable := v_answer is not null and pg_catalog.char_length(v_answer) <= 16000;
  if not v_usable then
    update public.mc_consults set status = 'declined', decline_reason = 'The consult returned no usable answer.',
      resolved_at = pg_catalog.clock_timestamp() where id = c.id;
    update public.mc_assignments set status = 'blocked', version = version + 1,
      updated_at = pg_catalog.clock_timestamp(), proposed_library_entry = null where id = new.id;
  else
    update public.mc_consults set status = 'answered', answer = v_answer, resolved_at = pg_catalog.clock_timestamp()
    where id = c.id;
    update public.mc_assignments set status = 'accepted', version = version + 1,
      updated_at = pg_catalog.clock_timestamp(), proposed_library_entry = null where id = new.id;
    insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
    values (new.mission_id, new.id, 'consult_accepted', 'control_plane',
      'Consult answer recorded without owner review. Consults are internal and bounded.');
  end if;

  update public.mc_assignments set status = 'ready', version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = c.parent_assignment_id and status = 'in_progress';
  get diagnostics v_resumed = row_count;
  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (new.mission_id, c.parent_assignment_id,
    case when v_usable then 'consult_answered' else 'consult_declined' end, c.target_profile,
    (case when v_usable then 'Answer received from ' else 'No usable answer from ' end) || c.target_profile
      || case when v_resumed = 1 then '. The step is ready to continue.'
      else '. The step was no longer waiting, so it was left as it is.' end);
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = new.mission_id;
  return new;
end $fn$;
revoke all on function public.mc_consult_resolve() from public, anon, authenticated, service_role;
create trigger mc_consult_on_submit after update of status on public.mc_assignments
for each row when (old.status is distinct from new.status and new.status = 'submitted'
  and new.step_key ~ '^consult_[0-9]+$')
execute function public.mc_consult_resolve();

-- 3. Resolution when the child blocks, expires or is blocked by the owner. The reason is the note of
--    the event that was just written, so this fires on the event insert (as mc_auto_replan does).
create function public.mc_consult_child_blocked() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  c public.mc_consults%rowtype;
  v_assignment public.mc_assignments%rowtype;
  v_reason text;
begin
  select * into v_assignment from public.mc_assignments where id = new.assignment_id;
  if not found or v_assignment.status <> 'blocked' or v_assignment.step_key !~ '^consult_[0-9]+$' then
    return new;
  end if;
  select * into c from public.mc_consults where child_assignment_id = v_assignment.id and status = 'open' for update;
  if not found then return new; end if;

  v_reason := pg_catalog.left(coalesce(nullif(pg_catalog.btrim(new.note), ''), 'The consult blocked without a recorded reason.'), 500);
  update public.mc_consults set status = 'declined', decline_reason = v_reason,
    resolved_at = pg_catalog.clock_timestamp() where id = c.id;
  update public.mc_assignments set status = 'ready', version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = c.parent_assignment_id and status = 'in_progress';
  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (new.mission_id, c.parent_assignment_id, 'consult_declined', c.target_profile,
    pg_catalog.left('Consult with ' || c.target_profile || ' did not produce an answer: ' || v_reason, 500));
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = new.mission_id;
  return new;
end $fn$;
revoke all on function public.mc_consult_child_blocked() from public, anon, authenticated, service_role;
create trigger mc_consult_on_child_block after insert on public.mc_mission_events
for each row when (new.assignment_id is not null and new.action in ('hermes_blocked', 'block', 'hermes_expired'))
execute function public.mc_consult_child_blocked();

-- 4. A consult child may only answer. Typed actions staged by mc_worker_finish are dropped, and the
--    drop is logged. finish writes its hermes_submitted event just before it stages actions, so that
--    event identifies the assignment being finished.
create function public.mc_consult_drop_actions() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  v_event public.mc_mission_events%rowtype;
begin
  select * into v_event from public.mc_mission_events
  where mission_id = new.mission_id and action <> 'consult_actions_dropped'
  order by id desc limit 1;
  if not found or v_event.action <> 'hermes_submitted' or v_event.assignment_id is null
    or not exists (select 1 from public.mc_consults where child_assignment_id = v_event.assignment_id) then
    return new;
  end if;
  if not exists (select 1 from public.mc_mission_events
    where mission_id = new.mission_id and id > v_event.id and action = 'consult_actions_dropped') then
    insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
    values (new.mission_id, v_event.assignment_id, 'consult_actions_dropped', 'control_plane',
      'A consult may only answer. Proposed actions from it were discarded.');
  end if;
  return null;
end $fn$;
revoke all on function public.mc_consult_drop_actions() from public, anon, authenticated, service_role;
create trigger mc_consult_no_actions before insert on public.mc_actions
for each row execute function public.mc_consult_drop_actions();

-- 5. Owner cancel of an open consult. The child is blocked, the consult is declined, and the asking
--    step is ready again so it can continue without the answer or block itself.
create function public.mc_consult_cancel(p_consult uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_owner uuid := auth.uid();
  c public.mc_consults%rowtype;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select * into c from public.mc_consults where id = p_consult and owner = v_owner;
  if not found then raise exception using errcode = 'P0002', message = 'Consult not found'; end if;
  perform 1 from public.mc_missions where id = c.mission_id and owner = v_owner for update;
  select * into c from public.mc_consults where id = p_consult for update;
  if c.status <> 'open' then raise exception using errcode = 'MC409', message = 'Consult is no longer open'; end if;

  update public.mc_consults set status = 'declined', decline_reason = 'Cancelled by the owner.',
    resolved_at = pg_catalog.clock_timestamp() where id = c.id;
  update public.mc_assignments set status = 'blocked', version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = c.child_assignment_id and status <> 'accepted';
  update public.mc_assignments set status = 'ready', version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = c.parent_assignment_id and status = 'in_progress';
  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (c.mission_id, c.parent_assignment_id, 'consult_cancelled', 'owner',
    'The owner cancelled the consult with ' || c.target_profile || '. The step can continue without the answer.');
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = c.mission_id;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$fn$;
revoke all on function public.mc_consult_cancel(uuid) from public, anon, service_role;
grant execute on function public.mc_consult_cancel(uuid) to authenticated;

-- 6. Owner read for the dashboard (Agent Map, mission DAG, assignment detail). Oldest first.
create function public.mc_consults_list(p_mission uuid default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $fn$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', c.id, 'missionId', c.mission_id, 'parentAssignmentId', c.parent_assignment_id,
      'childAssignmentId', c.child_assignment_id, 'askingProfile', c.asking_profile,
      'targetProfile', c.target_profile, 'question', c.question, 'answer', c.answer,
      'declineReason', c.decline_reason, 'status', c.status, 'createdAt', c.created_at,
      'resolvedAt', c.resolved_at) order by c.created_at, c.id)
    from public.mc_consults c
    where c.owner = auth.uid() and (p_mission is null or c.mission_id = p_mission)
  ), '[]'::jsonb);
end;
$fn$;
revoke all on function public.mc_consults_list(uuid) from public, anon, service_role;
grant execute on function public.mc_consults_list(uuid) to authenticated;

-- 7. Worker input. A consult child receives who asked and what; a resumed parent receives every
--    resolved consult for its assignment, bounded to 8,000 characters in total.
create function public.mc_worker_consult_context(p_key text, p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $fn$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_assignment public.mc_assignments%rowtype;
  c public.mc_consults%rowtype;
  v_total integer;
  v_share integer;
  v_question text;
  v_answer text;
  v_items jsonb := '[]'::jsonb;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Invalid worker credential'; end if;

  select a.* into v_assignment
  from public.mc_hermes_attempts t
  join public.mc_assignments a on a.id = t.assignment_id
  join public.mc_missions m on m.id = a.mission_id and m.owner = v_owner
  where t.id = p_attempt and t.purpose = 'assignment';
  if not found then return null; end if;

  select * into c from public.mc_consults where child_assignment_id = v_assignment.id;
  if found then
    return pg_catalog.jsonb_build_object('consultFor', pg_catalog.jsonb_build_object(
      'from', c.asking_profile, 'question', c.question));
  end if;

  select pg_catalog.count(*) into v_total from public.mc_consults
  where parent_assignment_id = v_assignment.id and status in ('answered', 'declined');
  if v_total = 0 then return null; end if;
  v_share := 8000 / v_total;

  for c in select * from public.mc_consults
    where parent_assignment_id = v_assignment.id and status in ('answered', 'declined') order by created_at, id
  loop
    v_question := pg_catalog.left(c.question, 600);
    v_answer := pg_catalog.left(coalesce(c.answer, ''), greatest(0, v_share - pg_catalog.char_length(v_question)));
    v_items := v_items || pg_catalog.jsonb_build_array(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'profile', c.target_profile, 'question', v_question, 'status', c.status,
      'answer', case when c.status = 'answered' then v_answer end,
      'reason', c.decline_reason)));
  end loop;
  return pg_catalog.jsonb_build_object('consultAnswers', v_items);
end;
$fn$;
revoke all on function public.mc_worker_consult_context(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_consult_context(text, uuid) to anon;
