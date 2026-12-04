-- The established client desk schema (supabase/dashboard.sql) supplies engagements.
create table public.mc_missions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  engagement_id uuid references public.engagements (id) on delete set null,
  request_id uuid not null,
  template text not null,
  title text not null check (pg_catalog.char_length(title) between 1 and 200),
  objective text not null,
  definition_of_done text not null,
  source_context text,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  lifecycle text not null default 'active' check (lifecycle in ('active', 'paused', 'canceled')),
  version integer not null default 1 check (version > 0),
  due_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (owner, request_id)
);

create index mc_missions_owner_updated_idx on public.mc_missions (owner, updated_at desc);
create index mc_missions_engagement_idx on public.mc_missions (engagement_id);

create table public.mc_assignments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  mission_id uuid not null references public.mc_missions (id) on delete cascade,
  step_key text not null,
  position integer not null check (position > 0),
  department text not null,
  assignee text not null,
  title text not null,
  instructions text not null,
  execution_mode text not null check (execution_mode in ('manual', 'worker', 'external_receipt')),
  status text not null check (status in ('waiting', 'ready', 'in_progress', 'blocked', 'submitted', 'returned', 'accepted')),
  version integer not null default 1 check (version > 0),
  due_at timestamptz,
  artifact jsonb,
  updated_at timestamptz not null default pg_catalog.now(),
  unique (mission_id, step_key),
  unique (mission_id, position),
  unique (mission_id, id),
  check (status not in ('submitted', 'accepted') or artifact is not null)
);

create table public.mc_assignment_dependencies (
  mission_id uuid not null,
  assignment_id uuid not null,
  prerequisite_id uuid not null,
  primary key (mission_id, assignment_id, prerequisite_id),
  foreign key (mission_id, assignment_id) references public.mc_assignments (mission_id, id) on delete cascade,
  foreign key (mission_id, prerequisite_id) references public.mc_assignments (mission_id, id) on delete cascade,
  check (assignment_id <> prerequisite_id)
);

create index mc_assignment_dependents_idx on public.mc_assignment_dependencies (mission_id, prerequisite_id);

create table public.mc_mission_events (
  id bigint generated always as identity primary key,
  mission_id uuid not null references public.mc_missions (id) on delete cascade,
  assignment_id uuid,
  action text not null,
  actor text not null,
  note text,
  artifact jsonb,
  created_at timestamptz not null default pg_catalog.now(),
  foreign key (mission_id, assignment_id) references public.mc_assignments (mission_id, id) on delete cascade
);

create index mc_mission_events_timeline_idx on public.mc_mission_events (mission_id, id);

create table public.mc_mission_templates (
  key text primary key,
  title text not null,
  objective text not null,
  definition_of_done text not null,
  steps jsonb not null
);

alter table public.mc_missions enable row level security;
alter table public.mc_assignments enable row level security;
alter table public.mc_assignment_dependencies enable row level security;
alter table public.mc_mission_events enable row level security;
alter table public.mc_mission_templates enable row level security;

-- Access is through the owner-scoped RPCs. Runtime and approval functions run as
-- security definers and acquire the same mission lock before changing a step.
revoke all on public.mc_missions, public.mc_assignments, public.mc_assignment_dependencies,
  public.mc_mission_events, public.mc_mission_templates from public, anon, authenticated;

insert into public.mc_mission_templates (key, title, objective, definition_of_done, steps)
values
('client_kickoff', 'Client kickoff', 'Turn approved scope into a verified kickoff handoff.',
 'Accept the scope, kickoff checklist, verified ClickUp receipt, and final delivery handoff.',
 '[
   {"key":"scope","department":"Sales & Revenue Ops","assignee":"sales-revenue-ops","mode":"worker","title":"Confirm deal scope","instructions":"Record approved scope, source references, and open commitments.","requires":[]},
   {"key":"checklist","department":"Delivery & Client Operations","assignee":"delivery-client-ops","mode":"worker","title":"Prepare kickoff checklist","instructions":"Prepare a kickoff checklist using the accepted scope and flag missing information.","requires":["scope"]},
   {"key":"billing","department":"Finance & Back Office","assignee":"finance-back-office","mode":"worker","title":"Review first billing milestone","instructions":"Flag missing evidence and record the first billing milestone from accepted scope.","requires":["scope"]},
   {"key":"kickoff_receipt","department":"Delivery & Client Operations","assignee":"delivery-client-ops","mode":"external_receipt","title":"Verify approved ClickUp kickoff","instructions":"The action approval service records a receipt after the approved task and checklist have been verified.","requires":["checklist","billing"]},
   {"key":"handoff","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Prepare delivery handoff","instructions":"Summarize accepted scope, checklist, billing flags, and the verified receipt for Ramon.","requires":["kickoff_receipt"]}
 ]'),
('lead_review', 'Lead review', 'Review an incoming lead and prepare a routing decision.',
 'Accept a sourced qualification review and next-owner recommendation.',
 '[
   {"key":"qualification","department":"Sales & Revenue Ops","assignee":"sales-revenue-ops","mode":"worker","title":"Qualify lead","instructions":"Summarize the lead record and identify missing qualification evidence.","requires":[]},
   {"key":"route","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Recommend routing","instructions":"Propose the next owner and action from the accepted qualification. Escalate uncertainty.","requires":["qualification"]}
 ]'),
('founder_brief', 'Founder brief', 'Surface current priorities, exceptions, and decisions for Ramon.',
 'Accept a briefing that identifies evidence, decision owners, and due dates.',
 '[
   {"key":"gather","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Gather priorities and exceptions","instructions":"Gather approved evidence of current missions, due dates, and blockers.","requires":[]},
   {"key":"brief","department":"Executive Office","assignee":"miku","mode":"worker","title":"Prepare founder brief","instructions":"Summarize priorities and decisions using accepted evidence, each with a next owner.","requires":["gather"]}
 ]'),
('proposal_review', 'Proposal review', 'Review scope, economics, and delivery assumptions before a proposal decision.',
 'Accept the delivery and commercial reviews plus a consolidated recommendation.',
 '[
   {"key":"scope","department":"Sales & Revenue Ops","assignee":"sales-revenue-ops","mode":"worker","title":"Summarize proposal scope","instructions":"Capture requirements, exclusions, and source references.","requires":[]},
   {"key":"delivery","department":"Delivery & Client Operations","assignee":"delivery-client-ops","mode":"worker","title":"Review feasibility","instructions":"Identify dependencies, constraints, and delivery risks.","requires":["scope"]},
   {"key":"terms","department":"Finance & Back Office","assignee":"finance-back-office","mode":"worker","title":"Review proposed terms","instructions":"Surface financial assumptions and missing terms.","requires":["scope"]},
   {"key":"recommend","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Consolidate recommendation","instructions":"Prepare an internal proposal decision with evidence and exceptions.","requires":["delivery","terms"]}
 ]'),
('milestone_billing', 'Milestone billing', 'Review milestone evidence and prepare an internal billing decision.',
 'Accept delivery evidence and a documented billing recommendation.',
 '[
   {"key":"delivery","department":"Delivery & Client Operations","assignee":"delivery-client-ops","mode":"worker","title":"Gather milestone evidence","instructions":"Identify accepted deliverables and compare them to the contractual milestone.","requires":[]},
   {"key":"billing","department":"Finance & Back Office","assignee":"finance-back-office","mode":"worker","title":"Prepare billing recommendation","instructions":"Record billing eligibility and evidence gaps for owner review.","requires":["delivery"]}
 ]'),
('client_issue', 'Client issue', 'Assess a reported client issue and agree an internal response plan.',
 'Accept triage, impact assessment, and the response handoff.',
 '[
   {"key":"triage","department":"Client Success","assignee":"client-success","mode":"worker","title":"Triage client issue","instructions":"Record the source, symptoms, impact, and immediate constraints.","requires":[]},
   {"key":"impact","department":"Delivery & Client Operations","assignee":"delivery-client-ops","mode":"worker","title":"Assess delivery impact","instructions":"Identify affected commitments and candidate response actions.","requires":["triage"]},
   {"key":"response","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Prepare response handoff","instructions":"Propose the response owner and decision from accepted triage and impact.","requires":["impact"]}
 ]'),
('scope_change', 'Scope change', 'Evaluate a change request against agreed project commitments.',
 'Accept a revised scope recommendation covering delivery and financial impact.',
 '[
   {"key":"request","department":"Delivery & Client Operations","assignee":"delivery-client-ops","mode":"worker","title":"Assess scope change","instructions":"Capture the requested change and its impact on deliverables and schedule.","requires":[]},
   {"key":"cost","department":"Finance & Back Office","assignee":"finance-back-office","mode":"worker","title":"Review commercial impact","instructions":"Describe pricing, billing, and terms impacts using accepted delivery evidence.","requires":["request"]},
   {"key":"decision","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Prepare scope decision","instructions":"Summarize options, unresolved commitments, and recommended next owner.","requires":["cost"]}
 ]'),
('renewal_review', 'Renewal review', 'Assess engagement outcomes and prepare a renewal decision.',
 'Accept an account summary and reviewed renewal recommendation.',
 '[
   {"key":"outcomes","department":"Client Success","assignee":"client-success","mode":"worker","title":"Gather engagement outcomes","instructions":"Identify engagement outcomes, open issues, and renewal constraints with references.","requires":[]},
   {"key":"terms","department":"Sales & Revenue Ops","assignee":"sales-revenue-ops","mode":"worker","title":"Review renewal options","instructions":"Prepare options using the accepted account summary and flag missing data.","requires":["outcomes"]},
   {"key":"decision","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Prepare renewal decision","instructions":"Recommend next ownership and owner decisions from accepted options.","requires":["terms"]}
 ]'),
('automation_recovery', 'Automation recovery', 'Assess a failed automation and prepare a safe recovery plan.',
 'Accept the impact evidence, recovery plan, and verification criteria.',
 '[
   {"key":"impact","department":"Engineering & Data","assignee":"engineering-data","mode":"worker","title":"Record automation incident","instructions":"Capture safe run references, affected records, and uncertainty about partial writes.","requires":[]},
   {"key":"plan","department":"Engineering & Data","assignee":"engineering-data","mode":"worker","title":"Prepare recovery plan","instructions":"Document recovery steps, verification criteria, and guards against duplicate writes.","requires":["impact"]},
   {"key":"review","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Prepare recovery review","instructions":"Summarize the plan, request owner decisions, and record who verifies recovery.","requires":["plan"]}
 ]'),
('weekly_review', 'Weekly review', 'Review weekly work against priorities and prepare next-week decisions.',
 'Accept a weekly summary and reviewed next priorities with owners.',
 '[
   {"key":"gather","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Gather weekly outcomes","instructions":"Gather accepted outcomes, open commitments, and approaching dates.","requires":[]},
   {"key":"priorities","department":"Executive Office","assignee":"miku","mode":"worker","title":"Prepare weekly review","instructions":"Draft next priorities and flag decisions from accepted weekly evidence.","requires":["gather"]}
 ]');

create function public.mc_missions_snapshot()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  return pg_catalog.jsonb_build_object(
    'engagements', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', e.id, 'client', e.client, 'project', e.project)
        order by e.client, e.created_at)
      from public.engagements e where e.owner = v_owner
    ), '[]'::jsonb),
    'missions', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', m.id, 'engagementId', m.engagement_id, 'template', m.template, 'title', m.title,
        'objective', m.objective, 'definitionOfDone', m.definition_of_done,
        'sourceContext', m.source_context, 'priority', m.priority,
        'lifecycle', m.lifecycle, 'version', m.version, 'dueAt', m.due_at,
        'createdAt', m.created_at, 'updatedAt', m.updated_at,
        'status', case
          when m.lifecycle = 'paused' then 'paused'
          when m.lifecycle = 'canceled' then 'canceled'
          when counts.total > 0 and counts.accepted = counts.total then 'completed'
          when counts.active = 0 then 'planned'
          when counts.submitted > 0 then 'needs_review'
          when counts.blocked > 0 then 'blocked'
          else 'in_progress'
        end,
        'assignments', coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'id', a.id, 'key', a.step_key, 'department', a.department, 'assignee', a.assignee,
            'title', a.title, 'instructions', a.instructions, 'executionMode', a.execution_mode,
            'status', a.status, 'version', a.version, 'dueAt', a.due_at, 'artifact', a.artifact,
            'dependsOn', coalesce((
              select pg_catalog.jsonb_agg(d.prerequisite_id order by prerequisite.position)
              from public.mc_assignment_dependencies d
              join public.mc_assignments prerequisite on prerequisite.id = d.prerequisite_id
              where d.mission_id = m.id and d.assignment_id = a.id
            ), '[]'::jsonb),
            'handoffTo', coalesce((
              select pg_catalog.jsonb_agg(d.assignment_id order by downstream.position)
              from public.mc_assignment_dependencies d
              join public.mc_assignments downstream on downstream.id = d.assignment_id
              where d.mission_id = m.id and d.prerequisite_id = a.id
            ), '[]'::jsonb)
          ) order by a.position)
          from public.mc_assignments a where a.mission_id = m.id
        ), '[]'::jsonb),
        'audit', coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'id', e.id::text, 'assignmentId', e.assignment_id, 'action', e.action, 'actor', e.actor,
            'note', e.note, 'artifact', e.artifact, 'createdAt', e.created_at
          ) order by e.id)
          from public.mc_mission_events e where e.mission_id = m.id
        ), '[]'::jsonb)
      ) order by m.updated_at desc, m.id)
      from public.mc_missions m
      cross join lateral (
        select pg_catalog.count(*) as total,
          pg_catalog.count(*) filter (where a.status = 'accepted') as accepted,
          pg_catalog.count(*) filter (where a.status = 'submitted') as submitted,
          pg_catalog.count(*) filter (where a.status = 'blocked') as blocked,
          pg_catalog.count(*) filter (where a.status not in ('waiting', 'ready')) as active
        from public.mc_assignments a where a.mission_id = m.id
      ) counts
      where m.owner = v_owner
    ), '[]'::jsonb)
  );
end;
$function$;

-- Call once for a newly created mission in the same transaction.
create function public.mc_seed_assignments(p_mission uuid, p_steps jsonb)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare
  v_due timestamptz;
begin
  select due_at into strict v_due from public.mc_missions where id = p_mission;

  insert into public.mc_assignments (mission_id, step_key, position, department, assignee, title, instructions, execution_mode, status, due_at)
  select p_mission, s.step ->> 'key', s.position::integer, s.step ->> 'department', s.step ->> 'assignee',
    s.step ->> 'title', s.step ->> 'instructions', s.step ->> 'mode',
    case when pg_catalog.jsonb_array_length(s.step -> 'requires') = 0 then 'ready' else 'waiting' end, v_due
  from pg_catalog.jsonb_array_elements(p_steps) with ordinality s(step, position);

  insert into public.mc_assignment_dependencies (mission_id, assignment_id, prerequisite_id)
  select p_mission, a.id, p.id
  from pg_catalog.jsonb_array_elements(p_steps) s(step)
  join public.mc_assignments a on a.mission_id = p_mission and a.step_key = s.step ->> 'key'
  cross join lateral pg_catalog.jsonb_array_elements_text(s.step -> 'requires') r(step_key)
  join public.mc_assignments p on p.mission_id = p_mission and p.step_key = r.step_key;
end;
$function$;

revoke all on function public.mc_seed_assignments(uuid, jsonb) from public, anon, authenticated, service_role;

-- The caller holds the mission lock and has already written the acceptance
-- within this transaction.
create function public.mc_release_dependencies(p_mission uuid, p_assignment uuid)
returns void
language plpgsql security definer set search_path = ''
as $function$
begin
  with released as (
    update public.mc_assignments a
    set status = 'ready', version = version + 1, updated_at = pg_catalog.now()
    where a.mission_id = p_mission and a.status = 'waiting'
      and exists (
        select 1 from public.mc_assignment_dependencies d
        where d.mission_id = p_mission and d.assignment_id = a.id and d.prerequisite_id = p_assignment
      )
      and not exists (
        select 1 from public.mc_assignment_dependencies d
        join public.mc_assignments p on p.id = d.prerequisite_id
        where d.mission_id = p_mission and d.assignment_id = a.id and p.status <> 'accepted'
      )
    returning a.id
  )
  insert into public.mc_mission_events (mission_id, assignment_id, action, actor)
  select p_mission, id, 'dependencies_accepted', 'control_plane' from released;
end;
$function$;

revoke all on function public.mc_release_dependencies(uuid, uuid) from public, anon, authenticated, service_role;

create function public.mc_mission_apply(p_command jsonb)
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

create function public.mc_record_external_receipt(
  p_mission_id uuid, p_step_key text, p_actor text, p_reference text, p_summary text
)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare
  v_mission public.mc_missions%rowtype;
  v_assignment public.mc_assignments%rowtype;
  v_artifact jsonb;
begin
  if p_reference is null or pg_catalog.char_length(pg_catalog.btrim(p_reference)) not between 1 and 500
    or p_summary is null or pg_catalog.char_length(pg_catalog.btrim(p_summary)) not between 1 and 3000
    or p_actor is null or p_actor !~ '^[a-zA-Z0-9_-]{1,80}$' then
    raise exception using errcode = '22023', message = 'Invalid receipt';
  end if;

  select * into v_mission from public.mc_missions where id = p_mission_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Mission not found';
  end if;

  select * into v_assignment from public.mc_assignments
  where mission_id = p_mission_id and step_key = p_step_key and execution_mode = 'external_receipt' for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Receipt assignment not found';
  end if;
  if v_assignment.status in ('submitted', 'accepted') and v_assignment.artifact ->> 'reference' = p_reference then
    return;
  end if;
  if v_assignment.status <> 'ready' or exists (
    select 1 from public.mc_assignment_dependencies d
    join public.mc_assignments p on p.id = d.prerequisite_id
    where d.mission_id = p_mission_id and d.assignment_id = v_assignment.id and p.status <> 'accepted'
  ) then
    raise exception using errcode = 'MC409', message = 'Receipt assignment is not ready';
  end if;

  -- A real receipt remains evidence if the owner pauses or cancels after dispatch.
  v_artifact := pg_catalog.jsonb_build_object('kind', 'receipt', 'reference', p_reference, 'summary', p_summary);
  update public.mc_assignments set status = 'submitted', artifact = v_artifact,
    version = version + 1, updated_at = pg_catalog.now() where id = v_assignment.id;
  update public.mc_missions set version = version + 1, updated_at = pg_catalog.now() where id = p_mission_id;
  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, artifact)
  values (p_mission_id, v_assignment.id, 'receipt_verified', p_actor, v_artifact);
end;
$function$;

revoke all on function public.mc_missions_snapshot() from public, anon, authenticated;
revoke all on function public.mc_mission_apply(jsonb) from public, anon, authenticated;
revoke all on function public.mc_record_external_receipt(uuid, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.mc_missions_snapshot() to authenticated;
grant execute on function public.mc_mission_apply(jsonb) to authenticated;
