-- Mission Control worker agents (Phase 7, S4). Ramon is the only employee, so there is no people table:
-- the "person" is the owner (the auth user). `nash` and `miku` are already kind='worker' in the registry
-- (S1) and are Ramon's persistent worker agents. This migration gives them:
--   1. Owner-scoped memory in mc_memories (subject_kind='owner'), stored only for a worker agent's
--      run, proposed first and kept only when the step is accepted (the Phase 5 rule, enforced by the
--      existing mc_memory_sync trigger). Injected with the engagement memory inside the same
--      4,000 character bound. Specialists never see or write it.
--   2. An inbox: open assignments addressed to the agent (assignee) or in a mission routed to it.
--   3. Always-on triggers: a nullable target agent on schedules and event-intake credentials, validated
--      to be a non-retired worker agent of the same owner. A due schedule or an accepted event creates
--      its mission as usual and marks it routed to that worker agent. Nothing holds a process open.
-- Worker-agent proactive behaviour stays drafts and proposedActions; no external action changes.
-- Write the file only; apply it after review, in timestamp order (after 20261209000200).

-- 1. The memory scope list gains 'owner'. subject_id holds the owner's id as text.
alter table public.mc_memories drop constraint mc_memories_subject_kind_check;
alter table public.mc_memories add constraint mc_memories_subject_kind_check
  check (subject_kind is null or subject_kind in ('person', 'agent', 'owner'));
alter table public.mc_memories add constraint mc_memories_owner_scope_check
  check (subject_kind is distinct from 'owner' or (engagement_id is null and subject_id = owner::text));

-- 2. Routing columns. Nullable, so nothing changes until the owner routes something.
alter table public.mc_schedules add column target_agent_id uuid references public.mc_agents (id) on delete set null;
alter table public.mc_event_credentials add column target_agent_id uuid references public.mc_agents (id) on delete set null;
alter table public.mc_business_events add column target_agent_id uuid references public.mc_agents (id) on delete set null;
alter table public.mc_missions add column routed_agent_id uuid references public.mc_agents (id) on delete set null;
create index mc_missions_routed_agent_idx on public.mc_missions (routed_agent_id) where routed_agent_id is not null;

-- Only a worker agent of the same owner, not retired, can be a trigger target. The check runs on every
-- write of the column, whoever writes it.
create function public.mc_worker_target_check() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.target_agent_id is not null and not exists (
    select 1 from public.mc_agents g
    where g.id = new.target_agent_id and g.owner = new.owner and g.kind = 'worker' and g.status <> 'retired'
  ) then
    raise exception using errcode = '22023', message = 'A trigger can only target an active worker agent';
  end if;
  return new;
end;
$$;
revoke all on function public.mc_worker_target_check() from public, anon, authenticated, service_role;
create trigger mc_schedules_worker_target before insert or update of target_agent_id on public.mc_schedules
for each row execute function public.mc_worker_target_check();
create trigger mc_event_credentials_worker_target before insert or update of target_agent_id on public.mc_event_credentials
for each row execute function public.mc_worker_target_check();

-- A routed mission leaves a line in its timeline.
create function public.mc_routed_mission_event() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.mc_mission_events(mission_id, action, actor, note)
  select new.id, 'routed_to_worker', 'control_plane', 'Routed to worker agent ' || g.display_name || '.'
  from public.mc_agents g where g.id = new.routed_agent_id;
  return new;
end;
$$;
revoke all on function public.mc_routed_mission_event() from public, anon, authenticated, service_role;
create trigger mc_missions_routed_event after insert on public.mc_missions
for each row when (new.routed_agent_id is not null) execute function public.mc_routed_mission_event();

-- 3. Owner RPCs to route a schedule or an intake credential, or clear the route (null agent).
create function public.mc_schedule_route(p_template text, p_agent uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_id uuid;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select id into v_id from public.mc_schedules where owner = v_owner and template = p_template for update;
  if not found then raise exception using errcode = 'P0002', message = 'Schedule not found'; end if;
  update public.mc_schedules set target_agent_id = p_agent where id = v_id;
  return pg_catalog.jsonb_build_object('ok', true, 'template', p_template, 'targetAgentId', p_agent);
end;
$$;

create function public.mc_event_credential_route(p_credential uuid, p_agent uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  perform 1 from public.mc_event_credentials where id = p_credential and owner = v_owner and revoked_at is null for update;
  if not found then raise exception using errcode = 'P0002', message = 'Credential not found'; end if;
  update public.mc_event_credentials set target_agent_id = p_agent where id = p_credential;
  return pg_catalog.jsonb_build_object('ok', true, 'credentialId', p_credential, 'targetAgentId', p_agent);
end;
$$;

revoke all on function public.mc_schedule_route(text, uuid), public.mc_event_credential_route(uuid, uuid)
  from public, anon, service_role;
grant execute on function public.mc_schedule_route(text, uuid), public.mc_event_credential_route(uuid, uuid)
  to authenticated;

-- 4. Schedule tick and event intake: unchanged except that a configured target marks the mission as
--    routed. A target that was retired since it was set is ignored, not an error.
create or replace function public.mc_worker_tick_schedules(p_key text) returns integer
language plpgsql security definer set search_path='' as $$
declare o uuid:=public.mc_worker_owner(p_key); s public.mc_schedules; t public.mc_mission_templates;
  disp timestamptz := clock_timestamp(); mid uuid; count_created integer:=0; context_text text;
begin
  if o is null then raise insufficient_privilege; end if;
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
$$;
revoke all on function public.mc_worker_tick_schedules(text) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_tick_schedules(text) to anon;


create or replace function public.mc_ingest_business_event(p_owner uuid, p_credential text, p_event jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_credential public.mc_event_credentials%rowtype;
  v_event public.mc_business_events%rowtype;
  v_template public.mc_mission_templates%rowtype;
  v_type text := p_event ->> 'type';
  v_event_id text := p_event ->> 'eventId';
  v_summary text := pg_catalog.btrim(p_event ->> 'summary');
  v_references jsonb := p_event -> 'references';
  v_occurred_at timestamptz;
  v_template_key text;
  v_expected_source text;
  v_priority text;
  v_title text;
  v_mission uuid;
  v_context text;
begin
  if p_owner is null or p_credential is null or p_credential !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '28000', message = 'Invalid intake credential';
  end if;
  select * into v_credential from public.mc_event_credentials
  where owner = p_owner and revoked_at is null
    and key_digest = pg_catalog.sha256(pg_catalog.convert_to(p_credential, 'UTF8'))
  for share;
  if not found then
    raise exception using errcode = '28000', message = 'Invalid intake credential';
  end if;

  if pg_catalog.jsonb_typeof(p_event) is distinct from 'object' or pg_catalog.pg_column_size(p_event) > 8192
    or p_event - array['type', 'eventId', 'occurredAt', 'summary', 'references'] <> '{}'::jsonb
    or pg_catalog.jsonb_typeof(p_event -> 'type') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'eventId') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'occurredAt') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'summary') is distinct from 'string'
    or pg_catalog.jsonb_typeof(v_references) is distinct from 'array'
    or v_event_id !~ '^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$'
    or pg_catalog.char_length(v_summary) not between 1 and 1200
    or v_summary ~ '[[:cntrl:]]'
    or p_event ->> 'occurredAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
  then
    raise exception using errcode = '22023', message = 'Invalid business event';
  end if;

  if pg_catalog.jsonb_array_length(v_references) not between 1 and 5 or exists (
    select 1 from pg_catalog.jsonb_array_elements(v_references) r(reference)
    where pg_catalog.jsonb_typeof(r.reference) <> 'string'
      or r.reference #>> '{}' !~ '^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$'
  ) then
    raise exception using errcode = '22023', message = 'Invalid source references';
  end if;
  v_occurred_at := (p_event ->> 'occurredAt')::timestamptz;

  v_template_key := case v_type
    when 'crm.lead_received' then 'lead_review'
    when 'crm.deal_won' then 'client_kickoff'
    when 'crm.proposal_requested' then 'proposal_review'
    when 'crm.scope_changed' then 'scope_change'
    when 'crm.renewal_due' then 'renewal_review'
    when 'clickup.milestone_completed' then 'milestone_billing'
    when 'service.issue_opened' then 'client_issue'
    when 'incident.workflow_failed' then 'automation_recovery'
    when 'billing.payment_received' then 'milestone_billing'
    when 'billing.payment_failed' then 'milestone_billing'
    when 'contract.signed' then 'client_kickoff'
    when 'onboarding.form_submitted' then 'client_kickoff'
    when 'sales.call_booked' then 'pre_call_brief'
    when 'sales.call_completed' then 'post_call_proposal'
    when 'support.ticket_received' then 'support_triage'
  end;
  if v_template_key is null then
    raise exception using errcode = '22023', message = 'Unsupported business event';
  end if;

  v_expected_source := case
    when v_type = 'contract.signed' then 'esign'
    else pg_catalog.split_part(v_type, '.', 1)
  end;

  if v_credential.source <> v_expected_source
    or (v_credential.engagement_id is null and v_template_key not in (
      'lead_review', 'automation_recovery', 'pre_call_brief', 'post_call_proposal', 'support_triage'
    ))
    or (v_credential.engagement_id is not null and not exists (
      select 1 from public.engagements where owner = p_owner and id = v_credential.engagement_id
    )) then
    raise exception using errcode = '42501', message = 'Event is outside the credential scope';
  end if;

  insert into public.mc_business_events (
    owner, engagement_id, source, source_event_id, event_type, occurred_at, summary, source_references, target_agent_id
  ) values (
    p_owner, v_credential.engagement_id, v_credential.source, v_event_id, v_type, v_occurred_at, v_summary, v_references,
    (select g.id from public.mc_agents g where g.id = v_credential.target_agent_id and g.kind = 'worker' and g.status <> 'retired')
  )
  on conflict (owner, source, engagement_id, source_event_id) do nothing
  returning * into v_event;

  if not found then
    select * into strict v_event from public.mc_business_events
    where owner = p_owner and source = v_credential.source
      and engagement_id is not distinct from v_credential.engagement_id and source_event_id = v_event_id;
    if v_event.event_type <> v_type or v_event.occurred_at <> v_occurred_at
      or v_event.summary <> v_summary or v_event.source_references <> v_references then
      raise exception using errcode = 'MC409', message = 'Event ID already exists with different facts';
    end if;

    return pg_catalog.jsonb_build_object('eventId', v_event.id, 'missionId', v_event.mission_id, 'duplicate', true);
  end if;

  select * into strict v_template from public.mc_mission_templates where key = v_template_key;
  v_priority := case v_type
    when 'billing.payment_failed' then 'high'
    when 'contract.signed' then 'high'
    else 'normal'
  end;
  v_title := case
    when v_type = 'onboarding.form_submitted' then 'Onboarding intake · ' || v_template.title
    else v_template.title
  end;
  v_context := pg_catalog.format(
    E'Reported event: %s (%s)\nOccurred at: %s\nSource references: %s\nReported facts: %s',
    v_type, v_event_id, v_occurred_at,
    (select pg_catalog.string_agg(r.reference, ', ' order by r.position)
      from pg_catalog.jsonb_array_elements_text(v_references) with ordinality as r(reference, position)),
    v_summary
  );

  insert into public.mc_missions (
    owner, engagement_id, request_id, template, title, objective, definition_of_done, source_context, priority, routed_agent_id
  ) values (
    p_owner, v_credential.engagement_id, v_event.id, v_template.key, v_title,
    v_template.objective, v_template.definition_of_done, v_context, v_priority, v_event.target_agent_id
  )
  returning id into v_mission;
  perform public.mc_seed_assignments(v_mission, v_template.steps);
  update public.mc_business_events set mission_id = v_mission where id = v_event.id;

  insert into public.mc_mission_events (mission_id, action, actor, note, artifact)
  values (v_mission, 'event_received', v_credential.source, v_type,
    pg_catalog.jsonb_build_object('kind', 'record', 'reference', v_event_id, 'summary', v_summary));

  return pg_catalog.jsonb_build_object('eventId', v_event.id, 'missionId', v_mission, 'duplicate', false);
exception
  when invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode = '22023', message = 'Invalid event time';
end;
$function$;

revoke all on function public.mc_ingest_business_event(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_ingest_business_event(uuid, text, jsonb) to anon;


-- 5. Memory write and memory context: unchanged for specialists. For a worker agent's run, an item may
--    carry "scope":"owner" and is then stored (still proposed until the step is accepted) with
--    subject_kind='owner'. The context for a worker agent's run adds the owner's active owner-scoped
--    memories to the engagement and general ones, inside the same 4,000 character bound.
create or replace function public.mc_worker_memories(p_key text, p_attempt uuid, p_memories jsonb)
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
  v_worker boolean;
  v_scoped boolean;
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
  select exists (select 1 from public.mc_agents g where g.id = v_attempt.agent_id and g.owner = v_owner and g.kind = 'worker')
  into v_worker;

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
      or v_item - array['kind', 'content', 'scope'] <> '{}'::jsonb
      or pg_catalog.jsonb_typeof(v_item -> 'kind') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_item -> 'content') is distinct from 'string' then
      continue;
    end if;
    -- Owner scope is only for a worker agent's run, and only the value 'owner' exists.
    v_scoped := v_item ? 'scope';
    if v_scoped and (pg_catalog.jsonb_typeof(v_item -> 'scope') is distinct from 'string'
      or v_item ->> 'scope' <> 'owner' or not v_worker) then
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
      where owner = v_owner and status in ('proposed', 'active')
        and subject_kind is not distinct from case when v_scoped then 'owner' end
        and engagement_id is not distinct from case when v_scoped then null else v_mission.engagement_id end
        and pg_catalog.lower(content) = pg_catalog.lower(v_content)
    ) then
      continue;
    end if;
    insert into public.mc_memories(owner, engagement_id, subject_kind, subject_id, profile, kind, content,
      source_mission_id, source_assignment_id, source_attempt_id, status, accepted_by)
    values (v_owner, case when v_scoped then null else v_mission.engagement_id end,
      case when v_scoped then 'owner' end, case when v_scoped then v_owner::text end, v_attempt.profile, v_kind, v_content, v_mission.id,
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


create or replace function public.mc_worker_memory_context(p_key text, p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $fn$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_engagement uuid;
  v_found boolean;
  v_worker boolean;
  v_row record;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Invalid worker credential'; end if;

  select true, m.engagement_id,
    exists (select 1 from public.mc_agents g where g.id = t.agent_id and g.owner = v_owner and g.kind = 'worker')
  into v_found, v_engagement, v_worker
  from public.mc_hermes_attempts t
  join public.mc_assignments a on a.id = t.assignment_id
  join public.mc_missions m on m.id = a.mission_id and m.owner = v_owner
  where t.id = p_attempt and t.purpose = 'assignment';
  if v_found is not true then return null; end if;

  for v_row in
    select kind, content, engagement_id, subject_kind from public.mc_memories
    where owner = v_owner and status = 'active'
      and ((subject_kind is null and (engagement_id is null or engagement_id = v_engagement))
        or (v_worker and subject_kind = 'owner'))
    order by created_at desc, id desc limit 50
  loop
    exit when v_total + pg_catalog.char_length(v_row.content) > 4000;
    v_total := v_total + pg_catalog.char_length(v_row.content);
    v_items := v_items || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'kind', v_row.kind, 'content', v_row.content,
      'scope', case when v_row.subject_kind = 'owner' then 'owner'
        when v_row.engagement_id is null then 'general' else 'engagement' end));
  end loop;

  if pg_catalog.jsonb_array_length(v_items) = 0 then return null; end if;
  return pg_catalog.jsonb_build_object('memories', v_items);
end;
$fn$;
revoke all on function public.mc_worker_memory_context(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mc_worker_memory_context(text, uuid) to anon;


-- 6. Reads for the dashboard (owner session only; the worker key gets no new path).
create function public.mc_agent_inbox(p_agent uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_agent public.mc_agents%rowtype;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select * into v_agent from public.mc_agents where id = p_agent and owner = v_owner and kind = 'worker';
  if not found then raise exception using errcode = 'P0002', message = 'Worker agent not found'; end if;

  return pg_catalog.jsonb_build_object(
    'agent', pg_catalog.jsonb_build_object('id', v_agent.id, 'slug', v_agent.slug, 'displayName', v_agent.display_name),
    'open', (
      select pg_catalog.count(*) from public.mc_assignments a join public.mc_missions m on m.id = a.mission_id
      where m.owner = v_owner and m.lifecycle <> 'canceled' and a.status <> 'accepted'
        and (a.agent_id = v_agent.id or m.routed_agent_id = v_agent.id)
    ),
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'assignmentId', x.id, 'missionId', x.mission_id, 'missionTitle', x.mission_title,
        'stepKey', x.step_key, 'title', x.title, 'status', x.status, 'dueAt', x.due_at,
        'via', x.via) order by x.due_at nulls last, x.updated_at desc, x.id)
      from (
        select a.id, a.mission_id, m.title as mission_title, a.step_key, a.title, a.status, a.due_at, a.updated_at,
          case when a.agent_id = v_agent.id then 'assigned' else 'routed' end as via
        from public.mc_assignments a join public.mc_missions m on m.id = a.mission_id
        where m.owner = v_owner and m.lifecycle <> 'canceled' and a.status <> 'accepted'
          and (a.agent_id = v_agent.id or m.routed_agent_id = v_agent.id)
        order by a.due_at nulls last, a.updated_at desc, a.id limit 50
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

create function public.mc_worker_agents_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  return pg_catalog.jsonb_build_object(
    'ownerMemory', pg_catalog.jsonb_build_object(
      'active', (select pg_catalog.count(*) from public.mc_memories where owner = v_owner and subject_kind = 'owner' and status = 'active'),
      'proposed', (select pg_catalog.count(*) from public.mc_memories where owner = v_owner and subject_kind = 'owner' and status = 'proposed')),
    'agents', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', g.id, 'slug', g.slug, 'displayName', g.display_name, 'status', g.status,
        'inboxOpen', (
          select pg_catalog.count(*) from public.mc_assignments a join public.mc_missions m on m.id = a.mission_id
          where m.owner = v_owner and m.lifecycle <> 'canceled' and a.status <> 'accepted'
            and (a.agent_id = g.id or m.routed_agent_id = g.id)),
        'schedules', coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'template', s.template, 'cadenceDays', s.cadence_days, 'enabled', s.enabled) order by s.template)
          from public.mc_schedules s where s.owner = v_owner and s.target_agent_id = g.id), '[]'::jsonb),
        'eventSources', coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.id, 'source', c.source) order by c.source, c.id)
          from public.mc_event_credentials c
          where c.owner = v_owner and c.revoked_at is null and c.target_agent_id = g.id), '[]'::jsonb)
      ) order by g.sort_order, g.slug)
      from public.mc_agents g where g.owner = v_owner and g.kind = 'worker' and g.status <> 'retired'
    ), '[]'::jsonb));
end;
$$;

-- Owner-scoped memories: list and archive. Writing is only ever the worker path above, accepted with the step.
create function public.mc_owner_memories_list(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if p_status is not null and p_status not in ('proposed', 'active', 'archived') then
    raise exception using errcode = '22023', message = 'Invalid memory status';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', x.id, 'profile', x.profile, 'kind', x.kind, 'content', x.content, 'status', x.status,
      'acceptedBy', x.accepted_by, 'createdAt', x.created_at) order by x.created_at desc, x.id desc)
    from (
      select * from public.mc_memories m
      where m.owner = auth.uid() and m.subject_kind = 'owner' and (p_status is null or m.status = p_status)
      order by m.created_at desc, m.id desc limit 200
    ) x), '[]'::jsonb);
end;
$$;

create function public.mc_owner_memory_archive(p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  m public.mc_memories%rowtype;
begin
  if v_owner is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select * into m from public.mc_memories where id = p_id and owner = v_owner and subject_kind = 'owner' for update;
  if not found then raise exception using errcode = 'P0002', message = 'Memory not found'; end if;
  if m.status = 'archived' then raise exception using errcode = 'MC409', message = 'Memory is already archived'; end if;
  update public.mc_memories set status = 'archived', archived_at = pg_catalog.clock_timestamp() where id = m.id;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.mc_agent_inbox(uuid), public.mc_worker_agents_overview(),
  public.mc_owner_memories_list(text), public.mc_owner_memory_archive(uuid) from public, anon, service_role;
grant execute on function public.mc_agent_inbox(uuid), public.mc_worker_agents_overview(),
  public.mc_owner_memories_list(text), public.mc_owner_memory_archive(uuid) to authenticated;
