-- Always-on build, phase 2: dedup, batching and follow-up timers. Rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_worker text := repeat('6', 64);
  v_incident text := repeat('7', 64);
  v_fail jsonb := '{"kind":"n8n.failed","eventId":"err-1","occurredAt":"2026-12-13T01:00:00Z","summary":"Invoice sync failed","payload":{"workflowId":"WF-B","executionId":"7"}}';
  v_out jsonb;
  v_first jsonb;
  v_hub uuid[] := '{}';
  v_batch uuid;
  v_mission uuid;
  v_lease jsonb;
  v_attempt uuid;
  v_timer uuid;
  v_count integer;
begin
  if not has_function_privilege('anon', 'public.mc_worker_tick_timers(text)', 'EXECUTE')
    or not has_function_privilege('anon', 'public.mc_worker_follow_up(text,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_timers_snapshot()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_timer_cancel(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.mc_timers_adopt(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.mc_inbox_route_timer(uuid,uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.mc_timers', 'INSERT') then
    raise exception 'Unexpected timer privileges';
  end if;

  insert into auth.users (id) values (v_owner), (v_other);
  perform public.mc_agent_seed(v_owner);
  insert into public.mc_worker_keys (owner, key_digest) values (v_owner, sha256(convert_to(v_worker, 'UTF8')));
  insert into public.mc_event_credentials (owner, source, key_digest)
  values (v_owner, 'incident', sha256(convert_to(v_incident, 'UTF8')));

  -- Dedup: the same workflow and execution under a new event ID is skipped; a new execution is not.
  v_first := public.mc_inbox_ingest(v_owner, v_incident, v_fail);
  v_out := public.mc_inbox_ingest(v_owner, v_incident, v_fail || '{"eventId":"err-1b"}');
  if v_out ->> 'status' <> 'skipped' or v_out ->> 'duplicateOf' <> v_first ->> 'inboxId'
    or (v_out ->> 'duplicate')::boolean then
    raise exception 'A repeated failure was not skipped: %', v_out;
  end if;
  v_out := public.mc_inbox_ingest(v_owner, v_incident,
    v_fail || '{"eventId":"err-2","payload":{"workflowId":"WF-B","executionId":"8"}}');
  if v_out ->> 'status' <> 'pending' then
    raise exception 'A new execution was skipped: %', v_out;
  end if;

  -- Three hub questions inside the batch window become one run.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_always_on_settings_save('{"inboxEnabled":true}');
  v_hub := v_hub || (public.mc_inbox_submit_hub('First question?', 'answer') ->> 'inboxId')::uuid;
  v_hub := v_hub || (public.mc_inbox_submit_hub('Second question?', 'answer') ->> 'inboxId')::uuid;
  v_hub := v_hub || (public.mc_inbox_submit_hub('Third question?', 'answer') ->> 'inboxId')::uuid;
  perform set_config('request.jwt.claim.sub', '', true);
  if exists (select 1 from public.mc_inbox where id = any (v_hub) and not_before < received_at + interval '20 seconds') then
    raise exception 'Hub rows did not wait for the batch window';
  end if;

  v_out := public.mc_worker_process_inbox(v_worker, 10);
  if exists (select 1 from public.mc_inbox where id = any (v_hub) and status <> 'pending') then
    raise exception 'Hub rows were routed before the window closed';
  end if;
  if (select count(*) from public.mc_missions where owner = v_owner and template = 'automation_recovery') <> 1
    or (select count(distinct mission_id) from public.mc_inbox where owner = v_owner and kind = 'n8n.failed' and status = 'done') <> 1 then
    raise exception 'The two failures of one workflow were not one mission';
  end if;

  -- The window closes for the oldest row: the whole group goes as one batch.
  update public.mc_inbox set not_before = now() - interval '1 second' where id = v_hub[1];
  v_out := public.mc_worker_process_inbox(v_worker, 10);
  if jsonb_array_length(v_out -> 'missions') <> 1 or (v_out ->> 'processed')::integer <> 3 then
    raise exception 'Three hub questions did not become one run: %', v_out;
  end if;
  select batch_id, mission_id into v_batch, v_mission from public.mc_inbox where id = v_hub[1];
  if (select count(*) from public.mc_inbox where batch_id = v_batch) <> 3
    or (select count(distinct mission_id) from public.mc_inbox where id = any (v_hub)) <> 1
    or (select objective from public.mc_missions where id = v_mission) not like '1. First question?%3. Third question?' then
    raise exception 'The hub batch was not merged';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if (select (i ->> 'batchSize')::integer from jsonb_array_elements(public.mc_inbox_snapshot() -> 'items') i
      where (i ->> 'id')::uuid = v_hub[2]) <> 3 then
    raise exception 'The snapshot did not report the batch size';
  end if;

  -- A follow-up from a submitted draft.
  perform public.mc_mission_apply(jsonb_build_object('action', 'create', 'template', 'lead_triage',
    'requestId', gen_random_uuid(), 'title', 'Lead triage · Gamma', 'objective', 'Qualify Gamma'));
  select id into strict v_mission from public.mc_missions where owner = v_owner and title = 'Lead triage · Gamma';
  perform set_config('request.jwt.claim.sub', '', true);
  v_lease := public.mc_worker_lease(v_worker, '{"sales-revenue-ops":"ready"}', false);
  v_attempt := (v_lease ->> 'attemptId')::uuid;
  if v_lease ->> 'template' <> 'lead_triage' then
    raise exception 'The lead triage step was not leased: %', v_lease;
  end if;
  perform public.mc_worker_record_run(v_worker, v_attempt, 'run_gamma');
  if not public.mc_worker_finish(v_worker, v_attempt, 'Qualified. Draft outreach attached.', null) then
    raise exception 'Finish refused';
  end if;
  begin
    perform public.mc_worker_follow_up(v_worker, v_attempt, '{"inDays":15,"note":"Check if Gamma replied."}');
    raise exception 'A follow-up beyond 14 days was accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.mc_worker_follow_up(v_worker, v_attempt, '{"inDays":2,"note":"short"}');
    raise exception 'A too-short follow-up note was accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.mc_worker_follow_up(repeat('0', 64), v_attempt, '{"inDays":2,"note":"Check if Gamma replied."}');
    raise exception 'A bad key set a follow-up';
  exception when sqlstate '28000' then null;
  end;
  v_out := public.mc_worker_follow_up(v_worker, v_attempt, '{"inDays":2,"note":"Check if Gamma replied."}');
  v_timer := (v_out ->> 'timerId')::uuid;
  v_out := public.mc_worker_follow_up(v_worker, v_attempt, '{"inDays":2,"note":"Check if Gamma replied."}');
  if v_timer is null or v_out ->> 'timerId' <> v_timer::text
    or (select due_at from public.mc_timers where id = v_timer) < clock_timestamp() + interval '47 hours' then
    raise exception 'The follow-up was not stored once: %', v_out;
  end if;

  -- At most three waiting follow-ups per mission.
  insert into public.mc_timers (owner, kind, due_at, session_key, template, title, note, created_by, mission_id)
  select v_owner, 'follow_up', now() + interval '3 days', 'mission:' || v_mission, 'follow_up', 'Extra', 'Extra follow-up', 'agent', v_mission
  from generate_series(1, 2);
  update public.mc_timers set payload = '{}' where id = v_timer;
  begin
    perform public.mc_worker_follow_up(v_worker, v_attempt, '{"inDays":3,"note":"Check if Gamma replied."}');
    raise exception 'A fourth follow-up was accepted';
  exception when sqlstate 'MC409' then null;
  end;

  -- A due timer fires exactly once.
  update public.mc_timers set due_at = now() - interval '1 minute' where id = v_timer;
  v_count := public.mc_worker_tick_timers(v_worker);
  if v_count <> 1 then
    raise exception 'The due follow-up did not fire';
  end if;
  v_count := public.mc_worker_tick_timers(v_worker);
  if v_count <> 0
    or (select count(*) from public.mc_inbox where owner = v_owner and kind = 'timer.fired') <> 1
    or (select status from public.mc_timers where id = v_timer) <> 'fired'
    or (select fired_count from public.mc_timers where id = v_timer) <> 1 then
    raise exception 'The follow-up did not fire exactly once';
  end if;
  v_out := public.mc_worker_process_inbox(v_worker, 10);
  if not exists (select 1 from public.mc_missions m join public.mc_inbox i on i.mission_id = m.id
      where i.owner = v_owner and i.kind = 'timer.fired' and m.template = 'follow_up'
        and m.source_context like 'Follow-up note: Check if Gamma replied.%') then
    raise exception 'The fired follow-up did not start a follow_up mission: %', v_out;
  end if;

  -- Switching timers on copies schedules once and stops the old tick for this owner.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.mc_schedule_save('weekly_review', 7, now() - interval '1 hour', true);
  perform public.mc_always_on_settings_save('{"timersEnabled":true}');
  perform public.mc_always_on_settings_save('{"timersEnabled":false}');
  perform public.mc_always_on_settings_save('{"timersEnabled":true}');
  if (select count(*) from public.mc_timers where owner = v_owner and kind = 'schedule') <> 2
    or not exists (select 1 from public.mc_timers where owner = v_owner and template = 'weekly_review'
      and recurrence = 'weekly' and created_by = 'owner' and source_schedule_id is not null)
    or not exists (select 1 from public.mc_timers where owner = v_owner and template = 'memory_cleanup'
      and recurrence = 'weekly' and created_by = 'system' and due_at > now()
      and extract(dow from due_at at time zone 'Asia/Manila') = 0) then
    raise exception 'Schedules were not adopted exactly once';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  select count(*) into v_count from public.mc_missions where owner = v_owner;
  if public.mc_worker_tick_schedules(v_worker) <> 0 then
    raise exception 'The old schedule tick still ran for an owner on timers';
  end if;
  if (select count(*) from public.mc_missions where owner = v_owner) <> v_count then
    raise exception 'The old schedule tick still ran for an owner on timers';
  end if;
  v_count := public.mc_worker_tick_timers(v_worker);
  if v_count <> 1
    or (select due_at from public.mc_timers where owner = v_owner and template = 'weekly_review') <= clock_timestamp()
    or (select status from public.mc_timers where owner = v_owner and template = 'weekly_review') <> 'pending' then
    raise exception 'The schedule timer did not fire and move to its next time';
  end if;
  perform public.mc_worker_process_inbox(v_worker, 10);
  if not exists (select 1 from public.mc_missions m join public.mc_timers t on t.mission_id = m.id
      where t.owner = v_owner and t.template = 'weekly_review' and m.template = 'weekly_review') then
    raise exception 'The schedule timer did not start its mission';
  end if;

  -- Owner views are the owner's only; a canceled timer never fires.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  if jsonb_array_length(public.mc_timers_snapshot() -> 'timers') <> 0 then
    raise exception 'Another owner saw timers';
  end if;
  select id into strict v_timer from public.mc_timers where owner = v_owner and template = 'memory_cleanup';
  begin
    perform public.mc_timer_cancel(v_timer);
    raise exception 'Another owner canceled a timer';
  exception when sqlstate 'P0002' then null;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_out := public.mc_timer_cancel(v_timer);
  if v_out ->> 'status' <> 'canceled'
    or jsonb_array_length(public.mc_timers_snapshot() -> 'timers') <> 5 then
    raise exception 'Cancel or snapshot failed: %', public.mc_timers_snapshot();
  end if;
  begin
    perform public.mc_timer_cancel((select id from public.mc_timers where owner = v_owner and status = 'fired' limit 1));
    raise exception 'A fired timer was canceled';
  exception when sqlstate 'MC409' then null;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  update public.mc_timers set due_at = now() - interval '1 minute' where id = v_timer;
  if public.mc_worker_tick_timers(v_worker) <> 0 then
    raise exception 'A canceled timer fired';
  end if;
end;
$test$;

rollback;
