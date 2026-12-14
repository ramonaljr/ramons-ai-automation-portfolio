-- Always-on build, phase 5: outbox and pacing. Rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_worker text := repeat('a', 64);
  v_outbox text := repeat('b', 64);
  v_incident text := repeat('c', 64);
  v_mission uuid;
  v_step uuid;
  v_action uuid;
  v_lease jsonb;
  v_attempt uuid;
  v_out jsonb;
  v_claim jsonb;
  v_ids uuid[];
  v_id uuid;
  v_hour integer := extract(hour from (clock_timestamp() at time zone 'UTC'))::integer;
  i integer;
begin
  if not has_function_privilege('anon', 'public.mc_outbox_claim(uuid,text,text)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_outbox_mark(uuid,text,uuid,uuid[],text,text)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_outbox(text,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_outbox_snapshot()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_outbox_mute(integer)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_outbox_cancel(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_outbox_enqueue(uuid,text,text,text,text,text,text,text,uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_outbox_enqueue(uuid,text,text,text,text,text,text,text,uuid,uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.mc_outbox', 'UPDATE') then
    raise exception 'Unexpected outbox privileges';
  end if;

  insert into auth.users (id) values (v_owner), (v_other);
  perform public.mc_agent_seed(v_owner);
  insert into public.mc_worker_keys (owner, key_digest) values (v_owner, sha256(convert_to(v_worker, 'UTF8')));
  insert into public.mc_event_credentials (owner, source, key_digest)
  values (v_owner, 'outbox', sha256(convert_to(v_outbox, 'UTF8'))), (v_owner, 'incident', sha256(convert_to(v_incident, 'UTF8')));

  -- The dispatcher needs an outbox key.
  begin
    perform public.mc_outbox_claim(v_owner, v_incident, 'urgent');
    raise exception 'An incident key claimed the outbox';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.mc_outbox_claim(v_owner, repeat('0', 64), 'urgent');
    raise exception 'An unknown key claimed the outbox';
  exception when sqlstate '28000' then null;
  end;
  begin
    perform public.mc_outbox_claim(v_other, v_outbox, 'urgent');
    raise exception 'A key claimed another owner''s outbox';
  exception when sqlstate '28000' then null;
  end;

  -- A worker step to notify from.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'lead_triage',
    'requestId', gen_random_uuid(), 'title', 'Lead triage · India', 'objective', 'Qualify India'));
  select id into strict v_mission from public.mc_missions where owner = v_owner and title = 'Lead triage · India';
  select id into strict v_step from public.mc_assignments where mission_id = v_mission;
  perform set_config('request.jwt.claim.sub', '', true);
  v_lease := public.mc_worker_lease(v_worker, '{"sales-revenue-ops":"ready"}', false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  perform public.mc_worker_record_run(v_worker, v_attempt, 'run_india');
  if not public.mc_worker_finish(v_worker, v_attempt, 'India qualified; outreach drafted.', null) then
    raise exception 'Finish refused';
  end if;

  -- Nothing is queued while the outbox is off.
  v_out := public.mc_worker_outbox(v_worker, v_attempt, '{"priority":"urgent","title":"India is hot","body":"Reply today."}');
  insert into public.mc_actions (mission_id, owner, revision, title, checklist, list_id, action_type)
  values (v_mission, v_owner, 1, 'Intro to India', array['Intro to India'], 'external', 'email_draft');
  if v_out ->> 'status' <> 'outbox_off' or exists (select 1 from public.mc_outbox where owner = v_owner) then
    raise exception 'Something was queued with the outbox off: %', v_out;
  end if;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_always_on_settings_save(jsonb_build_object('outboxEnabled', true, 'timezone', 'UTC',
    'urgentDailyCap', 2, 'digestTime', '23:59'));
  perform set_config('request.jwt.claim.sub', '', true);

  -- A notify block is queued once per attempt and day; a final step without one logs nothing to send.
  begin
    perform public.mc_worker_outbox(v_worker, v_attempt, '{"priority":"loud","title":"x"}');
    raise exception 'An unknown priority was accepted';
  exception when sqlstate '22023' then null;
  end;
  v_out := public.mc_worker_outbox(v_worker, v_attempt, '{"priority":"urgent","title":"India is hot","body":"Reply today."}');
  v_id := (v_out ->> 'outboxId')::uuid;
  v_out := public.mc_worker_outbox(v_worker, v_attempt, '{"priority":"urgent","title":"India is hot","body":"Reply today."}');
  if v_id is null or v_out ->> 'outboxId' <> v_id::text
    or (select count(*) from public.mc_outbox where owner = v_owner and dedupe_key = 'notify:' || v_attempt) <> 1
    or (select status from public.mc_outbox where id = v_id) <> 'queued' then
    raise exception 'The notification was not queued once: %', v_out;
  end if;
  v_out := public.mc_worker_outbox(v_worker, v_attempt, null);
  if v_out ->> 'status' <> 'nothing_to_send'
    or not exists (select 1 from public.mc_mission_events where assignment_id = v_step and action = 'nothing_to_send') then
    raise exception 'Nothing to send was not logged';
  end if;

  -- Low items are dashboard only and recorded as sent at once.
  v_id := public.mc_outbox_enqueue(v_owner, 'owner', 'slack', 'low', 'FYI only', null, 'low-1', 'hub', null, null);
  if (select status || '/' || channel from public.mc_outbox where id = v_id) <> 'sent/dashboard'
    or not exists (select 1 from public.mc_reported where owner = v_owner and fingerprint = 'low-1' and channel = 'dashboard') then
    raise exception 'A low item was not recorded as sent';
  end if;

  -- More urgent items: a routed n8n failure and two more.
  perform public.mc_inbox_ingest(v_owner, v_incident, '{"kind":"n8n.failed","eventId":"err-1","occurredAt":"2026-12-13T01:00:00Z","summary":"CRM sync failed","payload":{"workflowId":"WF-C","workflowName":"CRM sync"}}');
  perform public.mc_worker_process_inbox(v_worker, 10);
  if not exists (select 1 from public.mc_outbox where owner = v_owner and priority = 'urgent' and dedupe_key = 'n8n:workflow:WF-C'
      and title = 'Automation failed: CRM sync') then
    raise exception 'A routed failure was not queued as urgent';
  end if;
  perform public.mc_outbox_enqueue(v_owner, 'owner', 'slack', 'urgent', 'Urgent three', null, 'u-3', 'hub', null, null);

  -- Muted: nothing goes out.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  begin
    perform public.mc_outbox_mute(1441);
    raise exception 'A mute longer than a day was accepted';
  exception when sqlstate '22023' then null;
  end;
  if public.mc_outbox_mute(60) ->> 'mutedUntil' is null then
    raise exception 'Mute did not save';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  v_claim := public.mc_outbox_claim(v_owner, v_outbox, 'urgent');
  if v_claim ->> 'claimToken' is not null or jsonb_array_length(v_claim -> 'items') <> 0 then
    raise exception 'A muted outbox sent urgent items: %', v_claim;
  end if;

  -- Quiet hours around now: urgent items wait (still queued, not dropped).
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_outbox_mute(0);
  perform public.mc_always_on_settings_save(jsonb_build_object(
    'quietStart', lpad(v_hour::text, 2, '0') || ':00', 'quietEnd', lpad(((v_hour + 1) % 24)::text, 2, '0') || ':00'));
  perform set_config('request.jwt.claim.sub', '', true);
  v_claim := public.mc_outbox_claim(v_owner, v_outbox, 'urgent');
  if jsonb_array_length(v_claim -> 'items') <> 0
    or (select count(*) from public.mc_outbox where owner = v_owner and priority = 'urgent' and status = 'queued') <> 3 then
    raise exception 'Quiet hours did not hold urgent items: %', v_claim;
  end if;

  -- Outside quiet hours: two go out (the cap), the third is held for the digest.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_always_on_settings_save('{"quietStart":null,"quietEnd":null}');
  perform set_config('request.jwt.claim.sub', '', true);
  v_claim := public.mc_outbox_claim(v_owner, v_outbox, 'urgent');
  if jsonb_array_length(v_claim -> 'items') <> 2
    or (select count(*) from public.mc_outbox where owner = v_owner and priority = 'urgent' and status = 'held') <> 1 then
    raise exception 'The urgent cap was not respected: %', v_claim;
  end if;
  select array_agg((x ->> 'id')::uuid) into v_ids from jsonb_array_elements(v_claim -> 'items') x;
  begin
    perform public.mc_outbox_mark(v_owner, v_outbox, gen_random_uuid(), v_ids, 'sent', null);
    if exists (select 1 from public.mc_outbox where id = any (v_ids) and status = 'sent') then
      raise exception 'A wrong claim token marked items';
    end if;
  exception when sqlstate 'MC409' then null;
  end;
  v_out := public.mc_outbox_mark(v_owner, v_outbox, (v_claim ->> 'claimToken')::uuid, v_ids, 'sent', null);
  if (v_out ->> 'updated')::integer <> 2
    or (select count(*) from public.mc_reported r join public.mc_outbox o on o.dedupe_key = r.fingerprint
      where o.id = any (v_ids) and r.owner = v_owner and r.channel = 'slack') <> 2 then
    raise exception 'Sent items were not reported: %', v_out;
  end if;

  -- Over the cap, a new urgent item is held at once.
  perform public.mc_outbox_enqueue(v_owner, 'owner', 'slack', 'urgent', 'Urgent four', null, 'u-4', 'hub', null, null);
  v_claim := public.mc_outbox_claim(v_owner, v_outbox, 'urgent');
  if jsonb_array_length(v_claim -> 'items') <> 0
    or (select status from public.mc_outbox where owner = v_owner and dedupe_key = 'u-4') <> 'held' then
    raise exception 'An urgent item over the cap was not held';
  end if;

  -- Owner requests and approved email drafts are sources too.
  insert into public.mc_actions (mission_id, owner, revision, title, checklist, list_id, action_type, destination)
  values (v_mission, v_owner, 2, 'Follow-up to India', array['Follow-up to India'], 'external', 'email_draft', 'india@example.com')
  returning id into v_action;
  if not exists (select 1 from public.mc_outbox o join public.mc_owner_requests r on o.dedupe_key = 'request:' || r.id
      where r.action_id = v_action and o.priority = 'normal' and o.status = 'queued' and o.title like 'Approval needed: %') then
    raise exception 'A new owner request was not queued';
  end if;
  update public.mc_actions set status = 'dispatching', claim_token = gen_random_uuid(), claimed_at = clock_timestamp() where id = v_action;
  update public.mc_actions set status = 'verified', consumed_at = clock_timestamp() where id = v_action;
  if not exists (select 1 from public.mc_outbox where owner = v_owner and action_id = v_action and audience = 'client'
      and channel = 'email_draft' and status = 'sent') then
    raise exception 'The verified email draft was not recorded';
  end if;

  -- The digest goes once a day, after the digest time.
  v_claim := public.mc_outbox_claim(v_owner, v_outbox, 'digest');
  if jsonb_array_length(v_claim -> 'items') <> 0 then
    raise exception 'The digest went before its time';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_always_on_settings_save('{"digestTime":"00:00"}');
  perform set_config('request.jwt.claim.sub', '', true);
  v_claim := public.mc_outbox_claim(v_owner, v_outbox, 'digest');
  if jsonb_array_length(v_claim -> 'items') <> 3 then
    raise exception 'The digest did not take the held and normal items: %', v_claim;
  end if;
  select array_agg((x ->> 'id')::uuid) into v_ids from jsonb_array_elements(v_claim -> 'items') x;
  perform public.mc_outbox_mark(v_owner, v_outbox, (v_claim ->> 'claimToken')::uuid, v_ids, 'sent', null);
  if (select last_digest_on from public.mc_always_on_settings where owner = v_owner) <> (clock_timestamp() at time zone 'UTC')::date then
    raise exception 'The digest did not record its day';
  end if;
  perform public.mc_outbox_enqueue(v_owner, 'owner', 'slack', 'normal', 'Late normal', null, 'n-late', 'hub', null, null);
  v_claim := public.mc_outbox_claim(v_owner, v_outbox, 'digest');
  if jsonb_array_length(v_claim -> 'items') <> 0 then
    raise exception 'A second digest went out the same day';
  end if;

  -- Three failed deliveries fail the item and tell the inbox.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_always_on_settings_save('{"urgentDailyCap":50}');
  perform set_config('request.jwt.claim.sub', '', true);
  v_id := public.mc_outbox_enqueue(v_owner, 'owner', 'slack', 'urgent', 'Will fail', null, 'u-fail', 'hub', null, null);
  for i in 1..3 loop
    v_claim := public.mc_outbox_claim(v_owner, v_outbox, 'urgent');
    if not (v_claim -> 'items') @> jsonb_build_array(jsonb_build_object('id', v_id)) then
      raise exception 'Try % did not claim the failing item: %', i, v_claim;
    end if;
    perform public.mc_outbox_mark(v_owner, v_outbox, (v_claim ->> 'claimToken')::uuid, array[v_id], 'failed', 'Slack said no');
  end loop;
  if (select status || '/' || attempts from public.mc_outbox where id = v_id) <> 'failed/3'
    or not exists (select 1 from public.mc_inbox where owner = v_owner and source = 'n8n' and kind = 'n8n.failed'
      and session_key = 'workflow:outbox-dispatcher' and status = 'pending' and source_event_id = 'outbox:' || v_id) then
    raise exception 'The third failure did not fail the item and write to the inbox';
  end if;
  -- The worker routes that row like any n8n failure, though no intake key wrote it.
  perform public.mc_worker_process_inbox(v_worker, 10);
  if not exists (select 1 from public.mc_inbox i join public.mc_missions m on m.id = i.mission_id
      where i.owner = v_owner and i.source_event_id = 'outbox:' || v_id and i.status = 'done'
        and m.template = 'automation_recovery' and m.title = 'Automation recovery · Outbox dispatcher') then
    raise exception 'The dispatcher failure was not routed to a recovery mission';
  end if;

  -- Owner views are the owner's only.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  if jsonb_array_length(public.mc_outbox_snapshot() -> 'items') <> 0 then
    raise exception 'Another owner saw the outbox';
  end if;
  begin
    perform public.mc_outbox_cancel((select id from public.mc_outbox where owner = v_owner and dedupe_key = 'n-late'));
    raise exception 'Another owner canceled an outbox item';
  exception when sqlstate 'P0002' then null;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_out := public.mc_outbox_cancel((select id from public.mc_outbox where owner = v_owner and dedupe_key = 'n-late'));
  if v_out ->> 'status' <> 'canceled' then
    raise exception 'Cancel failed: %', v_out;
  end if;
  begin
    perform public.mc_outbox_cancel(v_id);
    raise exception 'A failed item was canceled';
  exception when sqlstate 'MC409' then null;
  end;
  v_out := public.mc_outbox_snapshot();
  if (v_out #>> '{today,failed}')::integer <> 1 or (v_out #>> '{week,sent}')::integer < 6
    or not (v_out #>> '{settings,outboxEnabled}')::boolean then
    raise exception 'Unexpected outbox snapshot: %', v_out;
  end if;
end;
$test$;

rollback;
