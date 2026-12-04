-- The ingestion capability is separate from approval, worker, and owner auth.
-- A credential covers one source and, optionally, one existing engagement.
create table public.mc_event_credentials (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('crm', 'clickup', 'service', 'incident')),
  engagement_id uuid references public.engagements (id) on delete cascade,
  key_digest bytea not null unique check (pg_catalog.octet_length(key_digest) = 32),
  revoked_at timestamptz
);

create table public.mc_business_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  engagement_id uuid,
  source text not null,
  source_event_id text not null,
  event_type text not null,
  occurred_at timestamptz not null,
  summary text not null,
  source_references jsonb not null,
  mission_id uuid unique references public.mc_missions (id) on delete cascade,
  received_at timestamptz not null default pg_catalog.now(),
  unique nulls not distinct (owner, source, engagement_id, source_event_id)
);

alter table public.mc_event_credentials enable row level security;
alter table public.mc_business_events enable row level security;
revoke all on public.mc_event_credentials, public.mc_business_events from public, anon, authenticated;

create function public.mc_ingest_business_event(p_owner uuid, p_credential text, p_event jsonb)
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
  end;
  if v_template_key is null then
    raise exception using errcode = '22023', message = 'Unsupported business event';
  end if;

  if v_credential.source <> pg_catalog.split_part(v_type, '.', 1)
    or (v_credential.engagement_id is null and v_template_key not in ('lead_review', 'automation_recovery'))
    or (v_credential.engagement_id is not null and not exists (
      select 1 from public.engagements where owner = p_owner and id = v_credential.engagement_id
    )) then
    raise exception using errcode = '42501', message = 'Event is outside the credential scope';
  end if;

  insert into public.mc_business_events (
    owner, engagement_id, source, source_event_id, event_type, occurred_at, summary, source_references
  ) values (
    p_owner, v_credential.engagement_id, v_credential.source, v_event_id, v_type, v_occurred_at, v_summary, v_references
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
  v_context := pg_catalog.format(
    E'Reported event: %s (%s)\nOccurred at: %s\nSource references: %s\nReported facts: %s',
    v_type, v_event_id, v_occurred_at,
    (select pg_catalog.string_agg(r.reference, ', ' order by r.position)
      from pg_catalog.jsonb_array_elements_text(v_references) with ordinality as r(reference, position)),
    v_summary
  );

  insert into public.mc_missions (
    owner, engagement_id, request_id, template, title, objective, definition_of_done, source_context
  ) values (
    p_owner, v_credential.engagement_id, v_event.id, v_template.key, v_template.title,
    v_template.objective, v_template.definition_of_done, v_context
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

create function public.mc_assignment_reassign(p_command jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_mission public.mc_missions%rowtype;
  v_assignment public.mc_assignments%rowtype;
  v_assignee text := p_command ->> 'assignee';
  v_note text := pg_catalog.btrim(p_command ->> 'note');
  v_department text;
  v_version integer;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  select route.department into v_department from (values
    ('nash', 'Chief of Staff'),
    ('miku', 'Executive Office'),
    ('sales-revenue-ops', 'Sales & Revenue Ops'),
    ('delivery-client-ops', 'Delivery & Client Operations'),
    ('finance-back-office', 'Finance & Back Office'),
    ('marketing', 'Marketing'),
    ('client-success', 'Client Success'),
    ('engineering-data', 'Engineering & Data'),
    ('qa', 'Quality Assurance'),
    ('operations', 'Operations')
  ) as route (assignee, department)
  where route.assignee = v_assignee;

  v_version := (p_command ->> 'expectedVersion')::integer;
  if v_department is null or v_note is null or pg_catalog.char_length(v_note) not between 1 and 3000
    or v_version is null or v_version < 1 then
    raise exception using errcode = '22023', message = 'Valid assignee, reason, and version are required';
  end if;

  select * into v_mission from public.mc_missions
  where owner = v_owner and id = (p_command ->> 'missionId')::uuid for update;
  if not found then raise exception using errcode = 'P0002', message = 'Mission not found'; end if;

  select * into v_assignment from public.mc_assignments
  where mission_id = v_mission.id and id = (p_command ->> 'assignmentId')::uuid for update;
  if not found then raise exception using errcode = 'P0002', message = 'Assignment not found'; end if;

  if v_mission.lifecycle <> 'active' or v_assignment.version <> v_version
    or v_assignment.execution_mode = 'external_receipt' or v_assignment.assignee = v_assignee
    or v_assignment.status not in ('waiting', 'ready', 'returned', 'blocked') then
    raise exception using errcode = 'MC409', message = 'Assignment cannot be reassigned in its current state';
  end if;

  update public.mc_assignments
  set assignee = v_assignee, department = v_department,
    status = case when status in ('blocked', 'returned') then 'ready' else status end,
    version = version + 1, updated_at = pg_catalog.now()
  where id = v_assignment.id;

  update public.mc_missions set version = version + 1, updated_at = pg_catalog.now() where id = v_mission.id;
  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_assignment.id, 'reassigned', 'owner',
    pg_catalog.format(E'%s (%s) → %s (%s)\n%s', v_assignment.assignee, v_assignment.department, v_assignee, v_department, v_note));

  return public.mc_missions_snapshot();
exception
  when invalid_text_representation or numeric_value_out_of_range then
    raise exception using errcode = '22023', message = 'Invalid routing command';
end;
$function$;

revoke all on function public.mc_assignment_reassign(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_assignment_reassign(jsonb) to authenticated;
