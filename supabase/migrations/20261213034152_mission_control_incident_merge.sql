-- Repeat failures of the same n8n workflow join its open "Automation recovery" mission
-- instead of opening a new mission each run (audit 2026-12-13, P1.2).
-- Same function as 20261209000300 plus the merge step before the template lookup.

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
  v_workflow_ref text;
  v_open_mission uuid;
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

    return pg_catalog.jsonb_build_object('eventId', v_event.id, 'missionId', coalesce(v_event.mission_id, (
      select x.mission_id from public.mc_mission_events x
      join public.mc_missions m on m.id = x.mission_id and m.owner = p_owner
      where x.action = 'repeat_failure' and x.artifact ->> 'reference' = v_event_id
      order by x.created_at desc limit 1
    )), 'duplicate', true);
  end if;

  -- A workflow that keeps failing reuses its open recovery mission instead of opening one per run.
  if v_type = 'incident.workflow_failed' then
    select r.reference into v_workflow_ref
    from pg_catalog.jsonb_array_elements_text(v_references) r(reference)
    where r.reference like 'n8n-wf:%'
    limit 1;

    if v_workflow_ref is not null then
      select m.id into v_open_mission
      from public.mc_missions m
      join public.mc_business_events e on e.mission_id = m.id
      where m.owner = p_owner
        and m.template = 'automation_recovery'
        and m.lifecycle = 'active'
        and m.engagement_id is not distinct from v_credential.engagement_id
        and e.source_references ? v_workflow_ref
        and exists (select 1 from public.mc_assignments a where a.mission_id = m.id and a.status <> 'accepted')
      order by m.created_at desc
      limit 1;

      if v_open_mission is not null then
        -- Each mission links to one event (unique), so the repeat is recorded in the mission log instead.
        insert into public.mc_mission_events (mission_id, action, actor, note, artifact)
        values (v_open_mission, 'repeat_failure', v_credential.source, v_type,
          pg_catalog.jsonb_build_object('kind', 'record', 'reference', v_event_id, 'summary', v_summary));

        update public.mc_missions set version = version + 1, updated_at = pg_catalog.clock_timestamp() where id = v_open_mission;

        return pg_catalog.jsonb_build_object('eventId', v_event.id, 'missionId', v_open_mission, 'duplicate', false, 'merged', true);
      end if;
    end if;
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
