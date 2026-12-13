-- Always-on build, phase 1: the event inbox. Run after every Mission Control migration; rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_engagement uuid := gen_random_uuid();
  v_worker text := repeat('1', 64);
  v_incident text := repeat('2', 64);
  v_crm text := repeat('3', 64);
  v_support text := repeat('4', 64);
  v_clickup text := repeat('5', 64);
  v_fail jsonb := '{"kind":"n8n.failed","eventId":"err-1","occurredAt":"2026-12-13T01:00:00Z","summary":"Lead Finder failed at the HTTP node","payload":{"workflowId":"WF-A","executionId":"101","workflowName":"Lead Finder","node":"HTTP"}}';
  v_lead jsonb := '{"kind":"lead.received","eventId":"lead-1","occurredAt":"2026-12-13T01:00:00Z","summary":"Ana from Acme asked about automation","payload":{"leadId":"L-1","email":"ana@acme.example","company":"Acme","name":"Ana","channel":"website"}}';
  v_mail jsonb := '{"kind":"client_email.received","eventId":"mail-1","occurredAt":"2026-12-13T01:00:00Z","summary":"Client asks when the report is due","payload":{"messageId":"m-1","threadId":"t-1","from":"client@alpha.example","subject":"Report timing"}}';
  v_out jsonb;
  v_first jsonb;
  v_hub jsonb;
  v_lease jsonb;
  v_mission uuid;
  v_fail_mission uuid;
  v_row public.mc_inbox;
  v_count integer;
begin
  -- Privileges: intake and the worker for anon, owner views for authenticated, no direct table access.
  if not has_function_privilege('anon', 'public.mc_inbox_ingest(uuid,text,jsonb)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_process_inbox(text,integer)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_inbox_ingest(uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_inbox_snapshot(integer)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_inbox_submit_hub(text,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_inbox_route(uuid,uuid[],text,text,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_inbox_route(uuid,uuid[],text,text,uuid)', 'EXECUTE')
    or has_table_privilege('anon', 'public.mc_inbox', 'SELECT')
    or has_table_privilege('authenticated', 'public.mc_inbox', 'INSERT')
    or has_table_privilege('authenticated', 'public.mc_always_on_settings', 'UPDATE')
  then
    raise exception 'Unexpected inbox privileges';
  end if;

  insert into auth.users (id) values (v_owner), (v_other);
  perform public.mc_agent_seed(v_owner);
  insert into public.mc_worker_keys (owner, key_digest) values (v_owner, sha256(convert_to(v_worker, 'UTF8')));
  insert into public.engagements (id, owner, client, project) values (v_engagement, v_owner, 'Alpha client', 'Reports');
  insert into public.mc_event_credentials (owner, source, engagement_id, key_digest)
  select v_owner, c.source, c.engagement, sha256(convert_to(c.key, 'UTF8'))
  from (values ('incident', null::uuid, v_incident), ('crm', null::uuid, v_crm), ('support', v_engagement, v_support),
    ('clickup', null::uuid, v_clickup)) c(source, engagement, key);

  -- Credential and input checks.
  begin
    perform public.mc_inbox_ingest(v_owner, repeat('0', 64), v_fail);
    raise exception 'An unknown key was accepted';
  exception when sqlstate '28000' then null;
  end;
  begin
    perform public.mc_inbox_ingest(v_other, v_incident, v_fail);
    raise exception 'A key worked for another owner';
  exception when sqlstate '28000' then null;
  end;
  begin
    perform public.mc_inbox_ingest(v_owner, v_clickup, v_fail);
    raise exception 'A ClickUp key sent an n8n failure';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.mc_inbox_ingest(v_owner, v_incident, v_lead);
    raise exception 'An incident key sent a lead';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.mc_inbox_ingest(v_owner, v_incident, v_fail || '{"payload":{"executionId":"1"}}');
    raise exception 'A failure without a workflow was accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.mc_inbox_ingest(v_owner, v_incident, v_fail || '{"extra":true}');
    raise exception 'An unknown event key was accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.mc_inbox_ingest(v_owner, v_crm, v_lead || jsonb_build_object('summary', repeat('x', 1201)));
    raise exception 'An oversized summary was accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.mc_inbox_ingest(v_owner, v_crm, v_lead || '{"payload":{"company":"Acme"}}');
    raise exception 'A lead without email, domain or lead ID was accepted';
  exception when sqlstate '22023' then null;
  end;

  -- The same event twice is one row; changed facts are a conflict.
  v_first := public.mc_inbox_ingest(v_owner, v_incident, v_fail);
  v_out := public.mc_inbox_ingest(v_owner, v_incident, v_fail);
  if v_first ->> 'status' <> 'pending' or (v_first ->> 'duplicate')::boolean
    or not (v_out ->> 'duplicate')::boolean or v_out ->> 'inboxId' <> v_first ->> 'inboxId'
    or (select count(*) from public.mc_inbox where owner = v_owner) <> 1 then
    raise exception 'A replayed event was stored twice: % %', v_first, v_out;
  end if;
  begin
    perform public.mc_inbox_ingest(v_owner, v_incident, v_fail || '{"summary":"Different facts"}');
    raise exception 'A replay with different facts was accepted';
  exception when sqlstate 'MC409' then null;
  end;
  select * into strict v_row from public.mc_inbox where id = (v_first ->> 'inboxId')::uuid;
  if v_row.session_key <> 'workflow:WF-A' or v_row.source <> 'incident' or v_row.kind <> 'n8n.failed' then
    raise exception 'Unexpected failure row: %', to_jsonb(v_row);
  end if;

  perform public.mc_inbox_ingest(v_owner, v_crm, v_lead);
  perform public.mc_inbox_ingest(v_owner, v_support, v_mail);
  if (select session_key from public.mc_inbox where source = 'crm' and owner = v_owner) <> 'lead:acme.example'
    or (select session_key from public.mc_inbox where source = 'support' and owner = v_owner) <> 'engagement:' || v_engagement then
    raise exception 'Lead or email sessions are wrong';
  end if;

  -- Ask Hermes through the inbox needs the switch.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if (public.mc_always_on_settings() ->> 'inboxEnabled')::boolean
    or public.mc_always_on_settings() ->> 'digestTime' <> '20:30' then
    raise exception 'Unexpected default settings: %', public.mc_always_on_settings();
  end if;
  begin
    perform public.mc_inbox_submit_hub('What is on today?', 'answer');
    raise exception 'The hub queued a question with the inbox off';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.mc_always_on_settings_save('{"hubBatchSeconds":301}');
    raise exception 'An out-of-range batch window was saved';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.mc_always_on_settings_save('{"timezone":"Mars/Base"}');
    raise exception 'An unknown time zone was saved';
  exception when sqlstate '22023' then null;
  end;
  v_out := public.mc_always_on_settings_save('{"inboxEnabled":true,"hubBatchSeconds":0,"quietStart":"22:00","quietEnd":"07:00"}');
  if not (v_out ->> 'inboxEnabled')::boolean or (v_out ->> 'hubBatchSeconds')::integer <> 0
    or v_out ->> 'quietStart' <> '22:00' or (v_out ->> 'dedupHours')::integer <> 24 then
    raise exception 'Settings did not save: %', v_out;
  end if;
  begin
    perform public.mc_inbox_submit_hub(E'bad\u0001prompt', 'answer');
    raise exception 'A prompt with control characters was accepted';
  exception when sqlstate '22023' then null;
  end;
  v_hub := public.mc_inbox_submit_hub(E'What is on today?\nAnd anything overdue?', 'answer');
  perform set_config('request.jwt.claim.sub', '', true);

  -- A row that is not yet due waits.
  update public.mc_inbox set not_before = now() + interval '1 hour' where source = 'support' and owner = v_owner;

  -- A row that cannot be routed (no workflow ID; written directly) is retried, then failed.
  insert into public.mc_inbox (owner, source, source_event_id, kind, session_key, summary, payload)
  values (v_owner, 'n8n', 'broken-1', 'n8n.failed', 'workflow:broken', 'Broken row', '{}');

  begin
    perform public.mc_worker_process_inbox(repeat('0', 64), 10);
    raise exception 'A bad worker key processed the inbox';
  exception when sqlstate '28000' then null;
  end;

  v_out := public.mc_worker_process_inbox(v_worker, 10);
  if (v_out ->> 'processed')::integer <> 3 or jsonb_array_length(v_out -> 'missions') <> 3 then
    raise exception 'Unexpected first processing result: %', v_out;
  end if;
  if exists (select 1 from public.mc_inbox where owner = v_owner and source in ('hub', 'incident', 'crm')
      and (status <> 'done' or mission_id is null or batch_id is null))
    or (select status from public.mc_inbox where owner = v_owner and source = 'support') <> 'pending'
    or (select attempts from public.mc_inbox where owner = v_owner and source_event_id = 'broken-1') <> 1
    or (select status from public.mc_inbox where owner = v_owner and source_event_id = 'broken-1') <> 'pending' then
    raise exception 'Rows were not marked as expected';
  end if;
  if (select template from public.mc_missions m join public.mc_inbox i on i.mission_id = m.id where i.source = 'crm' and i.owner = v_owner) <> 'lead_triage'
    or (select template from public.mc_missions m join public.mc_inbox i on i.mission_id = m.id where i.source = 'incident' and i.owner = v_owner) <> 'automation_recovery' then
    raise exception 'Leads or failures used the wrong template';
  end if;

  -- The hub question became one direct-answer run that the dashboard recognises as a hub run.
  select i.mission_id into strict v_mission from public.mc_inbox i where i.id = (v_hub ->> 'inboxId')::uuid;
  if not exists (select 1 from public.mc_missions where id = v_mission and template = 'direct_answer'
      and source_context like 'Hub ask · %' and title = 'What is on today?' and objective like '%anything overdue?')
    or (select count(*) from public.mc_assignments where mission_id = v_mission) <> 1 then
    raise exception 'The hub question did not become a direct answer run';
  end if;

  -- Nash answers; the answer is accepted at once and the run is completed.
  v_lease := public.mc_worker_lease(v_worker, '{"nash":"ready"}', false);
  if v_lease ->> 'profile' <> 'nash' or v_lease ->> 'stepKey' <> 'answer' then
    raise exception 'The direct answer was not leased to Nash: %', v_lease;
  end if;
  perform public.mc_worker_record_run(v_worker, (v_lease ->> 'attemptId')::uuid, 'run_answer');
  if not public.mc_worker_finish(v_worker, (v_lease ->> 'attemptId')::uuid, '1. Two calls. 2. Nothing overdue.', null) then
    raise exception 'The answer was refused';
  end if;
  if exists (select 1 from public.mc_assignments where mission_id = v_mission and status <> 'accepted')
    or not exists (select 1 from public.mc_mission_events where mission_id = v_mission and action = 'answer_accepted') then
    raise exception 'The direct answer was not accepted automatically';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if (select m ->> 'status' from jsonb_array_elements(public.mc_missions_snapshot() -> 'missions') m
      where (m ->> 'id')::uuid = v_mission) <> 'completed' then
    raise exception 'The direct answer run did not complete';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- A repeat failure of the same workflow joins the open recovery mission.
  select i.mission_id into strict v_fail_mission from public.mc_inbox i where i.id = (v_first ->> 'inboxId')::uuid;
  perform public.mc_inbox_ingest(v_owner, v_incident,
    v_fail || '{"eventId":"err-2","payload":{"workflowId":"WF-A","executionId":"102","workflowName":"Lead Finder"}}');
  v_out := public.mc_worker_process_inbox(v_worker, 10);
  if (v_out ->> 'joined')::integer <> 1 or jsonb_array_length(v_out -> 'missions') <> 0
    or (select mission_id from public.mc_inbox where owner = v_owner and source_event_id = 'err-2') <> v_fail_mission
    or not exists (select 1 from public.mc_mission_events where mission_id = v_fail_mission and action = 'repeat_failure'
      and artifact ->> 'reference' = 'err-2')
    or (select source_context from public.mc_missions where id = v_fail_mission) not like '%execution 102%' then
    raise exception 'A repeat failure did not join its open mission: %', v_out;
  end if;

  -- The third failed attempt marks the broken row failed.
  if (select status from public.mc_inbox where owner = v_owner and source_event_id = 'broken-1') <> 'pending'
    or (select attempts from public.mc_inbox where owner = v_owner and source_event_id = 'broken-1') <> 2 then
    raise exception 'The broken row was not retried';
  end if;
  v_out := public.mc_worker_process_inbox(v_worker, 10);
  if (v_out ->> 'failed')::integer <> 1
    or (select status from public.mc_inbox where owner = v_owner and source_event_id = 'broken-1') <> 'failed' then
    raise exception 'The broken row was not failed after three tries: %', v_out;
  end if;

  -- The email becomes due: one client reply mission on the engagement.
  update public.mc_inbox set not_before = now() where source = 'support' and owner = v_owner;
  perform public.mc_worker_process_inbox(v_worker, 10);
  if not exists (select 1 from public.mc_missions m join public.mc_inbox i on i.mission_id = m.id
      where i.owner = v_owner and i.source = 'support' and m.template = 'client_reply' and m.engagement_id = v_engagement)
  then
    raise exception 'The client email did not become a client reply on its engagement';
  end if;

  -- Owner views are the owner's only.
  select * into strict v_row from public.mc_inbox where owner = v_owner and source_event_id = 'broken-1';
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.mc_inbox_item(v_row.id);
    raise exception 'Another owner read an inbox item';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    perform public.mc_inbox_retry(v_row.id);
    raise exception 'Another owner retried an inbox item';
  exception when sqlstate 'P0002' then null;
  end;
  if jsonb_array_length(public.mc_inbox_snapshot() -> 'items') <> 0 then
    raise exception 'Another owner saw inbox items';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.mc_inbox_snapshot();
    raise exception 'The snapshot worked without a session';
  exception when sqlstate '28000' then null;
  end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_out := public.mc_inbox_snapshot(50);
  if (v_out #>> '{counts,failed}')::integer <> 1 or (v_out #>> '{counts,done}')::integer <> 5
    or jsonb_array_length(v_out -> 'items') <> 6 or not (v_out #>> '{settings,inboxEnabled}')::boolean then
    raise exception 'Unexpected snapshot: %', v_out;
  end if;
  if public.mc_inbox_item((v_hub ->> 'inboxId')::uuid) ->> 'missionId' <> v_mission::text then
    raise exception 'The hub poll did not report the run';
  end if;
  v_out := public.mc_inbox_retry(v_row.id);
  if v_out ->> 'status' <> 'pending' or (select attempts from public.mc_inbox where id = v_row.id) <> 0 then
    raise exception 'Retry did not put the failed row back: %', v_out;
  end if;
  begin
    perform public.mc_inbox_retry((v_hub ->> 'inboxId')::uuid);
    raise exception 'A done row was retried';
  exception when sqlstate 'MC409' then null;
  end;

  -- Lead states for the pipeline page.
  v_out := public.mc_lead_states();
  if jsonb_array_length(v_out -> 'leads') <> 1 or v_out #>> '{leads,0,leadId}' <> 'L-1'
    or v_out #>> '{leads,0,state}' <> 'drafting' then
    raise exception 'Unexpected lead states: %', v_out;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- New Client Desk leads write an inbox row when the inbox is on (the table is faked here).
  create table public.cd_leads (
    id uuid primary key default gen_random_uuid(), owner uuid not null, lead_key text not null, name text not null,
    company text, email text, source text not null default 'manual', channel text, note text,
    is_sample boolean not null default false, received_at timestamptz not null default now()
  );
  create trigger mc_inbox_cd_lead after insert on public.cd_leads for each row
    when (not new.is_sample) execute function public.mc_inbox_on_cd_lead();
  insert into public.cd_leads (owner, lead_key, name, company, email, is_sample)
  values (v_owner, 'k1', 'Ben', 'Beta Co', 'ben@gmail.com', false), (v_owner, 'k2', 'Sample', null, null, true),
    (v_other, 'k3', 'Off', null, null, false);
  select count(*) into v_count from public.mc_inbox where source = 'lead';
  if v_count <> 1 or not exists (select 1 from public.mc_inbox where source = 'lead' and owner = v_owner
      and session_key = 'lead:ben@gmail.com' and payload ->> 'company' = 'Beta Co') then
    raise exception 'Client Desk leads did not reach the inbox as expected';
  end if;
end;
$test$;

rollback;
