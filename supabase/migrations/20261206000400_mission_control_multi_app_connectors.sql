-- Multi-app connectors: expand typed actions (drive_artifact, sheet_row, slack_brief, contract_send)
-- and inbound business event sources/types (billing, esign, onboarding).

do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select conname from pg_catalog.pg_constraint
    where conrelid = 'public.mc_actions'::regclass
      and contype = 'c'
      and (
        pg_catalog.pg_get_constraintdef(oid) like '%action_type%'
        or pg_catalog.pg_get_constraintdef(oid) like '%list_id%'
      )
  loop
    execute pg_catalog.format('alter table public.mc_actions drop constraint %I', v_constraint);
  end loop;
end
$$;

alter table public.mc_actions
  add constraint mc_actions_action_type_check
    check (action_type in (
      'clickup_kickoff', 'email_draft', 'invoice_draft', 'crm_update',
      'drive_artifact', 'sheet_row', 'slack_brief', 'contract_send'
    )),
  add constraint mc_actions_list_id_check
    check (
      (action_type = 'clickup_kickoff' and list_id ~ '^[0-9]{1,32}$')
      or (action_type <> 'clickup_kickoff' and (list_id = 'external' or list_id ~ '^[0-9]{1,32}$'))
    );

create or replace function public.mc_action_decide(
  p_key text,
  p_mission uuid,
  p_command text,
  p_action uuid default null,
  p_title text default null,
  p_items text[] default null,
  p_list text default null,
  p_note text default null,
  p_task text default null,
  p_action_type text default 'clickup_kickoff',
  p_payload jsonb default null,
  p_destination text default null,
  p_execution_id text default null,
  p_receipt jsonb default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  m public.mc_missions;
  a public.mc_actions;
  token uuid;
  next_state text;
  note text := left(coalesce(p_note, ''), 1000);
  v_action_type text := coalesce(nullif(btrim(p_action_type), ''), 'clickup_kickoff');
  v_destination text := nullif(btrim(p_destination), '');
  v_execution_id text := nullif(btrim(p_execution_id), '');
  v_items text[];
  v_list text;
begin
  if auth.uid() is null or not coalesce(public.mc_kickoff_key_valid(p_key), false) then
    raise insufficient_privilege;
  end if;

  select * into m from public.mc_missions where id = p_mission and owner = auth.uid() for update;
  if not found then
    raise exception 'Mission unavailable' using errcode = 'P0002';
  end if;

  if p_command = 'propose' then
    if v_action_type not in (
      'clickup_kickoff', 'email_draft', 'invoice_draft', 'crm_update',
      'drive_artifact', 'sheet_row', 'slack_brief', 'contract_send'
    ) then
      raise exception 'Invalid action type' using errcode = '22023';
    end if;

    if v_action_type = 'clickup_kickoff' then
      if m.lifecycle <> 'active' or m.template <> 'client_kickoff' or not exists (
        select 1 from public.mc_assignments where mission_id = m.id and step_key = 'kickoff_receipt'
          and execution_mode = 'external_receipt' and status = 'ready'
      ) then
        raise exception 'Complete and accept the prerequisite mission handoffs first' using errcode = 'P0001';
      end if;

      if coalesce(length(btrim(p_title)), 0) not between 1 and 180
        or coalesce(cardinality(p_items), 0) not between 1 and 40
        or exists(select 1 from unnest(p_items) i where coalesce(length(btrim(i)), 0) not between 1 and 300 or i ~ '[[:cntrl:]]')
        or p_title ~ '[[:cntrl:]]' or p_list is null or p_list !~ '^[0-9]{1,32}$'
      then
        raise exception 'Invalid task contents or destination' using errcode = '22023';
      end if;
      v_items := p_items;
      v_list := p_list;
    else
      if m.lifecycle <> 'active' then
        raise exception 'Complete and accept the prerequisite mission handoffs first' using errcode = 'P0001';
      end if;

      v_list := coalesce(nullif(btrim(p_list), ''), 'external');

      if coalesce(length(btrim(p_title)), 0) not between 1 and 180 or p_title ~ '[[:cntrl:]]'
        or (v_destination is not null and (length(v_destination) > 320 or v_destination ~ '[[:cntrl:]]'))
        or (p_payload is not null and (jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 8192))
        or (p_items is not null and (
          cardinality(p_items) not between 1 and 40
          or exists(select 1 from unnest(p_items) i where coalesce(length(btrim(i)), 0) not between 1 and 300 or i ~ '[[:cntrl:]]')
        ))
        or (v_list <> 'external' and v_list !~ '^[0-9]{1,32}$')
      then
        raise exception 'Invalid action contents or destination' using errcode = '22023';
      end if;

      v_items := coalesce(p_items, array[btrim(p_title)]);
    end if;

    insert into public.mc_actions(
      mission_id, owner, revision, title, checklist, list_id, action_type, payload, destination
    )
    select m.id, m.owner, coalesce(max(revision), 0) + 1, btrim(p_title), v_items, v_list,
      v_action_type, p_payload, v_destination
    from public.mc_actions where mission_id = m.id
    returning * into a;

    next_state := 'pending';
  else
    select * into a from public.mc_actions
    where id = p_action and mission_id = m.id and owner = m.owner for update;
    if not found then
      raise exception 'Action unavailable' using errcode = 'P0002';
    end if;

    if p_command = 'approve' then
      if a.action_type = 'clickup_kickoff' then
        if m.lifecycle <> 'active' or m.template <> 'client_kickoff' or not exists (
          select 1 from public.mc_assignments where mission_id = m.id and step_key = 'kickoff_receipt'
            and execution_mode = 'external_receipt' and status = 'ready'
        ) then
          raise exception 'Complete and accept the prerequisite mission handoffs first' using errcode = 'P0001';
        end if;
      elsif m.lifecycle <> 'active' then
        raise exception 'Complete and accept the prerequisite mission handoffs first' using errcode = 'P0001';
      end if;
    end if;

    if p_receipt is not null and (jsonb_typeof(p_receipt) <> 'object' or octet_length(p_receipt::text) > 8192) then
      raise exception 'Invalid receipt payload' using errcode = '22023';
    end if;

    case
      when p_command = 'approve' and a.status = 'pending' and a.expires_at > now() then
        next_state := 'dispatching';
        token := gen_random_uuid();
      when p_command in ('reject', 'revise') and a.status = 'pending' and length(btrim(note)) > 0 then
        next_state := case when p_command = 'reject' then 'rejected' else 'revision_requested' end;
      when p_command = 'expire' and a.status = 'pending' and a.expires_at <= now() then
        next_state := 'expired';
      when p_command = 'refused' and a.status in ('dispatching', 'needs_review') and a.consumed_at is not null then
        next_state := 'failed';
      when p_command = 'partial' and a.status in ('dispatching', 'needs_review') and a.consumed_at is not null
        and (p_task ~ '^[A-Za-z0-9_-]{1,64}$' or v_execution_id ~ '^[A-Za-z0-9_.:/-]{1,128}$' or p_receipt is not null) then
        next_state := 'needs_review';
      when p_command = 'uncertain' and a.status = 'dispatching' then
        next_state := 'needs_review';
      when p_command = 'absent' and a.status in ('dispatching', 'needs_review') and a.consumed_at is null
        and a.claimed_at < clock_timestamp() - interval '2 minutes' then
        next_state := 'failed';
      when p_command = 'verify' and a.status = 'verified'
        and (
          (p_task is not null and a.task_id = p_task)
          or (v_execution_id is not null and a.execution_id = v_execution_id)
          or (a.action_type <> 'clickup_kickoff' and p_receipt is not null and a.receipt = p_receipt)
        ) then
        return jsonb_build_object('status', 'verified', 'id', a.id, 'actionType', a.action_type, 'executionId', a.execution_id);
      when p_command = 'verify' and a.status in ('dispatching', 'needs_review') and a.consumed_at is not null
        and a.action_type = 'clickup_kickoff' and p_task ~ '^[A-Za-z0-9_-]{1,64}$' then
        perform public.mc_record_external_receipt(m.id, 'kickoff_receipt', 'ClickUp',
          'https://app.clickup.com/t/' || p_task, 'Verified the approved kickoff task and checklist in ClickUp.');
        next_state := 'verified';
      when p_command = 'verify' and a.status in ('dispatching', 'needs_review') and a.consumed_at is not null
        and a.action_type <> 'clickup_kickoff'
        and (v_execution_id is null or v_execution_id ~ '^[A-Za-z0-9_.:/-]{1,128}$')
        and (v_execution_id is not null or p_receipt is not null or p_task ~ '^[A-Za-z0-9_-]{1,64}$') then
        next_state := 'verified';
      else
        raise exception 'Decision conflicts with the current action state' using errcode = 'P0001';
    end case;

    update public.mc_actions
    set status = next_state,
      reason = nullif(note, ''),
      task_id = case when next_state = 'verified' or p_command = 'partial' then coalesce(p_task, task_id) else task_id end,
      execution_id = case when next_state = 'verified' or p_command = 'partial' then coalesce(v_execution_id, execution_id) else execution_id end,
      receipt = case when next_state = 'verified' or p_command = 'partial' then coalesce(p_receipt, receipt) else receipt end,
      claim_token = case when next_state = 'dispatching' then token when next_state = 'needs_review' then claim_token else null end,
      claimed_at = case when next_state = 'dispatching' then clock_timestamp() else claimed_at end,
      updated_at = clock_timestamp()
    where id = a.id
    returning * into a;
  end if;

  insert into public.mc_mission_events(mission_id, action, actor, note)
  values (
    m.id,
    'action_' || next_state,
    case when p_command in ('verify', 'uncertain', 'absent', 'expire') then 'Mission Control' else 'Owner' end,
    format('%s revision %s · %s%s',
      case a.action_type
        when 'clickup_kickoff' then 'ClickUp kickoff'
        when 'email_draft' then 'Email draft'
        when 'invoice_draft' then 'Invoice draft'
        when 'crm_update' then 'CRM update'
        when 'drive_artifact' then 'Drive artifact'
        when 'sheet_row' then 'Sheet row'
        when 'slack_brief' then 'Slack brief'
        when 'contract_send' then 'Contract send'
      end,
      a.revision,
      a.title,
      case when note <> '' then ' · ' || note else '' end)
  );

  return jsonb_build_object(
    'id', a.id,
    'status', next_state,
    'claimToken', token,
    'actionType', a.action_type,
    'executionId', a.execution_id
  );
end;
$$;

revoke all on function public.mc_action_decide(text, uuid, text, uuid, text, text[], text, text, text, text, jsonb, text, text, jsonb) from public, anon;
grant execute on function public.mc_action_decide(text, uuid, text, uuid, text, text[], text, text, text, text, jsonb, text, text, jsonb) to authenticated;

do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select conname from pg_catalog.pg_constraint
    where conrelid = 'public.mc_event_credentials'::regclass
      and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) like '%source%'
  loop
    execute pg_catalog.format('alter table public.mc_event_credentials drop constraint %I', v_constraint);
  end loop;

  for v_constraint in
    select conname from pg_catalog.pg_constraint
    where conrelid = 'public.mc_business_events'::regclass
      and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) like '%event_type%'
  loop
    execute pg_catalog.format('alter table public.mc_business_events drop constraint %I', v_constraint);
  end loop;
end
$$;

alter table public.mc_event_credentials
  add constraint mc_event_credentials_source_check
  check (source in ('crm', 'clickup', 'service', 'incident', 'billing', 'esign', 'onboarding'));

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
  end;
  if v_template_key is null then
    raise exception using errcode = '22023', message = 'Unsupported business event';
  end if;

  v_expected_source := case
    when v_type = 'contract.signed' then 'esign'
    else pg_catalog.split_part(v_type, '.', 1)
  end;

  if v_credential.source <> v_expected_source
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
    owner, engagement_id, request_id, template, title, objective, definition_of_done, source_context, priority
  ) values (
    p_owner, v_credential.engagement_id, v_event.id, v_template.key, v_title,
    v_template.objective, v_template.definition_of_done, v_context, v_priority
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
