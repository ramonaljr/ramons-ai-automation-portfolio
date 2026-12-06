-- Track 2: Expanded internal reviewer coverage, new mission templates, department-scoped library, full-text search, and engagement history continuity.

-- 1. Add content_campaign and ops_audit mission templates.
insert into public.mc_mission_templates (key, title, objective, definition_of_done, steps)
values
('content_campaign', 'Content campaign', 'Plan, review, and align a multi-channel content campaign.',
 'Accept the campaign brief, QA review, and consolidated campaign plan.',
 '[
   {"key":"brief","department":"Marketing","assignee":"marketing","mode":"worker","title":"Draft campaign brief","instructions":"Prepare the campaign brief, target audience, channels, and key messaging.","requires":[]},
   {"key":"review","department":"Quality Assurance","assignee":"qa","mode":"worker","title":"Review campaign brief","instructions":"Verify brand alignment, claims, deliverables, and completeness against the brief.","requires":["brief"]},
   {"key":"approve_plan","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Prepare campaign plan","instructions":"Consolidate the reviewed brief and review notes into an internal campaign plan for owner approval.","requires":["review"]}
 ]'),
('ops_audit', 'Operations audit', 'Audit operational workflows, verify findings, and summarize recommendations.',
 'Accept the audit findings, QA verification, and prioritized summary.',
 '[
   {"key":"audit","department":"Operations","assignee":"operations","mode":"worker","title":"Conduct operations audit","instructions":"Audit operational workflows, bottlenecks, SLA adherence, and evidence gaps.","requires":[]},
   {"key":"verify","department":"Quality Assurance","assignee":"qa","mode":"worker","title":"Verify audit findings","instructions":"Verify audit evidence, reproducibility, and risk classification.","requires":["audit"]},
   {"key":"summary","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Prepare audit summary","instructions":"Consolidate verified findings and prioritized recommendations for owner review.","requires":["verify"]}
 ]')
on conflict (key) do nothing;

-- 2. Generalize mc_worker_reviewer across all 11+ templates while never auto-approving
-- external_receipt (except client_kickoff.kickoff_receipt) or final owner-only decisions.
create or replace function public.mc_worker_reviewer(p_assignment uuid) returns text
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
    when m.template = 'proposal_review' and a.step_key = 'scope' and a.assignee = 'sales-revenue-ops'
      and count(b.id) >= 1 and bool_and(b.execution_mode = 'worker') then 'nash'
    when m.template = 'proposal_review' and a.step_key in ('delivery', 'terms')
      and ((a.step_key = 'delivery' and a.assignee = 'delivery-client-ops')
        or (a.step_key = 'terms' and a.assignee = 'finance-back-office'))
      and count(b.id) = 1 and bool_and(b.step_key = 'recommend' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'milestone_billing' and a.step_key = 'delivery' and a.assignee = 'delivery-client-ops'
      and count(b.id) = 1 and bool_and(b.step_key = 'billing' and b.assignee = 'finance-back-office' and b.execution_mode = 'worker')
      then 'qa'
    when m.template = 'client_issue' and a.step_key = 'triage' and a.assignee = 'client-success'
      and count(b.id) = 1 and bool_and(b.step_key = 'impact' and b.assignee = 'delivery-client-ops' and b.execution_mode = 'worker')
      then 'qa'
    when m.template = 'client_issue' and a.step_key = 'impact' and a.assignee = 'delivery-client-ops'
      and count(b.id) = 1 and bool_and(b.step_key = 'response' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'scope_change' and a.step_key = 'request' and a.assignee = 'delivery-client-ops'
      and count(b.id) = 1 and bool_and(b.step_key = 'cost' and b.assignee = 'finance-back-office' and b.execution_mode = 'worker')
      then 'qa'
    when m.template = 'scope_change' and a.step_key = 'cost' and a.assignee = 'finance-back-office'
      and count(b.id) = 1 and bool_and(b.step_key = 'decision' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'renewal_review' and a.step_key = 'outcomes' and a.assignee = 'client-success'
      and count(b.id) = 1 and bool_and(b.step_key = 'terms' and b.assignee = 'sales-revenue-ops' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'renewal_review' and a.step_key = 'terms' and a.assignee = 'sales-revenue-ops'
      and count(b.id) = 1 and bool_and(b.step_key = 'decision' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'automation_recovery' and a.step_key = 'impact' and a.assignee = 'engineering-data'
      and count(b.id) = 1 and bool_and(b.step_key = 'plan' and b.assignee = 'engineering-data' and b.execution_mode = 'worker')
      then 'qa'
    when m.template = 'automation_recovery' and a.step_key = 'plan' and a.assignee = 'engineering-data'
      and count(b.id) = 1 and bool_and(b.step_key = 'review' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'content_campaign' and a.step_key = 'brief' and a.assignee = 'marketing'
      and count(b.id) = 1 and bool_and(b.step_key = 'review' and b.assignee = 'qa' and b.execution_mode = 'worker')
      then 'qa'
    when m.template = 'content_campaign' and a.step_key = 'review' and a.assignee = 'qa'
      and count(b.id) = 1 and bool_and(b.step_key = 'approve_plan' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'ops_audit' and a.step_key = 'audit' and a.assignee = 'operations'
      and count(b.id) = 1 and bool_and(b.step_key = 'verify' and b.assignee = 'qa' and b.execution_mode = 'worker')
      then 'qa'
    when m.template = 'ops_audit' and a.step_key = 'verify' and a.assignee = 'qa'
      and count(b.id) = 1 and bool_and(b.step_key = 'summary' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'custom_mission' and a.step_key like 'planned_%' and a.execution_mode = 'worker'
      then case when a.assignee = 'qa' then 'nash' else 'qa' end
    when m.template = 'custom_mission' and a.step_key = 'final_report' and a.assignee = 'miku'
      and a.execution_mode = 'worker' and count(b.id) = 0
      then 'miku'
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

-- 3. Add department scoping to mc_library_items and full-text search to mc_library_versions.
alter table public.mc_library_items
  add column departments text[] not null default '{}'::text[]
  check (
    departments <@ array[
      'nash', 'miku', 'sales-revenue-ops', 'delivery-client-ops', 'finance-back-office',
      'marketing', 'qa', 'engineering-data', 'client-success', 'operations'
    ]::text[]
    and pg_catalog.array_position(departments, null) is null
    and pg_catalog.cardinality(departments) <= 10
  );

alter table public.mc_library_versions
  add column search_vector tsvector generated always as (
    pg_catalog.to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, ''))
  ) stored;

create index mc_library_versions_search_idx on public.mc_library_versions using gin (search_vector);

-- 4. Update mc_library_snapshot to include departments.
create or replace function public.mc_library_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  return pg_catalog.jsonb_build_object(
    'engagements', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', e.id, 'client', e.client, 'project', e.project) order by e.client, e.project) from public.engagements e where e.owner = v_owner), '[]'::jsonb),
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id, 'engagementId', i.engagement_id, 'departments', i.departments,
      'currentVersion', i.current_version, 'updatedAt', i.updated_at,
      'versions', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'version', v.version, 'title', v.title, 'kind', v.kind, 'content', v.content, 'createdAt', v.created_at
      ) order by v.version desc) from public.mc_library_versions v where v.item_id = i.id)
    ) order by i.updated_at desc) from public.mc_library_items i where i.owner = v_owner), '[]'::jsonb)
  );
end $$;

-- 5. Update mc_library_apply to accept optional departments array on create and save.
create or replace function public.mc_library_apply(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_action text := p_command->>'action';
  v_id uuid;
  v_scope uuid;
  v_current integer;
  v_source integer;
  v_title text;
  v_kind text;
  v_content text;
  v_departments text[] := '{}'::text[];
  v_has_departments boolean := p_command ? 'departments';
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  if v_has_departments then
    if pg_catalog.jsonb_typeof(p_command->'departments') is distinct from 'array'
      or pg_catalog.jsonb_array_length(p_command->'departments') > 10 then
      raise exception 'Invalid departments' using errcode = '22023';
    end if;
    if exists (
      select 1 from pg_catalog.jsonb_array_elements(p_command->'departments') d
      where pg_catalog.jsonb_typeof(d) is distinct from 'string'
        or (d #>> '{}') not in (
          'nash', 'miku', 'sales-revenue-ops', 'delivery-client-ops', 'finance-back-office',
          'marketing', 'qa', 'engineering-data', 'client-success', 'operations'
        )
    ) then
      raise exception 'Invalid departments' using errcode = '22023';
    end if;
    select coalesce(pg_catalog.array_agg(distinct (d #>> '{}')), '{}'::text[])
    into v_departments
    from pg_catalog.jsonb_array_elements(p_command->'departments') d;
  end if;

  if v_action = 'create' then
    v_scope := nullif(p_command->>'engagementId', '')::uuid;
    if v_scope is not null then
      perform 1 from public.engagements where id = v_scope and owner = v_owner for key share;
      if not found then raise exception 'Engagement not found' using errcode = 'P0002'; end if;
    end if;
    v_title := pg_catalog.btrim(p_command->>'title');
    v_kind := p_command->>'kind';
    v_content := pg_catalog.btrim(p_command->>'content');
    if coalesce(pg_catalog.char_length(v_title), 0) not between 1 and 200
      or v_kind not in ('sop', 'artifact')
      or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 12000 then
      raise exception 'Invalid content' using errcode = '22023';
    end if;
    insert into public.mc_library_items(owner, engagement_id, departments)
    values(v_owner, v_scope, v_departments) returning id into v_id;
    insert into public.mc_library_versions(item_id, version, title, kind, content)
    values(v_id, 1, v_title, v_kind, v_content);
  elsif v_action in ('save', 'restore') then
    v_id := (p_command->>'id')::uuid;
    select current_version into v_current from public.mc_library_items where id = v_id and owner = v_owner for update;
    if not found then raise exception 'Item not found' using errcode = 'P0002'; end if;
    if v_current <> (p_command->>'expectedVersion')::integer then raise exception 'Version conflict' using errcode = 'MC409'; end if;
    if v_action = 'restore' then
      v_source := (p_command->>'version')::integer;
      select title, kind, content into v_title, v_kind, v_content
      from public.mc_library_versions where item_id = v_id and version = v_source;
      if not found then raise exception 'Version not found' using errcode = 'P0002'; end if;
    else
      v_title := pg_catalog.btrim(p_command->>'title');
      v_kind := p_command->>'kind';
      v_content := pg_catalog.btrim(p_command->>'content');
      if coalesce(pg_catalog.char_length(v_title), 0) not between 1 and 200
        or v_kind not in ('sop', 'artifact')
        or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 12000 then
        raise exception 'Invalid content' using errcode = '22023';
      end if;
    end if;
    insert into public.mc_library_versions(item_id, version, title, kind, content)
    values(v_id, v_current + 1, v_title, v_kind, v_content);
    update public.mc_library_items
    set current_version = v_current + 1,
      departments = case when v_action = 'save' and v_has_departments then v_departments else departments end,
      updated_at = pg_catalog.now()
    where id = v_id;
  else
    raise exception 'Invalid command' using errcode = '22023';
  end if;
  return public.mc_library_snapshot();
end $$;

-- 6. Update mc_worker_continuity to support department filtering, full-text relevance ranking,
-- both 'sop' and 'artifact' kinds, and engagementHistory from prior accepted missions.
drop function public.mc_worker_continuity(uuid);

create function public.mc_worker_continuity(p_mission uuid, p_assignee text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'library', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', item.id,
        'version', item.current_version,
        'title', item.title,
        'kind', item.kind,
        'content', pg_catalog.left(item.content, 2000),
        'departments', item.departments,
        'scope', case when item.engagement_id is null then 'general' else 'engagement' end
      ) order by item.rank desc, item.updated_at desc, item.id)
      from (
        select i.id, i.current_version, i.engagement_id, i.departments, i.updated_at,
          v.title, v.kind, v.content,
          pg_catalog.ts_rank(
            v.search_vector,
            pg_catalog.websearch_to_tsquery('english', coalesce(m.title, '') || ' ' || coalesce(m.objective, ''))
          ) as rank
        from public.mc_library_items i
        join public.mc_library_versions v on v.item_id = i.id and v.version = i.current_version
        where i.owner = m.owner
          and (i.engagement_id is null or i.engagement_id = m.engagement_id)
          and (pg_catalog.cardinality(i.departments) = 0 or p_assignee is null or p_assignee = any(i.departments))
        order by rank desc, i.updated_at desc, i.id
        limit 10
      ) item
    ), '[]'::jsonb),
    'engagementHistory', case
      when m.engagement_id is null then '[]'::jsonb
      else coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'missionTitle', hist.mission_title,
          'stepKey', hist.step_key,
          'department', hist.department,
          'summary', pg_catalog.left(coalesce(hist.summary, ''), 500),
          'acceptedAt', hist.accepted_at
        ) order by hist.accepted_at desc, hist.assignment_id desc)
        from (
          select m2.title as mission_title, a2.step_key, a2.department,
            a2.artifact ->> 'summary' as summary, a2.updated_at as accepted_at, a2.id as assignment_id
          from public.mc_assignments a2
          join public.mc_missions m2 on m2.id = a2.mission_id
          where m2.owner = m.owner
            and m2.engagement_id = m.engagement_id
            and m2.id <> m.id
            and a2.status = 'accepted'
          order by a2.updated_at desc, a2.id desc
          limit 5
        ) hist
      ), '[]'::jsonb)
    end
  )
  from public.mc_missions m where m.id = p_mission
$$;

revoke all on function public.mc_worker_continuity(uuid, text) from public, anon, authenticated;
grant execute on function public.mc_worker_continuity(uuid, text) to service_role;

-- 7. Update mc_worker_context and mc_worker_lease to pass v_assignment.assignee.
drop function public.mc_worker_context(public.mc_missions);

create function public.mc_worker_context(p_mission public.mc_missions, p_assignee text default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_context jsonb := '{}'::jsonb;
  v_work jsonb;
begin
  if to_regprocedure('public.mc_worker_continuity(uuid,text)') is not null then
    v_context := coalesce(public.mc_worker_continuity(p_mission.id, p_assignee), '{}'::jsonb);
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

revoke all on function public.mc_worker_context(public.mc_missions, text) from public, anon, authenticated;

create or replace function public.mc_worker_lease(p_key text, p_profile_status jsonb, p_allow_reviews boolean) returns jsonb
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
    'maxConcurrent', v_limits.max_concurrent,
    'missionTitle',v_mission.title, 'objective',v_mission.objective,
    'definitionOfDone',v_mission.definition_of_done, 'template',v_mission.template,'stepKey',v_assignment.step_key,
    'sourceContext',v_mission.source_context, 'operatingContext', public.mc_worker_context(v_mission, v_assignment.assignee),
    'title',v_assignment.title, 'instructions',v_assignment.instructions,
    'priorArtifact', coalesce(v_assignment.artifact, (select e.artifact from public.mc_mission_events e
      where e.assignment_id = v_assignment.id and e.action = 'return' order by e.id desc limit 1)),
    'reviewFeedback', (select e.note from public.mc_mission_events e
      where e.assignment_id = v_assignment.id and e.action = 'return' order by e.id desc limit 1),
    'prerequisites',v_evidence);
end;
$$;
