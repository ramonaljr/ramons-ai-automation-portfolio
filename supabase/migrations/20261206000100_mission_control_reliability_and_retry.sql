-- Track 1: Mission Control reliability, retry transitions, categorized errors, and model telemetry.

-- 1. Update mc_mission_apply to support 'retry' on blocked worker assignments.
create or replace function public.mc_mission_apply(p_command jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_action text := p_command ->> 'action';
  v_mission public.mc_missions%rowtype;
  v_assignment public.mc_assignments%rowtype;
  v_template public.mc_mission_templates%rowtype;
  v_engagement uuid;
  v_title text := nullif(pg_catalog.btrim(p_command ->> 'title'), '');
  v_objective text := nullif(pg_catalog.btrim(p_command ->> 'objective'), '');
  v_definition text := nullif(pg_catalog.btrim(p_command ->> 'definitionOfDone'), '');
  v_source text := nullif(pg_catalog.btrim(p_command ->> 'sourceContext'), '');
  v_note text := nullif(pg_catalog.btrim(p_command ->> 'note'), '');
  v_artifact jsonb := p_command -> 'artifact';
  v_priority text := p_command ->> 'priority';
  v_due timestamptz;
  v_version integer;
  v_status text;
  v_lifecycle text;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if pg_catalog.jsonb_typeof(p_command) is distinct from 'object' or pg_catalog.pg_column_size(p_command) > 24576
    or pg_catalog.char_length(v_note) > 3000 or pg_catalog.char_length(v_title) > 200
    or pg_catalog.char_length(v_objective) > 3000 or pg_catalog.char_length(v_definition) > 3000
    or pg_catalog.char_length(v_source) > 3000
    or (v_priority is not null and v_priority not in ('low', 'normal', 'high', 'urgent')) then
    raise exception using errcode = '22023', message = 'Invalid mission command';
  end if;

  v_due := (p_command ->> 'dueAt')::timestamptz;
  if not pg_catalog.isfinite(v_due) then
    raise exception using errcode = '22023', message = 'Due date must be finite';
  end if;

  if v_action = 'create' then
    select * into v_template from public.mc_mission_templates where key = p_command ->> 'template';
    if not found or p_command ->> 'requestId' is null then
      raise exception using errcode = '22023', message = 'Template and request ID required';
    end if;

    v_engagement := (p_command ->> 'engagementId')::uuid;
    if v_engagement is not null then
      perform 1 from public.engagements where id = v_engagement and owner = v_owner for key share;
      if not found then
        raise exception using errcode = 'P0002', message = 'Engagement not found';
      end if;
    end if;

    insert into public.mc_missions (
      owner, engagement_id, request_id, template, title, objective, definition_of_done, source_context, priority, due_at
    )
    values (v_owner, v_engagement, (p_command ->> 'requestId')::uuid, v_template.key, coalesce(v_title, v_template.title),
      coalesce(v_objective, v_template.objective), coalesce(v_definition, v_template.definition_of_done),
      v_source, coalesce(v_priority, 'normal'), v_due)
    on conflict (owner, request_id) do nothing
    returning * into v_mission;

    if found then
      perform public.mc_seed_assignments(v_mission.id, v_template.steps);

      insert into public.mc_mission_events (mission_id, action, actor) values (v_mission.id, 'created', 'owner');
    end if;

    return public.mc_missions_snapshot();
  end if;

  v_version := (p_command ->> 'expectedVersion')::integer;
  if v_version is null or v_version < 1 then
    raise exception using errcode = '22023', message = 'Expected version is required';
  end if;

  select * into v_mission from public.mc_missions
  where id = (p_command ->> 'missionId')::uuid and owner = v_owner for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Mission not found';
  end if;

  if v_action in ('pause', 'resume', 'cancel', 'reopen', 'set_mission_due', 'set_priority') then
    if v_mission.version <> v_version then
      raise exception using errcode = 'MC409', message = 'Stale mission version';
    end if;

    v_lifecycle := case
      when v_action = 'pause' and v_mission.lifecycle = 'active' then 'paused'
      when v_action = 'resume' and v_mission.lifecycle = 'paused' then 'active'
      when v_action = 'cancel' and v_mission.lifecycle in ('active', 'paused') and v_note is not null then 'canceled'
      when v_action = 'reopen' and v_mission.lifecycle = 'canceled' and v_note is not null then 'active'
      when v_action in ('set_mission_due', 'set_priority') and v_mission.lifecycle <> 'canceled' then v_mission.lifecycle
    end;
    if v_lifecycle is null or (v_action = 'set_mission_due' and not (p_command ? 'dueAt'))
      or (v_action = 'set_priority' and v_priority is null) then
      raise exception using errcode = 'MC409', message = 'Invalid mission state change';
    end if;
    if v_action in ('pause', 'cancel') and not exists (
      select 1 from public.mc_assignments where mission_id = v_mission.id and status <> 'accepted'
    ) then
      raise exception using errcode = 'MC409', message = 'Mission is completed';
    end if;

    update public.mc_missions
    set lifecycle = v_lifecycle,
      due_at = case when v_action = 'set_mission_due' then v_due else due_at end,
      priority = case when v_action = 'set_priority' then v_priority else priority end,
      version = version + 1, updated_at = pg_catalog.now()
    where id = v_mission.id;

    insert into public.mc_mission_events (mission_id, action, actor, note)
    values (v_mission.id, v_action, 'owner', case
      when v_action = 'set_mission_due' then coalesce(v_due::text, 'Due date cleared')
      when v_action = 'set_priority' then v_priority
      else v_note
    end);

    return public.mc_missions_snapshot();
  end if;

  if v_mission.lifecycle <> 'active' then
    raise exception using errcode = 'MC409', message = 'Mission is inactive';
  end if;

  select * into v_assignment from public.mc_assignments
  where mission_id = v_mission.id and id = (p_command ->> 'assignmentId')::uuid for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Assignment not found';
  end if;
  if v_assignment.version <> v_version then
    raise exception using errcode = 'MC409', message = 'Stale assignment version';
  end if;

  if v_action = 'submit' then
    if pg_catalog.jsonb_typeof(v_artifact) is distinct from 'object' then
      raise exception using errcode = '22023', message = 'An artifact is required';
    end if;
    if v_artifact - array['kind', 'reference', 'summary'] <> '{}'::jsonb
      or pg_catalog.jsonb_typeof(v_artifact -> 'kind') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_artifact -> 'reference') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_artifact -> 'summary') is distinct from 'string'
      or v_artifact ->> 'kind' not in ('note', 'document', 'record', 'link')
      or pg_catalog.char_length(pg_catalog.btrim(v_artifact ->> 'reference')) not between 1 and 500
      or pg_catalog.char_length(pg_catalog.btrim(v_artifact ->> 'summary')) not between 1 and 3000
      or (v_artifact ->> 'kind' = 'link' and v_artifact ->> 'reference' !~ '^https://[^/@[:space:]]+([/?#][^[:space:]]*)?$')
    then
      raise exception using errcode = '22023', message = 'Invalid artifact';
    end if;
  end if;

  v_status := case
    when v_action = 'start' and v_assignment.execution_mode <> 'external_receipt'
      and v_assignment.status in ('ready', 'returned', 'blocked') then 'in_progress'
    when v_action = 'retry' and v_assignment.execution_mode = 'worker'
      and v_assignment.status = 'blocked' then 'ready'
    when v_action = 'submit' and v_assignment.execution_mode <> 'external_receipt'
      and v_assignment.status in ('ready', 'returned', 'in_progress') then 'submitted'
    when v_action = 'accept' and v_assignment.status = 'submitted' then 'accepted'
    when v_action = 'return' and v_assignment.status = 'submitted'
      and v_assignment.execution_mode <> 'external_receipt' and v_note is not null then 'returned'
    when v_action = 'block' and v_assignment.execution_mode <> 'external_receipt'
      and v_assignment.status in ('ready', 'in_progress', 'returned') and v_note is not null then 'blocked'
    when v_action = 'set_due' and v_assignment.status <> 'accepted' and p_command ? 'dueAt' then v_assignment.status
  end;
  if v_status is null then
    raise exception using errcode = 'MC409', message = 'Invalid assignment state change';
  end if;

  if v_action <> 'set_due' and exists (
    select 1 from public.mc_assignment_dependencies d
    join public.mc_assignments prerequisite on prerequisite.id = d.prerequisite_id
    where d.mission_id = v_mission.id and d.assignment_id = v_assignment.id and prerequisite.status <> 'accepted'
  ) then
    raise exception using errcode = 'MC409', message = 'Assignment prerequisites need acceptance';
  end if;

  update public.mc_assignments
  set status = v_status,
    artifact = case when v_action = 'submit' then v_artifact when v_action = 'return' then null else artifact end,
    due_at = case when v_action = 'set_due' then v_due else due_at end,
    version = version + 1, updated_at = pg_catalog.now()
  where id = v_assignment.id;

  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note, artifact)
  values (v_mission.id, v_assignment.id, v_action, 'owner',
    case when v_action = 'set_due' then coalesce(v_due::text, 'Due date cleared') else v_note end,
    case when v_action = 'submit' then v_artifact when v_action in ('accept', 'return') then v_assignment.artifact end);

  if v_action = 'accept' then
    perform public.mc_release_dependencies(v_mission.id, v_assignment.id);
  end if;

  update public.mc_missions set version = version + 1, updated_at = pg_catalog.now() where id = v_mission.id;

  return public.mc_missions_snapshot();
exception
  when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode = '22023', message = 'Invalid mission command value';
end;
$function$;

-- 2. Add error_code and model_served telemetry columns to public.mc_hermes_attempts.
alter table public.mc_hermes_attempts
  add column error_code text check (error_code in (
    'rate_limited', 'auth_error', 'provider_error', 'timeout',
    'admission', 'reporting', 'output', 'missing_evidence', 'execution'
  )),
  add column model_served text check (model_served is null or pg_catalog.char_length(model_served) <= 120);

-- 3. Update mc_worker_record_run to accept optional p_model while remaining backward compatible.
drop function public.mc_worker_record_run(text, uuid, text, jsonb);

create function public.mc_worker_record_run(
  p_key text,
  p_attempt uuid,
  p_run_id text,
  p_usage jsonb default null,
  p_model text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_owner uuid := public.mc_worker_owner(p_key);
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;
  if p_run_id is null or p_run_id !~ '^run_[A-Za-z0-9_-]{1,100}$' then return false; end if;
  if p_model is not null and p_model !~ '^[A-Za-z0-9_.:/-]{1,120}$' then return false; end if;

  if p_usage is not null then
    if jsonb_typeof(p_usage) <> 'object' or octet_length(p_usage::text) > 512 then return false; end if;
    if exists (
      select 1 from jsonb_each(p_usage) metric
      where metric.key not in ('input_tokens','output_tokens','total_tokens','cache_read_tokens','cache_write_tokens','cost_usd')
        or case when jsonb_typeof(metric.value) = 'number' then metric.value::numeric < 0 else true end
    ) then return false; end if;
  end if;

  update public.mc_hermes_attempts r
  set run_id = p_run_id, status = 'running', last_run_check_at = clock_timestamp(),
    usage = coalesce(p_usage, r.usage),
    model_served = coalesce(p_model, r.model_served)
  from public.mc_assignments a join public.mc_missions m on m.id = a.mission_id
  where r.id = p_attempt and r.assignment_id = a.id and m.owner = v_owner and
    m.lifecycle = 'active' and a.version = r.assignment_version and r.lease_until > clock_timestamp()
    and ((r.purpose = 'assignment' and a.status = 'in_progress') or (r.purpose = 'review' and a.status = 'submitted'))
    and (r.status = 'leased' or (r.status = 'running' and r.run_id = p_run_id));
  return found;
end;
$$;

revoke all on function public.mc_worker_record_run(text, uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.mc_worker_record_run(text, uuid, text, jsonb, text) to anon;

-- 4. Update mc_worker_finish to record categorized error_code and safe owner-facing notes.
drop function public.mc_worker_finish(text, uuid, text, text, text);

create function public.mc_worker_finish(
  p_key text,
  p_attempt uuid,
  p_output text,
  p_block_reason text,
  p_missing_evidence text default null,
  p_error_code text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_mission uuid;
  v_assignment public.mc_assignments;
  v_attempt public.mc_hermes_attempts;
  v_artifact jsonb;
  v_note text;
  v_error_code text;
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  if p_error_code is not null and p_error_code not in (
    'rate_limited', 'auth_error', 'provider_error', 'timeout',
    'admission', 'reporting', 'output', 'missing_evidence', 'execution'
  ) then
    return false;
  end if;

  select m.id into v_mission
  from public.mc_missions m join public.mc_assignments a on a.mission_id = m.id
  join public.mc_hermes_attempts r on r.assignment_id = a.id
  where m.owner = v_owner and r.id = p_attempt for update of m;
  if not found then return false; end if;

  select a.* into v_assignment from public.mc_assignments a join public.mc_hermes_attempts r on r.assignment_id = a.id
  where r.id = p_attempt for update of a;
  select * into v_attempt from public.mc_hermes_attempts where id = p_attempt for update;

  if v_attempt.purpose <> 'assignment' then return false; end if;

  -- Terminal receipts are idempotent. An outdated attempt never changes the assignment.
  if v_attempt.status = 'submitted' then return p_output is not null; end if;
  if v_attempt.status = 'blocked' then return p_output is null; end if;
  if exists (select 1 from public.mc_missions where id = v_mission and lifecycle <> 'active')
    or v_attempt.lease_until <= clock_timestamp() or v_assignment.version <> v_attempt.assignment_version
    or v_assignment.status <> 'in_progress' then return false; end if;

  if p_output is not null then
    if v_attempt.run_id is null or p_block_reason is not null or p_missing_evidence is not null or length(btrim(p_output)) not between 1 and 2000
      then return false; end if;
    v_artifact := jsonb_build_object('kind', 'note',
      'reference', 'Hermes run ' || v_attempt.run_id, 'summary', btrim(p_output));
    v_note := 'Hermes submitted an output for owner review.';
    v_error_code := null;
  else
    if p_block_reason = 'missing_evidence' and (
      v_attempt.run_id is null or p_missing_evidence is null or
      length(btrim(p_missing_evidence)) not between 5 and 400 or p_missing_evidence ~ '[[:cntrl:]]'
    ) then return false; end if;

    v_error_code := coalesce(
      p_error_code,
      case
        when p_block_reason in (
          'rate_limited', 'auth_error', 'provider_error', 'timeout',
          'admission', 'reporting', 'output', 'missing_evidence', 'execution'
        ) then p_block_reason
        else 'execution'
      end
    );

    v_note := case
      when p_block_reason = 'missing_evidence' then 'Missing evidence: ' || btrim(p_missing_evidence)
      when p_block_reason = 'rate_limited' or v_error_code = 'rate_limited' then 'Hermes provider rate limit reached.'
      when p_block_reason = 'auth_error' or v_error_code = 'auth_error' then 'Hermes provider authentication failed.'
      when p_block_reason = 'provider_error' or v_error_code = 'provider_error' then 'Hermes provider returned an upstream error.'
      when p_block_reason = 'admission' then 'Hermes admission could not be confirmed.'
      when p_block_reason = 'reporting' then 'Hermes run registration could not be confirmed.'
      when p_block_reason = 'timeout' then 'Hermes run exceeded the worker time limit.'
      when p_block_reason = 'output' then 'Hermes completed without a usable output.'
      else 'Hermes did not report a successful run.'
    end;
  end if;

  update public.mc_assignments set status = case when p_output is null then 'blocked' else 'submitted' end,
    version = version + 1, updated_at = clock_timestamp(), artifact = coalesce(v_artifact, artifact)
  where id = v_assignment.id;

  update public.mc_hermes_attempts
  set status = case when p_output is null then 'blocked' else 'submitted' end,
    finished_at = clock_timestamp(),
    error_code = v_error_code
  where id = p_attempt;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note, artifact)
  values (v_mission, v_assignment.id, case when p_output is null then 'hermes_blocked' else 'hermes_submitted' end,
    v_attempt.profile, v_note, v_artifact);

  update public.mc_missions set version = version + 1, updated_at = clock_timestamp() where id = v_mission;
  return true;
end;
$$;

revoke all on function public.mc_worker_finish(text, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.mc_worker_finish(text, uuid, text, text, text, text) to anon;

-- 5. Update mc_hermes_runtime_snapshot to include errorCode and modelServed on attempt JSON objects.
create or replace function public.mc_hermes_runtime_snapshot() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'dispatchPaused', k.dispatch_paused,
    'maxConcurrent', k.max_concurrent,
    'dailyTokenBudget', k.daily_token_budget,
    'dailyCostBudgetUsd', k.daily_cost_budget_usd,
    'lastPollAt', greatest(k.last_poll, (
      select max(r.last_run_check_at) from public.mc_hermes_attempts r
      join public.mc_assignments a on a.id = r.assignment_id
      join public.mc_missions m on m.id = a.mission_id
      where m.owner = k.owner
    )),
    'profiles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'profile', profile.name,
        'lastCheck', k.profile_status ->> profile.name,
        'active', coalesce((
          select jsonb_agg(jsonb_build_object(
            'missionId', m.id,
            'assignmentId', a.id,
            'purpose', r.purpose,
            'startedAt', r.started_at,
            'leaseUntil', r.lease_until,
            'runId', r.run_id,
            'status', r.status,
            'errorCode', r.error_code,
            'modelServed', r.model_served
          ) order by r.started_at desc)
          from public.mc_hermes_attempts r
          join public.mc_assignments a on a.id = r.assignment_id
          join public.mc_missions m on m.id = a.mission_id
          where m.owner = k.owner and r.profile = profile.name and r.status in ('leased', 'running')
            and r.lease_until > now() and r.assignment_version = a.version and m.lifecycle = 'active'
        ), '[]'::jsonb),
        'latest', (
          select jsonb_build_object(
            'missionId', m.id,
            'assignmentId', a.id,
            'purpose', r.purpose,
            'startedAt', r.started_at,
            'leaseUntil', r.lease_until,
            'runId', r.run_id,
            'finishedAt', r.finished_at,
            'usage', r.usage,
            'errorCode', r.error_code,
            'modelServed', r.model_served,
            'status', case
              when r.status in ('leased', 'running') and r.lease_until <= now() then 'expired'
              when r.status in ('leased', 'running') and r.assignment_version <> a.version then 'superseded'
              else r.status end
          )
          from public.mc_hermes_attempts r
          join public.mc_assignments a on a.id = r.assignment_id
          join public.mc_missions m on m.id = a.mission_id
          where m.owner = k.owner and r.profile = profile.name
          order by r.started_at desc limit 1
        )
      ) order by profile.name)
      from unnest(array['nash','miku','sales-revenue-ops','delivery-client-ops','finance-back-office',
      'marketing','qa','engineering-data','client-success','operations'])
        as profile(name)
    ), '[]'::jsonb)
  )
  from public.mc_worker_keys k where k.owner = auth.uid()
$$;

-- 6. Expose read-only dispatch settings to the trusted worker so maxConcurrent stays in sync.
create or replace function public.mc_worker_dispatch_settings(p_key text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  return (
    select jsonb_build_object(
      'maxConcurrent', k.max_concurrent,
      'dispatchPaused', k.dispatch_paused
    )
    from public.mc_worker_keys k
    where k.owner = v_owner
  );
end;
$$;

revoke all on function public.mc_worker_dispatch_settings(text) from public, anon, authenticated;
grant execute on function public.mc_worker_dispatch_settings(text) to anon;
