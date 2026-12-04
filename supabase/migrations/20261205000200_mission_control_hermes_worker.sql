-- The worker can lease eligible assignments and report outcomes for its own
-- attempts. Its credential grants neither owner actions nor Supabase access.
create table public.mc_worker_keys (
  owner uuid primary key references auth.users(id) on delete cascade,
  key_digest bytea not null unique check (octet_length(key_digest) = 32),
  last_poll timestamptz,
  profile_status jsonb not null default '{}'::jsonb,
  dispatch_paused boolean not null default false,
  max_concurrent integer not null default 2 check (max_concurrent between 1 and 5),
  daily_token_budget bigint check (daily_token_budget > 0),
  daily_cost_budget_usd numeric check (daily_cost_budget_usd > 0)
);

create table public.mc_hermes_attempts (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.mc_assignments(id) on delete cascade,
  assignment_version integer not null,
  purpose text not null default 'assignment' check (purpose in ('assignment', 'review')),
  profile text not null,
  lease_until timestamptz not null,
  status text not null check (status in ('leased', 'running', 'submitted', 'blocked', 'expired')),
  run_id text,
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  last_run_check_at timestamptz,
  usage jsonb,
  unique (assignment_id, assignment_version, purpose)
);

alter table public.mc_worker_keys enable row level security;
alter table public.mc_hermes_attempts enable row level security;
revoke all on public.mc_worker_keys, public.mc_hermes_attempts from anon, authenticated;

create function public.mc_worker_owner(p_key text) returns uuid
language sql stable security definer set search_path = ''
as $$
  select owner from public.mc_worker_keys
  where p_key ~ '^[a-f0-9]{64}$' and key_digest = sha256(convert_to(p_key, 'UTF8'))
$$;

create function public.mc_worker_context(p_mission public.mc_missions) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_context jsonb := '{}'::jsonb;
  v_work jsonb;
begin
  if to_regprocedure('public.mc_worker_continuity(uuid)') is not null then
    v_context := coalesce(public.mc_worker_continuity(p_mission.id), '{}'::jsonb);
  end if;

  if p_mission.template in ('founder_brief', 'weekly_review') then
    select coalesce(jsonb_agg(to_jsonb(work)), '[]'::jsonb) into v_work from (
      select m.id, m.title, m.due_at,
        count(*) filter (where a.status = 'blocked') as blockers,
        count(*) filter (where a.status = 'submitted') as awaiting_review,
        count(*) filter (where a.status = 'accepted') as accepted_assignments
      from public.mc_missions m
      join public.mc_assignments a on a.mission_id = m.id
      where m.owner = p_mission.owner and m.id <> p_mission.id and m.lifecycle = 'active'
        and (p_mission.engagement_id is null or m.engagement_id = p_mission.engagement_id)
      group by m.id
      order by m.due_at nulls last, m.updated_at desc
      limit 12
    ) work;
    v_context := v_context || jsonb_build_object('missionFacts', v_work);
  end if;
  return v_context;
end;
$$;

revoke all on function public.mc_worker_context(public.mc_missions) from public, anon, authenticated;

-- Only allowlisted internal evidence reviews and acknowledgements of a
-- recorded ClickUp receipt can advance work. Dispatch authority stays separate.
create function public.mc_worker_reviewer(p_assignment uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when m.template = 'lead_review' and a.step_key = 'qualification' and a.assignee = 'sales-revenue-ops'
      and count(b.id) = 1 and bool_and(b.assignee = 'nash' and b.execution_mode = 'worker') then 'nash'
    when m.template in ('founder_brief', 'weekly_review') and a.step_key = 'gather' and a.assignee = 'nash'
      and count(b.id) = 1 and bool_and(b.assignee = 'miku' and b.execution_mode = 'worker') then 'miku'
    when m.template = 'client_kickoff' and a.step_key = 'scope' and a.assignee = 'sales-revenue-ops'
      and count(b.id) = 2 and count(*) filter (where b.step_key = 'checklist' and b.assignee = 'delivery-client-ops') = 1
      and count(*) filter (where b.step_key = 'billing' and b.assignee = 'finance-back-office') = 1
      and bool_and(b.execution_mode = 'worker') then 'nash'
    when m.template = 'client_kickoff' and a.step_key in ('checklist','billing')
      and ((a.step_key = 'checklist' and a.assignee = 'delivery-client-ops') or
        (a.step_key = 'billing' and a.assignee = 'finance-back-office'))
      and count(b.id) = 1 and bool_and(b.step_key = 'kickoff_receipt' and b.execution_mode = 'external_receipt')
      then 'nash'
    when m.template = 'client_kickoff' and a.step_key = 'kickoff_receipt' and a.execution_mode = 'external_receipt'
      and a.artifact ->> 'kind' = 'receipt'
      and a.artifact ->> 'reference' ~ '^https://app[.]clickup[.]com/t/[A-Za-z0-9_-]{1,64}$'
      and count(b.id) = 1 and bool_and(b.step_key = 'handoff' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'client_kickoff' and a.step_key = 'handoff' and a.assignee = 'nash' and count(b.id) = 0
      and exists (
        select 1 from public.mc_assignment_dependencies rd
        join public.mc_assignments receipt on receipt.id = rd.prerequisite_id
        where rd.assignment_id = a.id and receipt.step_key = 'kickoff_receipt' and receipt.status = 'accepted'
          and receipt.execution_mode = 'external_receipt' and receipt.artifact ->> 'kind' = 'receipt'
          and receipt.artifact ->> 'reference' ~ '^https://app[.]clickup[.]com/t/[A-Za-z0-9_-]{1,64}$'
          and strpos(a.artifact ->> 'summary', receipt.artifact ->> 'reference') > 0
      ) then 'miku'
  end
  from public.mc_assignments a
  join public.mc_missions m on m.id = a.mission_id
  left join public.mc_assignment_dependencies d on d.prerequisite_id = a.id
  left join public.mc_assignments b on b.id = d.assignment_id
  where a.id = p_assignment and a.status = 'submitted' and a.artifact is not null
    and (a.execution_mode = 'worker' or (m.template = 'client_kickoff' and
      a.step_key = 'kickoff_receipt' and a.execution_mode = 'external_receipt'))
  group by a.id, m.id
  having count(b.id) = 0 or bool_and(b.status = 'waiting')
$$;

create function public.mc_worker_lease_review(p_owner uuid, p_profile_status jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_mission public.mc_missions;
  v_assignment public.mc_assignments;
  v_attempt public.mc_hermes_attempts;
  v_evidence jsonb;
  v_receiver text;
begin
  -- Called only under the worker owner lock. Lock the mission before its assignment.
  select m.* into v_mission
  from public.mc_missions m where m.owner = p_owner and m.lifecycle = 'active' and exists (
    select 1 from public.mc_assignments a
    cross join lateral (select public.mc_worker_reviewer(a.id) as profile) reviewer
    where a.mission_id = m.id and p_profile_status ->> reviewer.profile = 'ready'
      and not exists (
        select 1 from public.mc_hermes_attempts r
        where r.assignment_id = a.id and r.assignment_version = a.version and r.purpose = 'review'
      )
      and not exists (
        select 1 from public.mc_hermes_attempts r join public.mc_assignments a2 on a2.id = r.assignment_id
        join public.mc_missions m2 on m2.id = a2.mission_id
        where m2.owner = p_owner and r.profile = reviewer.profile and r.status in ('leased', 'running')
      )
  ) order by m.updated_at, m.id limit 1 for update of m skip locked;
  if not found then return null; end if;

  select a.* into v_assignment
  from public.mc_assignments a
  cross join lateral (select public.mc_worker_reviewer(a.id) as profile) reviewer
  where a.mission_id = v_mission.id and p_profile_status ->> reviewer.profile = 'ready'
    and not exists (
      select 1 from public.mc_hermes_attempts r
      where r.assignment_id = a.id and r.assignment_version = a.version and r.purpose = 'review'
    )
    and not exists (
      select 1 from public.mc_hermes_attempts r join public.mc_assignments a2 on a2.id = r.assignment_id
      join public.mc_missions m2 on m2.id = a2.mission_id
      where m2.owner = p_owner and r.profile = reviewer.profile and r.status in ('leased', 'running')
    )
  order by a.position limit 1 for update of a;
  if not found then return null; end if;

  v_receiver := public.mc_worker_reviewer(v_assignment.id);
  if v_receiver is null or v_receiver = v_assignment.assignee then return null; end if;

  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status, purpose)
  values (v_assignment.id, v_assignment.version, v_receiver,
    clock_timestamp() + interval '5 minutes', 'leased', 'review') returning * into v_attempt;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_assignment.id, 'hermes_review_leased', v_receiver,
    'The receiving profile reserved this internal handoff for independent review.');

  select coalesce(jsonb_agg(jsonb_build_object('title', parent.title, 'artifact', parent.artifact)), '[]'::jsonb)
  into v_evidence from public.mc_assignment_dependencies d
  join public.mc_assignments parent on parent.id = d.prerequisite_id
  where d.assignment_id = v_assignment.id and parent.status = 'accepted';

  return jsonb_build_object('attemptId', v_attempt.id, 'profile', v_receiver, 'purpose','review',
    'missionTitle', v_mission.title, 'objective', v_mission.objective, 'definitionOfDone', v_mission.definition_of_done,
    'template', v_mission.template, 'stepKey', v_assignment.step_key,
    'sourceContext', v_mission.source_context, 'operatingContext', public.mc_worker_context(v_mission),
    'title', v_assignment.title, 'instructions', v_assignment.instructions,
    'prerequisites', v_evidence, 'priorArtifact', v_assignment.artifact);
end;
$$;

revoke all on function public.mc_worker_reviewer(uuid) from public, anon, authenticated;
revoke all on function public.mc_worker_lease_review(uuid, jsonb) from public, anon, authenticated;

create function public.mc_worker_lease(p_key text, p_profile_status jsonb, p_allow_reviews boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_mission public.mc_missions;
  v_assignment public.mc_assignments;
  v_attempt public.mc_hermes_attempts;
  v_evidence jsonb;
  v_limits public.mc_worker_keys;
  v_dispatch_count bigint;
  v_tokens numeric;
  v_cost numeric;
  v_token_missing boolean;
  v_cost_missing boolean;
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  -- Keep claims serial for this owner. Owner writes lock mission then assignment.
  if p_profile_status is null or jsonb_typeof(p_profile_status) <> 'object'
    or octet_length(p_profile_status::text) > 1024 then
    raise exception 'Invalid profile diagnostics' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_each_text(p_profile_status) diagnostic
    where diagnostic.key not in ('nash','miku','sales-revenue-ops','delivery-client-ops','finance-back-office',
      'marketing','qa','engineering-data','client-success','operations')
      or diagnostic.value is null or diagnostic.value not in ('ready','unavailable','tools_enabled')
  ) then raise exception 'Invalid profile diagnostics' using errcode = '22023'; end if;
  update public.mc_worker_keys set last_poll = clock_timestamp(), profile_status = p_profile_status
  where owner = v_owner and key_digest = sha256(convert_to(p_key, 'UTF8'))
  returning * into v_limits;
  if not found then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  -- Expired executions are reconciled explicitly. Their output cannot overwrite
  -- later human changes or be replayed automatically.
  for v_mission in
    select m.* from public.mc_missions m where m.owner = v_owner and exists (
      select 1 from public.mc_assignments a
      join public.mc_hermes_attempts r on r.assignment_id = a.id
      where a.mission_id = m.id and r.status in ('leased', 'running') and r.lease_until <= clock_timestamp()
    ) order by m.id limit 20 for update of m skip locked
  loop
    for v_attempt in
      select r.* from public.mc_hermes_attempts r join public.mc_assignments a on a.id = r.assignment_id
      where a.mission_id = v_mission.id and r.status in ('leased', 'running') and r.lease_until <= clock_timestamp()
    loop
      update public.mc_assignments
      set status = 'blocked', version = version + 1, updated_at = clock_timestamp()
      where id = v_attempt.assignment_id and v_attempt.purpose = 'assignment' and version = v_attempt.assignment_version and status = 'in_progress';

      update public.mc_hermes_attempts set status = 'expired', finished_at = clock_timestamp()
      where id = v_attempt.id;

      insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
      values (v_mission.id, v_attempt.assignment_id, 'hermes_expired', v_attempt.profile,
        case when v_attempt.purpose = 'review' then 'Hermes review expired. Owner review is available.'
        else 'Hermes lease expired. Review the assignment before resuming or submitting evidence.' end);
    end loop;
    update public.mc_missions set version = version + 1, updated_at = clock_timestamp() where id = v_mission.id;
  end loop;

  if v_limits.dispatch_paused then return null; end if;

  select count(*) filter (where r.status in ('leased','running')),
    sum(coalesce((r.usage ->> 'total_tokens')::numeric,
      (r.usage ->> 'input_tokens')::numeric + (r.usage ->> 'output_tokens')::numeric)),
    sum((r.usage ->> 'cost_usd')::numeric),
    bool_or((r.run_id is not null or r.status = 'expired') and r.status not in ('leased','running') and coalesce(
      r.usage ->> 'total_tokens', (r.usage ->> 'input_tokens') || (r.usage ->> 'output_tokens')) is null),
    bool_or((r.run_id is not null or r.status = 'expired') and r.status not in ('leased','running') and r.usage ->> 'cost_usd' is null)
  into v_dispatch_count, v_tokens, v_cost, v_token_missing, v_cost_missing
  from public.mc_hermes_attempts r join public.mc_assignments a on a.id = r.assignment_id
  join public.mc_missions m on m.id = a.mission_id
  where m.owner = v_owner and (
    r.status in ('leased','running') or
    coalesce(r.finished_at, r.started_at) >= date_trunc('day', now(), 'UTC')
  );
  if v_dispatch_count >= v_limits.max_concurrent then return null; end if;
  if v_limits.daily_token_budget is not null and
    (v_dispatch_count > 0 or coalesce(v_token_missing, false) or coalesce(v_tokens, 0) >= v_limits.daily_token_budget)
    then return null; end if;
  if v_limits.daily_cost_budget_usd is not null and
    (v_dispatch_count > 0 or coalesce(v_cost_missing, false) or coalesce(v_cost, 0) >= v_limits.daily_cost_budget_usd)
    then return null; end if;

  if p_allow_reviews is true then
    v_evidence := public.mc_worker_lease_review(v_owner, p_profile_status);
    if v_evidence is not null then return v_evidence; end if;
  end if;

  select m.* into v_mission from public.mc_missions m where m.owner = v_owner and m.lifecycle = 'active' and exists (
    select 1 from public.mc_assignments a
    where a.mission_id = m.id and a.execution_mode = 'worker' and a.status in ('ready', 'returned')
      and a.assignee in ('nash','miku','sales-revenue-ops','delivery-client-ops','finance-back-office',
      'marketing','qa','engineering-data','client-success','operations')
      and p_profile_status ->> a.assignee = 'ready'
      and not exists (
        select 1 from public.mc_assignment_dependencies d
        join public.mc_assignments parent on parent.id = d.prerequisite_id
        where d.assignment_id = a.id and parent.status <> 'accepted'
      )
      and not exists (
        select 1 from public.mc_hermes_attempts r
        join public.mc_assignments a2 on a2.id = r.assignment_id
        join public.mc_missions m2 on m2.id = a2.mission_id
        where m2.owner = v_owner and r.profile = a.assignee and r.status in ('leased', 'running')
      )
  ) order by case m.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
    m.due_at nulls last, m.created_at, m.id limit 1 for update of m skip locked;
  if not found then return null; end if;

  select a.* into v_assignment from public.mc_assignments a
  where a.mission_id = v_mission.id and a.execution_mode = 'worker' and a.status in ('ready', 'returned')
    and a.assignee in ('nash','miku','sales-revenue-ops','delivery-client-ops','finance-back-office',
      'marketing','qa','engineering-data','client-success','operations')
      and p_profile_status ->> a.assignee = 'ready'
    and not exists (
      select 1 from public.mc_assignment_dependencies d
      join public.mc_assignments parent on parent.id = d.prerequisite_id
      where d.assignment_id = a.id and parent.status <> 'accepted'
    )
    and not exists (
      select 1 from public.mc_hermes_attempts r
      join public.mc_assignments a2 on a2.id = r.assignment_id
      join public.mc_missions m2 on m2.id = a2.mission_id
      where m2.owner = v_owner and r.profile = a.assignee and r.status in ('leased', 'running')
    )
  order by a.due_at nulls last, a.position, a.id limit 1 for update of a;
  if not found then return null; end if;

  with recursive ancestry(id) as (
    select prerequisite_id from public.mc_assignment_dependencies where assignment_id = v_assignment.id
    union
    select d.prerequisite_id from public.mc_assignment_dependencies d join ancestry a on d.assignment_id = a.id
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', parent.step_key, 'title', parent.title, 'department', parent.department, 'artifact', parent.artifact)
    order by parent.position), '[]'::jsonb) into v_evidence
  from ancestry a join public.mc_assignments parent on parent.id = a.id
  where parent.status = 'accepted' and parent.artifact is not null;

  update public.mc_assignments set status = 'in_progress', version = version + 1, updated_at = clock_timestamp()
  where id = v_assignment.id returning * into v_assignment;

  insert into public.mc_hermes_attempts(assignment_id, assignment_version, profile, lease_until, status)
  values (v_assignment.id, v_assignment.version, v_assignment.assignee,
    clock_timestamp() + interval '5 minutes', 'leased') returning * into v_attempt;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_assignment.id, 'hermes_leased', v_assignment.assignee,
    'Worker reserved this assignment for Hermes.');

  update public.mc_missions set version = version + 1, updated_at = clock_timestamp() where id = v_mission.id;

  return jsonb_build_object('attemptId',v_attempt.id, 'profile',v_attempt.profile, 'purpose','assignment',
    'missionTitle',v_mission.title, 'objective',v_mission.objective,
    'definitionOfDone',v_mission.definition_of_done, 'template',v_mission.template,'stepKey',v_assignment.step_key, 'sourceContext',v_mission.source_context, 'operatingContext', public.mc_worker_context(v_mission),
    'title',v_assignment.title, 'instructions',v_assignment.instructions,
    'priorArtifact', coalesce(v_assignment.artifact, (select e.artifact from public.mc_mission_events e
      where e.assignment_id = v_assignment.id and e.action = 'return' order by e.id desc limit 1)),
    'reviewFeedback', (select e.note from public.mc_mission_events e
      where e.assignment_id = v_assignment.id and e.action = 'return' order by e.id desc limit 1),
    'prerequisites',v_evidence);
end;
$$;

create function public.mc_worker_record_run(p_key text, p_attempt uuid, p_run_id text, p_usage jsonb default null) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_owner uuid := public.mc_worker_owner(p_key);
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;
  if p_run_id is null or p_run_id !~ '^run_[A-Za-z0-9_-]{1,100}$' then return false; end if;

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
    usage = coalesce(p_usage, r.usage)
  from public.mc_assignments a join public.mc_missions m on m.id = a.mission_id
  where r.id = p_attempt and r.assignment_id = a.id and m.owner = v_owner and
    m.lifecycle = 'active' and a.version = r.assignment_version and r.lease_until > clock_timestamp()
    and ((r.purpose = 'assignment' and a.status = 'in_progress') or (r.purpose = 'review' and a.status = 'submitted'))
    and (r.status = 'leased' or (r.status = 'running' and r.run_id = p_run_id));
  return found;
end;
$$;

create function public.mc_worker_finish(p_key text, p_attempt uuid, p_output text, p_block_reason text,
  p_missing_evidence text default null)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_mission uuid;
  v_assignment public.mc_assignments;
  v_attempt public.mc_hermes_attempts;
  v_artifact jsonb;
  v_note text;
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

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
  else
    if p_block_reason = 'missing_evidence' and (
      v_attempt.run_id is null or p_missing_evidence is null or
      length(btrim(p_missing_evidence)) not between 5 and 400 or p_missing_evidence ~ '[[:cntrl:]]'
    ) then return false; end if;

    v_note := case p_block_reason
      when 'missing_evidence' then 'Missing evidence: ' || btrim(p_missing_evidence)
      when 'admission' then 'Hermes admission could not be confirmed.'
      when 'reporting' then 'Hermes run registration could not be confirmed.'
      when 'timeout' then 'Hermes run exceeded the worker time limit.'
      when 'output' then 'Hermes completed without a usable output.'
      else 'Hermes did not report a successful run.'
    end;
  end if;

  update public.mc_assignments set status = case when p_output is null then 'blocked' else 'submitted' end,
    version = version + 1, updated_at = clock_timestamp(), artifact = coalesce(v_artifact, artifact)
  where id = v_assignment.id;

  update public.mc_hermes_attempts
  set status = case when p_output is null then 'blocked' else 'submitted' end, finished_at = clock_timestamp()
  where id = p_attempt;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note, artifact)
  values (v_mission, v_assignment.id, case when p_output is null then 'hermes_blocked' else 'hermes_submitted' end,
    v_attempt.profile, v_note, v_artifact);

  update public.mc_missions set version = version + 1, updated_at = clock_timestamp() where id = v_mission;
  return true;
end;
$$;

revoke all on function public.mc_worker_owner(text) from public, anon, authenticated;
revoke all on function public.mc_worker_lease(text, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.mc_worker_record_run(text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.mc_worker_finish(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.mc_worker_lease(text, jsonb, boolean) to anon;
grant execute on function public.mc_worker_record_run(text, uuid, text, jsonb) to anon;
grant execute on function public.mc_worker_finish(text, uuid, text, text, text) to anon;

create function public.mc_hermes_runtime_snapshot() returns jsonb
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
          select jsonb_agg(jsonb_build_object('missionId', m.id, 'assignmentId', a.id,
            'purpose', r.purpose, 'startedAt', r.started_at, 'leaseUntil', r.lease_until, 'runId', r.run_id, 'status', r.status)
            order by r.started_at desc)
          from public.mc_hermes_attempts r
          join public.mc_assignments a on a.id = r.assignment_id
          join public.mc_missions m on m.id = a.mission_id
          where m.owner = k.owner and r.profile = profile.name and r.status in ('leased', 'running')
            and r.lease_until > now() and r.assignment_version = a.version and m.lifecycle = 'active'
        ), '[]'::jsonb),
        'latest', (
          select jsonb_build_object('missionId', m.id, 'assignmentId', a.id, 'purpose', r.purpose, 'startedAt', r.started_at,
            'leaseUntil', r.lease_until, 'runId', r.run_id, 'finishedAt', r.finished_at, 'usage', r.usage,
            'status', case
              when r.status in ('leased', 'running') and r.lease_until <= now() then 'expired'
              when r.status in ('leased', 'running') and r.assignment_version <> a.version then 'superseded'
              else r.status end)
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

revoke all on function public.mc_hermes_runtime_snapshot() from public, anon;
grant execute on function public.mc_hermes_runtime_snapshot() to authenticated;

create function public.mc_worker_review_finish(p_key text, p_attempt uuid, p_review jsonb) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.mc_worker_owner(p_key);
  v_mission public.mc_missions;
  v_assignment public.mc_assignments;
  v_attempt public.mc_hermes_attempts;
  v_accepted boolean := false;
  v_quote text;
  v_note text;
begin
  if v_owner is null then raise exception 'Invalid worker credential' using errcode = '42501'; end if;

  select m.* into v_mission
  from public.mc_missions m join public.mc_assignments a on a.mission_id = m.id
  join public.mc_hermes_attempts r on r.assignment_id = a.id
  where m.owner = v_owner and r.id = p_attempt and r.purpose = 'review' for update of m;
  if not found then return false; end if;

  select a.* into v_assignment from public.mc_assignments a join public.mc_hermes_attempts r on r.assignment_id = a.id
  where r.id = p_attempt for update of a;
  select * into v_attempt from public.mc_hermes_attempts where id = p_attempt for update;

  if v_attempt.status in ('submitted', 'blocked') then return true; end if;
  if v_mission.lifecycle <> 'active' or v_attempt.lease_until <= clock_timestamp()
    or v_assignment.version <> v_attempt.assignment_version or
    public.mc_worker_reviewer(v_assignment.id) is distinct from v_attempt.profile then return false; end if;

  if p_review is not null and jsonb_typeof(p_review) = 'object' and octet_length(p_review::text) <= 3000
    and v_attempt.run_id is not null then
    v_quote := btrim(p_review ->> 'quote');
    v_note := left(btrim(p_review ->> 'reason'), 500);
    v_accepted := coalesce(
      p_review - array['decision', 'quote', 'reason'] = '{}'::jsonb
      and p_review ->> 'decision' = 'accept'
      and length(v_quote) between 20 and 400
      and length(v_note) between 5 and 500
      and strpos(v_assignment.artifact ->> 'summary', v_quote) > 0,
      false
    );
  end if;

  if v_accepted then
    update public.mc_assignments
    set status = 'accepted', version = version + 1, updated_at = clock_timestamp()
    where id = v_assignment.id;

    perform public.mc_release_dependencies(v_mission.id, v_assignment.id);
  end if;

  update public.mc_hermes_attempts
  set status = case when v_accepted then 'submitted' else 'blocked' end, finished_at = clock_timestamp()
  where id = p_attempt;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note, artifact)
  values (v_mission.id, v_assignment.id,
    case when v_accepted then 'hermes_review_accepted' else 'hermes_review_deferred' end,
    v_attempt.profile,
    case when v_accepted then 'Receiving profile accepted the internal handoff. ' || v_note
      else 'Hermes did not verify the handoff. Owner review is available.' end,
    case when v_accepted then jsonb_build_object('kind', 'note', 'reference', 'Hermes run ' || v_attempt.run_id,
      'summary', v_quote) end);

  update public.mc_missions set version = version + 1, updated_at = clock_timestamp() where id = v_mission.id;
  return true;
end;
$$;

revoke all on function public.mc_worker_review_finish(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.mc_worker_review_finish(text, uuid, jsonb) to anon;
