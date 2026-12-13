-- Repeat failures of one n8n workflow join its open recovery mission (audit 2026-12-13, P1.2).
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_key text := repeat('9', 64);
  v_event jsonb := '{"type":"incident.workflow_failed","eventId":"n8n-err:1","occurredAt":"2026-12-12T12:00:00Z","summary":"Workflow failed: Lead Finder","references":["n8n-exec:1","n8n-wf:WF-A"]}';
  v_first jsonb;
  v_second jsonb;
  v_other jsonb;
  v_after_cancel jsonb;
  v_missions int;
begin
  insert into auth.users (id) values (v_owner);
  insert into public.mc_event_credentials (owner, source, engagement_id, key_digest)
  values (v_owner, 'incident', null, sha256(convert_to(v_key, 'UTF8')));

  v_first := public.mc_ingest_business_event(v_owner, v_key, v_event);
  v_second := public.mc_ingest_business_event(v_owner, v_key, v_event
    || '{"eventId":"n8n-err:2","references":["n8n-exec:2","n8n-wf:WF-A"]}');

  if v_second ->> 'missionId' <> v_first ->> 'missionId' or (v_second ->> 'merged')::boolean is not true then
    raise exception 'A repeat failure of the same workflow opened a new mission';
  end if;
  if not exists (select 1 from public.mc_mission_events
    where mission_id = (v_first ->> 'missionId')::uuid and action = 'repeat_failure' and artifact ->> 'reference' = 'n8n-err:2') then
    raise exception 'The repeat failure was not logged on the open mission';
  end if;

  -- Replaying the merged event reports the mission it joined.
  if public.mc_ingest_business_event(v_owner, v_key, v_event
    || '{"eventId":"n8n-err:2","references":["n8n-exec:2","n8n-wf:WF-A"]}') ->> 'missionId' <> v_first ->> 'missionId' then
    raise exception 'A replayed repeat failure lost its mission';
  end if;

  v_other := public.mc_ingest_business_event(v_owner, v_key, v_event
    || '{"eventId":"n8n-err:3","references":["n8n-exec:3","n8n-wf:WF-B"]}');
  if v_other ->> 'missionId' = v_first ->> 'missionId' then
    raise exception 'A different workflow joined another workflow''s mission';
  end if;

  update public.mc_missions set lifecycle = 'canceled' where id = (v_first ->> 'missionId')::uuid;
  v_after_cancel := public.mc_ingest_business_event(v_owner, v_key, v_event
    || '{"eventId":"n8n-err:4","references":["n8n-exec:4","n8n-wf:WF-A"]}');
  if v_after_cancel ->> 'missionId' = v_first ->> 'missionId' or v_after_cancel ? 'merged' then
    raise exception 'A failure joined a canceled mission';
  end if;

  select count(*) into v_missions from public.mc_missions where owner = v_owner;
  if v_missions <> 3 then
    raise exception 'Expected 3 recovery missions, found %', v_missions;
  end if;
end;
$test$;

rollback;
