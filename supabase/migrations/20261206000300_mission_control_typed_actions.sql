-- Track 3: Typed external actions (clickup_kickoff, email_draft, invoice_draft, crm_update)
-- with backward-compatible mc_actions columns and mc_action_decide parameters.

alter table public.mc_actions
  add column action_type text not null default 'clickup_kickoff'
    check (action_type in ('clickup_kickoff', 'email_draft', 'invoice_draft', 'crm_update')),
  add column payload jsonb,
  add column destination text,
  add column execution_id text,
  add column receipt jsonb;

grant select (action_type, payload, destination, execution_id, receipt)
  on public.mc_actions to authenticated;

drop function public.mc_action_decide(text, uuid, text, uuid, text, text[], text, text, text);

create function public.mc_action_decide(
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
    if v_action_type not in ('clickup_kickoff', 'email_draft', 'invoice_draft', 'crm_update') then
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

      if coalesce(length(btrim(p_title)), 0) not between 1 and 180 or p_title ~ '[[:cntrl:]]'
        or (v_destination is not null and (length(v_destination) > 320 or v_destination ~ '[[:cntrl:]]'))
        or (p_payload is not null and (jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 8192))
        or (p_items is not null and (
          cardinality(p_items) not between 1 and 40
          or exists(select 1 from unnest(p_items) i where coalesce(length(btrim(i)), 0) not between 1 and 300 or i ~ '[[:cntrl:]]')
        ))
        or (p_list is not null and p_list !~ '^[0-9]{1,32}$')
      then
        raise exception 'Invalid action contents or destination' using errcode = '22023';
      end if;

      v_items := coalesce(p_items, array[btrim(p_title)]);
      v_list := coalesce(p_list, '0');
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
        and (p_task ~ '^[A-Za-z0-9_-]{1,64}$' or v_execution_id ~ '^[A-Za-z0-9_.:/-]{1,128}$') then
        next_state := 'needs_review';
      when p_command = 'uncertain' and a.status = 'dispatching' then
        next_state := 'needs_review';
      when p_command = 'absent' and a.status in ('dispatching', 'needs_review') and a.consumed_at is null
        and a.claimed_at < clock_timestamp() - interval '2 minutes' then
        next_state := 'failed';
      when p_command = 'verify' and a.status = 'verified'
        and ((p_task is not null and a.task_id = p_task) or (v_execution_id is not null and a.execution_id = v_execution_id)) then
        return jsonb_build_object('status', 'verified', 'id', a.id, 'actionType', a.action_type, 'executionId', a.execution_id);
      when p_command = 'verify' and a.status in ('dispatching', 'needs_review') and a.consumed_at is not null
        and a.action_type = 'clickup_kickoff' and p_task ~ '^[A-Za-z0-9_-]{1,64}$' then
        perform public.mc_record_external_receipt(m.id, 'kickoff_receipt', 'ClickUp',
          'https://app.clickup.com/t/' || p_task, 'Verified the approved kickoff task and checklist in ClickUp.');
        next_state := 'verified';
      when p_command = 'verify' and a.status in ('dispatching', 'needs_review') and a.consumed_at is not null
        and a.action_type <> 'clickup_kickoff'
        and (v_execution_id ~ '^[A-Za-z0-9_.:/-]{1,128}$' or p_task ~ '^[A-Za-z0-9_-]{1,64}$') then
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
