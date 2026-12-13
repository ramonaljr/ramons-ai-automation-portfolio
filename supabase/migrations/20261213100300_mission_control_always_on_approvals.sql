-- Mission Control always-on build, phase 3: approvals that pause and resume
-- (docs/mission-control/always-on.md).
--
-- A worker step can stop and ask Ramon a question (mc_worker_ask_owner). The attempt ends, the step
-- moves to the new status waiting_owner (never leased, counts as in progress) and keeps its draft as
-- the saved artifact. Ramon's answer (mc_owner_answer) writes an owner.answer inbox row; routing it
-- puts the step back to returned with a `return` event, so the next lease hands the worker the draft
-- as priorArtifact and the question and answer as reviewFeedback, exactly like an owner return.
--
-- Every pending mc_actions row also gets an approve_action request, closed by any decision on the
-- action (an AFTER UPDATE trigger; the existing decision functions are unchanged). A canceled
-- mission cancels its open requests; an unanswered question expires after 7 days and blocks the
-- step, which the owner can retry.
-- Write the file only; apply it after review, in timestamp order.

-- 1. The new assignment status. Every other status list was checked: lease takes only ready and
-- returned, dependencies release only on accepted, reassign/retry/start/submit/block refuse it, the
-- snapshot counts it as in progress, and the task-run sync below frees a task agent's slot.
alter table public.mc_assignments drop constraint if exists mc_assignments_status_check;
alter table public.mc_assignments add constraint mc_assignments_status_check check (status in (
  'waiting', 'ready', 'in_progress', 'blocked', 'submitted', 'returned', 'accepted', 'waiting_owner'
));

-- Same function as 20261209000400 plus waiting_owner, which closes the run like a submit.
create or replace function public.mc_task_run_sync()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  if new.status in ('submitted', 'accepted', 'waiting_owner') then
    update public.mc_task_agent_runs set status = 'closed', closed_at = pg_catalog.clock_timestamp()
    where assignment_id = new.id and (status = 'open' or (status = 'approved' and new.status = 'accepted'));
  elsif new.status = 'blocked' then
    update public.mc_task_agent_runs set status = 'failed', closed_at = pg_catalog.clock_timestamp()
    where assignment_id = new.id and status = 'open';
  elsif new.status in ('ready', 'returned') then
    update public.mc_task_agent_runs set status = 'approved', pool_agent_id = null, opened_at = null, closed_at = null
    where assignment_id = new.id and status in ('open', 'closed', 'failed');
  end if;
  return new;
end;
$function$;

revoke all on function public.mc_task_run_sync() from public, anon, authenticated, service_role;

-- 2. Requests.
create table public.mc_owner_requests (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  mission_id uuid not null references public.mc_missions (id) on delete cascade,
  assignment_id uuid references public.mc_assignments (id) on delete cascade,
  attempt_id uuid references public.mc_hermes_attempts (id) on delete set null,
  kind text not null check (kind in ('question', 'choose', 'approve_action')),
  question text not null check (pg_catalog.char_length(question) between 1 and 500),
  options text[] check (options is null or (pg_catalog.cardinality(options) between 1 and 4
    and pg_catalog.array_position(options, null) is null)),
  context text check (context is null or pg_catalog.char_length(context) <= 1500),
  action_id uuid references public.mc_actions (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'answered', 'expired', 'canceled')),
  answer text check (answer is null or pg_catalog.char_length(answer) between 1 and 1000),
  answered_at timestamptz,
  expires_at timestamptz not null default pg_catalog.now() + interval '7 days',
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  check ((kind = 'approve_action') = (action_id is not null)),
  check ((status = 'answered') = (answer is not null and answered_at is not null))
);

create index mc_owner_requests_open_idx on public.mc_owner_requests (owner, created_at) where status = 'open';
create index mc_owner_requests_assignment_idx on public.mc_owner_requests (assignment_id) where assignment_id is not null;
create index mc_owner_requests_mission_idx on public.mc_owner_requests (mission_id);
create unique index mc_owner_requests_one_per_action on public.mc_owner_requests (action_id) where action_id is not null;

alter table public.mc_owner_requests enable row level security;
revoke all on public.mc_owner_requests from public, anon, authenticated;
grant select on public.mc_owner_requests to authenticated;
create policy mc_owner_requests_owner_read on public.mc_owner_requests
  for select to authenticated using (owner = (select auth.uid()));

-- 3. Worker: stop and ask Ramon.
create function public.mc_worker_ask_owner(p_key text, p_attempt uuid, p_request jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_attempt public.mc_hermes_attempts;
  v_assignment public.mc_assignments%rowtype;
  v_question text := pg_catalog.btrim(p_request ->> 'question');
  v_context text := nullif(pg_catalog.btrim(p_request ->> 'context'), '');
  v_draft text := nullif(pg_catalog.btrim(p_request ->> 'draft'), '');
  v_options text[];
  v_request uuid;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Invalid worker credential';
  end if;
  if pg_catalog.jsonb_typeof(p_request) is distinct from 'object' or pg_catalog.octet_length(p_request::text) > 65536
    or p_request - array['question', 'options', 'context', 'draft'] <> '{}'::jsonb
    or pg_catalog.jsonb_typeof(p_request -> 'question') is distinct from 'string'
    or pg_catalog.char_length(v_question) not between 1 and 500
    or pg_catalog.translate(v_question, E'\n', '') ~ '[[:cntrl:]]'
    or (p_request ? 'context' and p_request -> 'context' <> 'null'::jsonb and (
      pg_catalog.jsonb_typeof(p_request -> 'context') <> 'string' or pg_catalog.char_length(v_context) > 1500
      or pg_catalog.translate(coalesce(v_context, ''), E'\n', '') ~ '[[:cntrl:]]'))
    or (p_request ? 'draft' and p_request -> 'draft' <> 'null'::jsonb and (
      pg_catalog.jsonb_typeof(p_request -> 'draft') <> 'string' or pg_catalog.char_length(v_draft) > 16000
      or pg_catalog.translate(coalesce(v_draft, ''), E'\n\t\r', '') ~ '[[:cntrl:]]'))
  then
    raise exception using errcode = '22023', message = 'Invalid question for the owner';
  end if;
  if p_request ? 'options' and p_request -> 'options' <> 'null'::jsonb then
    if pg_catalog.jsonb_typeof(p_request -> 'options') <> 'array'
      or pg_catalog.jsonb_array_length(p_request -> 'options') > 4
      or exists (select 1 from pg_catalog.jsonb_array_elements(p_request -> 'options') o
        where pg_catalog.jsonb_typeof(o) <> 'string' or pg_catalog.char_length(pg_catalog.btrim(o #>> '{}')) not between 1 and 120
          or (o #>> '{}') ~ '[[:cntrl:]]') then
      raise exception using errcode = '22023', message = 'Invalid question for the owner';
    end if;
    select pg_catalog.array_agg(pg_catalog.btrim(o #>> '{}') order by n) into v_options
    from pg_catalog.jsonb_array_elements(p_request -> 'options') with ordinality x(o, n);
  end if;

  v_attempt := public.mc_worker_attempt_scope(v_owner, p_attempt, false);
  if v_attempt.id is null then
    raise exception using errcode = 'P0002', message = 'Attempt not found or no longer active';
  end if;
  -- Lock order as elsewhere: mission, then assignment, then attempt; re-check under the locks.
  perform 1 from public.mc_missions m join public.mc_assignments a on a.mission_id = m.id
  where a.id = v_attempt.assignment_id for update of m;
  select * into strict v_assignment from public.mc_assignments where id = v_attempt.assignment_id for update;
  select * into strict v_attempt from public.mc_hermes_attempts where id = p_attempt for update;
  if v_attempt.status not in ('leased', 'running') or v_attempt.lease_until <= pg_catalog.clock_timestamp()
    or v_assignment.version <> v_attempt.assignment_version or v_assignment.status <> 'in_progress' then
    raise exception using errcode = 'P0002', message = 'Attempt not found or no longer active';
  end if;

  -- Answer-only, planning, consult and task-agent runs finish without stopping for the owner.
  if v_assignment.step_key in ('answer', 'prompt_review', 'route_plan', 'replan')
    or v_assignment.step_key ~ '^consult_[0-9]+$'
    or exists (select 1 from public.mc_consults c where c.parent_assignment_id = v_assignment.id and c.status = 'open')
    or exists (select 1 from public.mc_task_agent_runs t where t.assignment_id = v_assignment.id and t.status = 'open') then
    raise exception using errcode = '42501', message = 'This step cannot ask the owner';
  end if;
  if (select pg_catalog.count(*) from public.mc_owner_requests r
      where r.assignment_id = v_assignment.id and r.kind in ('question', 'choose')) >= 2 then
    raise exception using errcode = 'MC409', message = 'This step already asked two questions';
  end if;

  -- End the attempt and bump the version, so a stale lease can never finish this step.
  update public.mc_hermes_attempts set status = 'submitted', finished_at = pg_catalog.clock_timestamp()
  where id = p_attempt;
  update public.mc_assignments
  set status = 'waiting_owner', version = version + 1, updated_at = pg_catalog.clock_timestamp(),
    artifact = case when v_draft is null then artifact else pg_catalog.jsonb_build_object('kind', 'note',
      'reference', 'Hermes run ' || coalesce(v_attempt.run_id, v_attempt.id::text), 'summary', v_draft) end
  where id = v_assignment.id;

  insert into public.mc_owner_requests (owner, mission_id, assignment_id, attempt_id, kind, question, options, context)
  values (v_owner, v_assignment.mission_id, v_assignment.id, p_attempt,
    case when v_options is null or pg_catalog.cardinality(v_options) = 0 then 'question' else 'choose' end,
    v_question, nullif(v_options, '{}'), v_context)
  returning id into v_request;

  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
  values (v_assignment.mission_id, v_assignment.id, 'asked_owner', v_attempt.profile,
    pg_catalog.left('Asked Ramon: ' || v_question, 1000));
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = v_assignment.mission_id;

  return pg_catalog.jsonb_build_object('requestId', v_request);
end;
$function$;

revoke all on function public.mc_worker_ask_owner(text, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_ask_owner(text, uuid, jsonb) to anon;

-- 4. Owner: answer. The answer goes through the inbox (whatever the inbox switch says) so the
-- worker resumes the step on its next cycle.
create function public.mc_owner_answer(p_request uuid, p_answer text)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_answer text := pg_catalog.btrim(p_answer);
  v_request public.mc_owner_requests%rowtype;
  v_inbox uuid;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if v_answer is null or pg_catalog.char_length(v_answer) not between 1 and 1000
    or pg_catalog.translate(v_answer, E'\n\r\t', '') ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Invalid answer';
  end if;
  select * into v_request from public.mc_owner_requests where id = p_request and owner = v_owner for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Question not found';
  end if;
  if v_request.kind = 'approve_action' then
    raise exception using errcode = 'MC409', message = 'Approve or reject this action on its card';
  end if;
  if v_request.status <> 'open' or v_request.expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode = 'MC409', message = 'This question is no longer open';
  end if;

  update public.mc_owner_requests set status = 'answered', answer = v_answer, answered_at = pg_catalog.clock_timestamp()
  where id = v_request.id;
  insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload, mission_id)
  values (v_owner, 'owner_answer', v_request.id::text, 'owner.answer', 'mission:' || v_request.mission_id::text,
    pg_catalog.left('Answer: ' || v_answer, 1200), pg_catalog.jsonb_build_object('requestId', v_request.id),
    v_request.mission_id)
  returning id into v_inbox;

  return pg_catalog.jsonb_build_object('requestId', v_request.id, 'status', 'answered', 'inboxId', v_inbox);
end;
$function$;

revoke all on function public.mc_owner_answer(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_owner_answer(uuid, text) to authenticated;

-- 5. Routing an owner.answer row (called by mc_inbox_route): the waiting step goes back to returned.
create function public.mc_inbox_route_owner_answer(p_owner uuid, p_inbox uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_row public.mc_inbox%rowtype;
  v_request public.mc_owner_requests%rowtype;
  v_mission public.mc_missions%rowtype;
  v_assignment public.mc_assignments%rowtype;
begin
  select * into strict v_row from public.mc_inbox where id = p_inbox and owner = p_owner;
  select * into v_request from public.mc_owner_requests
  where owner = p_owner and id = (v_row.payload ->> 'requestId')::uuid;
  if not found or v_request.status <> 'answered' then
    return pg_catalog.jsonb_build_object('status', 'skipped', 'note', 'The question is no longer open.');
  end if;
  select * into v_mission from public.mc_missions where id = v_request.mission_id and owner = p_owner for update;
  if not found or v_mission.lifecycle = 'canceled' then
    return pg_catalog.jsonb_build_object('status', 'skipped', 'missionId', v_request.mission_id,
      'note', 'The mission was canceled.');
  end if;
  select * into v_assignment from public.mc_assignments where id = v_request.assignment_id for update;
  if not found or v_assignment.status <> 'waiting_owner' then
    return pg_catalog.jsonb_build_object('status', 'skipped', 'missionId', v_mission.id,
      'note', 'The step is no longer waiting for this answer.');
  end if;

  update public.mc_assignments set status = 'returned', version = version + 1, updated_at = pg_catalog.clock_timestamp()
  where id = v_assignment.id;
  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note, artifact)
  values (v_mission.id, v_assignment.id, 'return', 'owner',
    pg_catalog.format('Ramon answered your question. Question: %s Answer: %s', v_request.question, v_request.answer),
    v_assignment.artifact);
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp() where id = v_mission.id;

  return pg_catalog.jsonb_build_object('status', 'done', 'missionId', v_mission.id, 'created', false, 'joined', false,
    'note', 'Resumed the step with your answer.');
end;
$function$;

revoke all on function public.mc_inbox_route_owner_answer(uuid, uuid) from public, anon, authenticated, service_role;

-- 6. Unanswered questions expire after 7 days (called by mc_worker_process_inbox). The step is
-- blocked with a note; the owner can retry it.
create function public.mc_owner_requests_expire(p_owner uuid)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  r public.mc_owner_requests%rowtype;
  v_count integer := 0;
begin
  for r in
    select * from public.mc_owner_requests
    where owner = p_owner and status = 'open' and expires_at <= pg_catalog.clock_timestamp()
    order by expires_at limit 50
    for update skip locked
  loop
    update public.mc_owner_requests set status = 'expired' where id = r.id;
    if r.assignment_id is not null then
      update public.mc_assignments set status = 'blocked', version = version + 1, updated_at = pg_catalog.clock_timestamp()
      where id = r.assignment_id and status = 'waiting_owner';
      if found then
        insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
        values (r.mission_id, r.assignment_id, 'owner_request_expired', 'control_plane',
          'The question waited 7 days without an answer, so the step is blocked. Retry it to continue.');
        update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp() where id = r.mission_id;
      end if;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

revoke all on function public.mc_owner_requests_expire(uuid) from public, anon, authenticated, service_role;

-- 7. A canceled mission cancels its open requests; a waiting step is blocked so a reopened mission
-- can retry it instead of waiting forever.
create function public.mc_owner_requests_on_cancel()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_assignment uuid;
begin
  update public.mc_owner_requests set status = 'canceled' where mission_id = new.id and status = 'open';
  for v_assignment in
    update public.mc_assignments set status = 'blocked', version = version + 1, updated_at = pg_catalog.clock_timestamp()
    where mission_id = new.id and status = 'waiting_owner'
    returning id
  loop
    insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
    values (new.id, v_assignment, 'owner_request_canceled', 'control_plane',
      'The question to Ramon was canceled with the mission.');
  end loop;
  return new;
end;
$function$;

revoke all on function public.mc_owner_requests_on_cancel() from public, anon, authenticated, service_role;
create trigger mc_owner_requests_mission_cancel after update of lifecycle on public.mc_missions
for each row when (old.lifecycle is distinct from new.lifecycle and new.lifecycle = 'canceled')
execute function public.mc_owner_requests_on_cancel();

-- 8. Actions: each pending action opens an approve_action request; the owner's decision closes it
-- and leaves a done owner.answer row in the inbox for the record. The decision functions themselves
-- are unchanged.
create function public.mc_action_request_open()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  insert into public.mc_owner_requests (owner, mission_id, kind, question, context, action_id, expires_at)
  values (new.owner, new.mission_id, 'approve_action',
    pg_catalog.left('Approve ' || case new.action_type
        when 'clickup_kickoff' then 'ClickUp kickoff'
        when 'email_draft' then 'email draft'
        when 'invoice_draft' then 'invoice draft'
        when 'crm_update' then 'CRM update'
        when 'drive_artifact' then 'Drive artifact'
        when 'sheet_row' then 'sheet row'
        when 'slack_brief' then 'Slack brief'
        when 'contract_send' then 'contract send'
        else new.action_type end || ': ' || new.title, 500),
    nullif(pg_catalog.left(pg_catalog.concat_ws(E'\n',
      case when new.destination is not null then 'Destination: ' || new.destination end,
      pg_catalog.array_to_string(new.checklist, E'\n')), 1500), ''),
    new.id, greatest(new.expires_at, pg_catalog.clock_timestamp() + interval '1 minute'))
  on conflict (action_id) where action_id is not null do nothing;
  return new;
end;
$function$;

revoke all on function public.mc_action_request_open() from public, anon, authenticated, service_role;
create trigger mc_action_request_on_insert after insert on public.mc_actions
for each row when (new.status = 'pending') execute function public.mc_action_request_open();

create function public.mc_action_request_close()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_decision text;
  v_request uuid;
begin
  v_decision := case new.status
    when 'dispatching' then 'Approved'
    when 'verified' then 'Approved'
    when 'rejected' then 'Rejected'
    when 'revision_requested' then 'Revision requested'
    when 'expired' then 'Expired without a decision'
    else 'Closed (' || new.status || ')'
  end;

  update public.mc_owner_requests
  set status = case when new.status = 'expired' then 'expired' else 'answered' end,
    answer = case when new.status = 'expired' then null
      else pg_catalog.left(v_decision || coalesce(': ' || nullif(new.reason, ''), ''), 1000) end,
    answered_at = case when new.status = 'expired' then null else pg_catalog.clock_timestamp() end
  where action_id = new.id and status = 'open'
  returning id into v_request;

  if new.status <> 'expired' then
    insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload, status,
      mission_id, done_at, note)
    values (new.owner, 'owner_answer', coalesce(v_request::text, 'action:' || new.id::text), 'owner.answer',
      'mission:' || new.mission_id::text,
      pg_catalog.left(v_decision || ': ' || new.title || coalesce(' · ' || nullif(new.reason, ''), ''), 1200),
      pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('requestId', v_request, 'actionId', new.id,
        'decision', new.status)),
      'done', new.mission_id, pg_catalog.clock_timestamp(), 'Recorded the decision on the action.')
    on conflict (owner, source, source_event_id) do nothing;
  end if;
  return new;
end;
$function$;

revoke all on function public.mc_action_request_close() from public, anon, authenticated, service_role;
create trigger mc_action_request_on_decision after update of status on public.mc_actions
for each row when (old.status = 'pending' and new.status <> 'pending')
execute function public.mc_action_request_close();

-- 9. Owner: everything waiting on Ramon, oldest first.
create function public.mc_waiting_on_you()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_items jsonb;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  with items as (
    select 'question' as kind, r.id, r.mission_id, a.title, r.question, pg_catalog.to_jsonb(r.options) as options,
      r.context, a.assignee, null::text as action_type, r.created_at, r.expires_at
    from public.mc_owner_requests r
    left join public.mc_assignments a on a.id = r.assignment_id
    where r.owner = v_owner and r.status = 'open' and r.kind in ('question', 'choose')
      and r.expires_at > pg_catalog.clock_timestamp()
    union all
    select 'action', x.id, x.mission_id, x.title, r.question, null::jsonb,
      coalesce(r.context, case when x.destination is not null then 'Destination: ' || x.destination end),
      null, x.action_type, x.created_at, x.expires_at
    from public.mc_actions x
    left join public.mc_owner_requests r on r.action_id = x.id
    where x.owner = v_owner and x.status = 'pending' and x.expires_at > pg_catalog.clock_timestamp()
    union all
    select 'review', a.id, a.mission_id, a.title, null, null::jsonb,
      pg_catalog.left(a.artifact ->> 'summary', 500), a.assignee, null, a.updated_at, null
    from public.mc_assignments a
    join public.mc_missions m on m.id = a.mission_id
    where m.owner = v_owner and m.lifecycle = 'active' and a.status = 'submitted'
  )
  select pg_catalog.jsonb_build_object('count', (select pg_catalog.count(*) from items), 'items', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'kind', i.kind, 'id', i.id, 'missionId', i.mission_id, 'missionTitle', m.title, 'engagementId', m.engagement_id,
      'client', e.client, 'title', i.title, 'question', i.question, 'options', i.options, 'context', i.context,
      'assignee', i.assignee, 'actionType', i.action_type, 'createdAt', i.created_at, 'expiresAt', i.expires_at
    ) order by i.created_at, i.id)
    from (select * from items order by created_at, id limit 100) i
    join public.mc_missions m on m.id = i.mission_id
    left join public.engagements e on e.id = m.engagement_id
  ), '[]'::jsonb))
  into v_items;
  return v_items;
end;
$function$;

revoke all on function public.mc_waiting_on_you() from public, anon, authenticated, service_role;
grant execute on function public.mc_waiting_on_you() to authenticated;
