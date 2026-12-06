-- Run against a disposable database with all Mission Control migrations applied.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_engagement uuid := gen_random_uuid();
  v_action_key text := repeat('a', 64);
  v_billing_key text := repeat('1', 64);
  v_esign_key text := repeat('2', 64);
  v_onboarding_key text := repeat('3', 64);
  v_res jsonb;
  v_replay jsonb;
  v_mission_billing_ok uuid;
  v_mission_billing_fail uuid;
  v_mission_contract uuid;
  v_mission_onboarding uuid;
  v_action_id uuid;
  v_claim uuid;
  v_action_type text;
  v_mission_for_action uuid;
  v_exec_id text;
  v_receipt jsonb;
  v_row public.mc_actions%rowtype;
  v_event jsonb;
begin
  insert into auth.users(id) values (v_owner);
  insert into public.mc_kickoff_control_key(key_digest)
  values (sha256(convert_to(v_action_key, 'UTF8')))
  on conflict (singleton) do update set key_digest = excluded.key_digest;
  insert into public.engagements(id, owner, client, project)
  values (v_engagement, v_owner, 'Connector Client', 'Multi-App Rollout');

  insert into public.mc_event_credentials (owner, source, engagement_id, key_digest)
  values
    (v_owner, 'billing', v_engagement, sha256(convert_to(v_billing_key, 'UTF8'))),
    (v_owner, 'esign', v_engagement, sha256(convert_to(v_esign_key, 'UTF8'))),
    (v_owner, 'onboarding', v_engagement, sha256(convert_to(v_onboarding_key, 'UTF8')));

  -- 1. Ingest all 4 new inbound business event types + idempotent replay
  v_event := '{"type":"billing.payment_received","eventId":"bill/pay-001","occurredAt":"2026-12-06T09:00:00Z","summary":"Milestone 1 invoice paid in full.","references":["stripe/pi_001"]}'::jsonb;
  v_res := public.mc_ingest_business_event(v_owner, v_billing_key, v_event);
  v_mission_billing_ok := (v_res ->> 'missionId')::uuid;
  if v_mission_billing_ok is null or (v_res ->> 'duplicate')::boolean
    or not exists (
      select 1 from public.mc_missions
      where id = v_mission_billing_ok and template = 'milestone_billing' and priority = 'normal'
    ) then
    raise exception 'billing.payment_received did not spawn normal milestone_billing: %', v_res;
  end if;
  v_replay := public.mc_ingest_business_event(v_owner, v_billing_key, v_event);
  if (v_replay ->> 'missionId')::uuid is distinct from v_mission_billing_ok or not (v_replay ->> 'duplicate')::boolean then
    raise exception 'billing.payment_received replay was not idempotent: %', v_replay;
  end if;

  v_event := '{"type":"billing.payment_failed","eventId":"bill/fail-001","occurredAt":"2026-12-06T09:05:00Z","summary":"Milestone 2 card charge declined.","references":["stripe/pi_002"]}'::jsonb;
  v_res := public.mc_ingest_business_event(v_owner, v_billing_key, v_event);
  v_mission_billing_fail := (v_res ->> 'missionId')::uuid;
  if v_mission_billing_fail is null or (v_res ->> 'duplicate')::boolean
    or not exists (
      select 1 from public.mc_missions
      where id = v_mission_billing_fail and template = 'milestone_billing' and priority = 'high'
    ) then
    raise exception 'billing.payment_failed did not spawn high-priority milestone_billing: %', v_res;
  end if;
  v_replay := public.mc_ingest_business_event(v_owner, v_billing_key, v_event);
  if (v_replay ->> 'missionId')::uuid is distinct from v_mission_billing_fail or not (v_replay ->> 'duplicate')::boolean then
    raise exception 'billing.payment_failed replay was not idempotent: %', v_replay;
  end if;

  v_event := '{"type":"contract.signed","eventId":"esign/msa-001","occurredAt":"2026-12-06T09:10:00Z","summary":"Client countersigned the MSA and SOW.","references":["docusign/env-001"]}'::jsonb;
  v_res := public.mc_ingest_business_event(v_owner, v_esign_key, v_event);
  v_mission_contract := (v_res ->> 'missionId')::uuid;
  if v_mission_contract is null or (v_res ->> 'duplicate')::boolean
    or not exists (
      select 1 from public.mc_missions
      where id = v_mission_contract and template = 'client_kickoff' and priority = 'high'
    ) then
    raise exception 'contract.signed did not spawn high-priority client_kickoff: %', v_res;
  end if;
  v_replay := public.mc_ingest_business_event(v_owner, v_esign_key, v_event);
  if (v_replay ->> 'missionId')::uuid is distinct from v_mission_contract or not (v_replay ->> 'duplicate')::boolean then
    raise exception 'contract.signed replay was not idempotent: %', v_replay;
  end if;

  v_event := '{"type":"onboarding.form_submitted","eventId":"tally/onb-001","occurredAt":"2026-12-06T09:15:00Z","summary":"Client submitted brand assets and workspace access form.","references":["tally/sub-001"]}'::jsonb;
  v_res := public.mc_ingest_business_event(v_owner, v_onboarding_key, v_event);
  v_mission_onboarding := (v_res ->> 'missionId')::uuid;
  if v_mission_onboarding is null or (v_res ->> 'duplicate')::boolean
    or not exists (
      select 1 from public.mc_missions
      where id = v_mission_onboarding and template = 'client_kickoff'
        and priority = 'normal' and title like 'Onboarding intake · %'
    ) then
    raise exception 'onboarding.form_submitted did not spawn prefixed client_kickoff: %', v_res;
  end if;
  v_replay := public.mc_ingest_business_event(v_owner, v_onboarding_key, v_event);
  if (v_replay ->> 'missionId')::uuid is distinct from v_mission_onboarding or not (v_replay ->> 'duplicate')::boolean then
    raise exception 'onboarding.form_submitted replay was not idempotent: %', v_replay;
  end if;

  -- Mismatched source must still be rejected
  begin
    perform public.mc_ingest_business_event(v_owner, v_billing_key, v_event);
    raise exception 'Billing credential accepted an onboarding event';
  exception when insufficient_privilege then null;
  end;

  -- 2. Propose, approve, consume, and verify the 4 new typed external actions (no p_task, null p_list)
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  foreach v_action_type in array array['drive_artifact', 'sheet_row', 'slack_brief', 'contract_send'] loop
    v_mission_for_action := case v_action_type
      when 'drive_artifact' then v_mission_billing_ok
      when 'sheet_row' then v_mission_billing_fail
      when 'slack_brief' then v_mission_contract
      else v_mission_onboarding
    end;
    v_exec_id := 'exec_' || v_action_type || '_001';
    v_receipt := jsonb_build_object('connector', v_action_type, 'externalId', v_exec_id, 'ok', true);

    v_res := public.mc_action_decide(
      v_action_key,
      v_mission_for_action,
      'propose',
      null,
      'Execute ' || v_action_type,
      null,
      null,
      null,
      null,
      v_action_type,
      jsonb_build_object('kind', v_action_type, 'sample', true),
      'connector://target/' || v_action_type
    );
    v_action_id := (v_res ->> 'id')::uuid;
    if v_res ->> 'status' <> 'pending' or v_res ->> 'actionType' <> v_action_type then
      raise exception 'Expected pending % action, got %', v_action_type, v_res;
    end if;

    v_res := public.mc_action_decide(v_action_key, v_mission_for_action, 'approve', v_action_id);
    v_claim := (v_res ->> 'claimToken')::uuid;
    if v_res ->> 'status' <> 'dispatching' or v_claim is null then
      raise exception 'Expected dispatching % action with claimToken, got %', v_action_type, v_res;
    end if;

    if not public.mc_action_consume(
      v_action_key, v_owner, v_action_id, v_claim,
      'Execute ' || v_action_type, array['Execute ' || v_action_type], 'external'
    ) then
      raise exception 'Failed to consume % action with default external list_id', v_action_type;
    end if;

    v_res := public.mc_action_decide(
      v_action_key,
      v_mission_for_action,
      'verify',
      v_action_id,
      null, null, null, null, null,
      v_action_type, null, null,
      v_exec_id,
      v_receipt
    );
    if v_res ->> 'status' <> 'verified' or v_res ->> 'executionId' <> v_exec_id then
      raise exception 'Expected verified % action with executionId %, got %', v_action_type, v_exec_id, v_res;
    end if;

    -- Idempotent verify replay
    v_replay := public.mc_action_decide(
      v_action_key,
      v_mission_for_action,
      'verify',
      v_action_id,
      null, null, null, null, null,
      v_action_type, null, null,
      v_exec_id,
      v_receipt
    );
    if v_replay ->> 'status' <> 'verified' or v_replay ->> 'executionId' <> v_exec_id then
      raise exception 'Verify replay failed for %: %', v_action_type, v_replay;
    end if;

    select * into strict v_row from public.mc_actions where id = v_action_id;
    if v_row.list_id <> 'external' or v_row.task_id is not null
      or v_row.execution_id <> v_exec_id or v_row.receipt <> v_receipt then
      raise exception 'Stored % row mismatch: list_id=%, task_id=%, execution_id=%, receipt=%',
        v_action_type, v_row.list_id, v_row.task_id, v_row.execution_id, v_row.receipt;
    end if;
  end loop;
end;
$test$;

rollback;
