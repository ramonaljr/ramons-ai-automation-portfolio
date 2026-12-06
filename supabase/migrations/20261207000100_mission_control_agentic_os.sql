-- Mission Control Agentic OS: multi-action staging per mission, typed action consumption,
-- 16k artifact/worker output + proposed actions + auto-published library entries,
-- 4 new mission templates, 3 new inbound business events, 8 scheduled workflows,
-- custom_mission.final_report reviewer fix, and dynamic swarmConfig DAGs.

-- 1. Allow one active proposal per (mission_id, action_type, coalesce(destination, ''))
drop index if exists public.mc_action_one_current;

create unique index mc_action_one_current
  on public.mc_actions (mission_id, action_type, coalesce(destination, ''))
  where status in ('pending', 'dispatching', 'needs_review', 'verified');

-- 2. Typed action claim consumption for all non-ClickUp connectors (and typed consumers)
create or replace function public.mc_action_consume_typed(
  p_key text,
  p_owner uuid,
  p_action uuid,
  p_claim uuid,
  p_action_type text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_action_type is null or p_action_type = 'clickup_kickoff' then
    return false;
  end if;

  if not coalesce(public.mc_kickoff_key_valid(p_key), false) then
    return false;
  end if;

  perform 1
  from public.mc_missions m
  join public.mc_actions a on a.mission_id = m.id
  where a.id = p_action and m.owner = p_owner and m.lifecycle = 'active'
  for update of m;

  if not found then
    return false;
  end if;

  update public.mc_actions
  set consumed_at = clock_timestamp()
  where id = p_action
    and owner = p_owner
    and action_type = p_action_type
    and p_action_type <> 'clickup_kickoff'
    and status in ('dispatching', 'needs_review')
    and consumed_at is null
    and claim_token = p_claim
    and claimed_at >= clock_timestamp() - interval '2 minutes';

  return found;
end;
$$;

revoke all on function public.mc_action_consume_typed(text, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mc_action_consume_typed(text, uuid, uuid, uuid, text) to anon;

-- 3. Proposed library entry column on mc_assignments + 16k content limit on mc_library_versions
alter table public.mc_assignments
  add column proposed_library_entry jsonb
  check (
    proposed_library_entry is null
    or (
      pg_catalog.jsonb_typeof(proposed_library_entry) = 'object'
      and pg_catalog.octet_length(proposed_library_entry::text) <= 20000
    )
  );

do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select conname from pg_catalog.pg_constraint
    where conrelid = 'public.mc_library_versions'::regclass
      and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) like '%content%'
  loop
    execute pg_catalog.format('alter table public.mc_library_versions drop constraint %I', v_constraint);
  end loop;
end
$$;

alter table public.mc_library_versions
  add constraint mc_library_versions_content_check
  check (pg_catalog.char_length(content) between 1 and 16000);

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
      or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 16000 then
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
        or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 16000 then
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

-- Shared internal helper to publish an assignment's proposed_library_entry on acceptance.
create or replace function public.mc_publish_assignment_library_entry(
  p_mission public.mc_missions,
  p_assignment public.mc_assignments,
  p_actor text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry jsonb := p_assignment.proposed_library_entry;
  v_title text;
  v_kind text;
  v_content text;
  v_departments text[] := '{}'::text[];
  v_item_id uuid;
begin
  if v_entry is null or pg_catalog.jsonb_typeof(v_entry) is distinct from 'object' then
    return null;
  end if;

  v_title := nullif(pg_catalog.btrim(v_entry ->> 'title'), '');
  v_kind := v_entry ->> 'kind';
  v_content := nullif(pg_catalog.btrim(v_entry ->> 'content'), '');

  if v_title is null or pg_catalog.char_length(v_title) not between 1 and 200
    or v_kind not in ('sop', 'artifact')
    or v_content is null or pg_catalog.char_length(v_content) not between 1 and 16000 then
    return null;
  end if;

  if p_assignment.assignee = any (array[
    'nash', 'miku', 'sales-revenue-ops', 'delivery-client-ops', 'finance-back-office',
    'marketing', 'qa', 'engineering-data', 'client-success', 'operations'
  ]) then
    v_departments := array[p_assignment.assignee];
  end if;

  insert into public.mc_library_items (owner, engagement_id, departments)
  values (p_mission.owner, p_mission.engagement_id, v_departments)
  returning id into v_item_id;

  insert into public.mc_library_versions (item_id, version, title, kind, content)
  values (v_item_id, 1, v_title, v_kind, v_content);

  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note, artifact)
  values (
    p_mission.id,
    p_assignment.id,
    'library_published',
    coalesce(nullif(p_actor, ''), 'owner'),
    pg_catalog.format('Published %s "%s" to the Knowledge Library.', v_kind, v_title),
    pg_catalog.jsonb_build_object('kind', 'record', 'reference', v_item_id::text, 'summary', v_title)
  );

  return v_item_id;
end;
$$;

revoke all on function public.mc_publish_assignment_library_entry(public.mc_missions, public.mc_assignments, text)
  from public, anon, authenticated, service_role;

-- Internal helper to validate swarmConfig and materialize a DAG of steps for mc_seed_assignments.
create or replace function public.mc_build_swarm_steps(p_swarm_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topology text;
  v_team_json jsonb;
  v_caps_json jsonb;
  v_caps_note text := '';
  v_steps jsonb := '[]'::jsonb;
  v_dep_keys jsonb := '[]'::jsonb;
  v_member text;
  v_seen_members text[] := '{}'::text[];
  v_department text;
  v_idx integer := 0;
  v_step_key text;
  v_requires jsonb;
begin
  if pg_catalog.jsonb_typeof(p_swarm_config) is distinct from 'object'
    or p_swarm_config - array['topology', 'team', 'capabilities'] <> '{}'::jsonb then
    raise exception using errcode = '22023', message = 'Invalid swarm configuration';
  end if;

  v_topology := p_swarm_config ->> 'topology';
  if v_topology is null or v_topology not in ('hierarchical', 'pipeline', 'star', 'mesh') then
    raise exception using errcode = '22023', message = 'Invalid swarm topology';
  end if;

  v_team_json := p_swarm_config -> 'team';
  if pg_catalog.jsonb_typeof(v_team_json) is distinct from 'array'
    or pg_catalog.jsonb_array_length(v_team_json) not between 1 and 8
    or exists (
      select 1 from pg_catalog.jsonb_array_elements(v_team_json) elem
      where pg_catalog.jsonb_typeof(elem) is distinct from 'string'
        or (elem #>> '{}') not in (
          'nash', 'miku', 'sales-revenue-ops', 'delivery-client-ops', 'finance-back-office',
          'marketing', 'client-success', 'engineering-data', 'qa', 'operations'
        )
    ) then
    raise exception using errcode = '22023', message = 'Invalid swarm team';
  end if;

  if p_swarm_config ? 'capabilities' and p_swarm_config -> 'capabilities' <> 'null'::jsonb then
    v_caps_json := p_swarm_config -> 'capabilities';
    if pg_catalog.jsonb_typeof(v_caps_json) is distinct from 'array'
      or pg_catalog.jsonb_array_length(v_caps_json) > 8
      or exists (
        select 1 from pg_catalog.jsonb_array_elements(v_caps_json) cap
        where pg_catalog.jsonb_typeof(cap) is distinct from 'string'
          or pg_catalog.char_length(pg_catalog.btrim(cap #>> '{}')) not between 1 and 120
          or (cap #>> '{}') ~ '[[:cntrl:]]'
      ) then
      raise exception using errcode = '22023', message = 'Invalid swarm capabilities';
    end if;

    select coalesce(pg_catalog.string_agg(pg_catalog.btrim(cap #>> '{}'), ', '), '')
    into v_caps_note
    from pg_catalog.jsonb_array_elements(v_caps_json) cap;
    if v_caps_note <> '' then
      v_caps_note := ' Capabilities: ' || v_caps_note || '.';
    end if;
  end if;

  if v_topology = 'hierarchical' then
    v_steps := v_steps || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'key', 'swarm_plan',
      'department', 'Chief of Staff',
      'assignee', 'nash',
      'mode', 'worker',
      'title', 'Plan and coordinate swarm execution',
      'instructions', 'Decompose the mission objective, align dependencies, and coordinate the assigned specialist team.' || v_caps_note,
      'requires', '[]'::jsonb
    ));
  end if;

  for v_member in
    select elem #>> '{}' from pg_catalog.jsonb_array_elements(v_team_json) elem
  loop
    if v_member = any (v_seen_members) then
      continue;
    end if;
    v_seen_members := pg_catalog.array_append(v_seen_members, v_member);

    if v_topology = 'hierarchical' and v_member = 'nash' then
      continue;
    end if;

    v_idx := v_idx + 1;
    v_step_key := 'swarm_' || v_idx;
    v_department := case v_member
      when 'nash' then 'Chief of Staff'
      when 'miku' then 'Executive Office'
      when 'sales-revenue-ops' then 'Sales & Revenue Ops'
      when 'delivery-client-ops' then 'Delivery & Client Operations'
      when 'finance-back-office' then 'Finance & Back Office'
      when 'marketing' then 'Marketing'
      when 'client-success' then 'Client Success'
      when 'engineering-data' then 'Engineering & Data'
      when 'qa' then 'Quality Assurance'
      when 'operations' then 'Operations'
    end;

    v_requires := case
      when v_topology = 'pipeline' and v_idx > 1 then pg_catalog.jsonb_build_array('swarm_' || (v_idx - 1))
      when v_topology = 'hierarchical' then '["swarm_plan"]'::jsonb
      else '[]'::jsonb
    end;

    v_steps := v_steps || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'key', v_step_key,
      'department', v_department,
      'assignee', v_member,
      'mode', 'worker',
      'title', v_department || ' execution',
      'instructions', 'Execute the ' || v_department || ' workstream for this mission and produce evidence-backed findings.' || v_caps_note,
      'requires', v_requires
    ));

    v_dep_keys := v_dep_keys || pg_catalog.jsonb_build_array(v_step_key);
  end loop;

  if v_topology = 'hierarchical' and v_idx = 0 then
    v_dep_keys := '["swarm_plan"]'::jsonb;
  end if;

  if v_topology = 'pipeline' then
    v_steps := v_steps || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'key', 'swarm_synthesis',
      'department', 'Executive Office',
      'assignee', 'miku',
      'mode', 'worker',
      'title', 'Synthesize final swarm deliverable',
      'instructions', 'Synthesize all pipeline outputs into an executive deliverable with next decisions for the owner.' || v_caps_note,
      'requires', pg_catalog.jsonb_build_array('swarm_' || v_idx)
    ));
  elsif v_topology in ('star', 'hierarchical') then
    v_steps := v_steps || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'key', 'swarm_synthesis',
      'department', 'Executive Office',
      'assignee', 'miku',
      'mode', 'worker',
      'title', 'Synthesize final swarm deliverable',
      'instructions', 'Synthesize all parallel specialist outputs into an executive deliverable with next decisions for the owner.' || v_caps_note,
      'requires', v_dep_keys
    ));
  elsif v_topology = 'mesh' then
    v_steps := v_steps || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'key', 'swarm_qa',
        'department', 'Quality Assurance',
        'assignee', 'qa',
        'mode', 'worker',
        'title', 'Cross-check specialist swarm outputs',
        'instructions', 'Cross-check all parallel specialist outputs for accuracy, gaps, and consistency.' || v_caps_note,
        'requires', v_dep_keys
      ),
      pg_catalog.jsonb_build_object(
        'key', 'swarm_consolidate',
        'department', 'Chief of Staff',
        'assignee', 'nash',
        'mode', 'worker',
        'title', 'Consolidate swarm deliverables',
        'instructions', 'Consolidate QA-checked specialist deliverables into an owner decision package.' || v_caps_note,
        'requires', '["swarm_qa"]'::jsonb
      )
    );
  end if;

  return v_steps;
end;
$$;

revoke all on function public.mc_build_swarm_steps(jsonb) from public, anon, authenticated, service_role;

-- 4. Update mc_mission_apply: 16k artifact.summary, optional swarmConfig on create, auto-publish library entry on accept.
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
  v_swarm_config jsonb := nullif(p_command -> 'swarmConfig', 'null'::jsonb);
  v_steps jsonb;
  v_due timestamptz;
  v_version integer;
  v_status text;
  v_lifecycle text;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if pg_catalog.jsonb_typeof(p_command) is distinct from 'object' or pg_catalog.pg_column_size(p_command) > 65536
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

    v_steps := case
      when v_swarm_config is not null then public.mc_build_swarm_steps(v_swarm_config)
      else v_template.steps
    end;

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
      perform public.mc_seed_assignments(v_mission.id, v_steps);

      insert into public.mc_mission_events (mission_id, action, actor, note)
      values (
        v_mission.id,
        'created',
        'owner',
        case when v_swarm_config is not null then 'Swarm topology: ' || (v_swarm_config ->> 'topology') else null end
      );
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
      or pg_catalog.char_length(pg_catalog.btrim(v_artifact ->> 'summary')) not between 1 and 16000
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
    proposed_library_entry = case when v_action in ('submit', 'return') then null else proposed_library_entry end,
    due_at = case when v_action = 'set_due' then v_due else due_at end,
    version = version + 1, updated_at = pg_catalog.now()
  where id = v_assignment.id;

  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note, artifact)
  values (v_mission.id, v_assignment.id, v_action, 'owner',
    case when v_action = 'set_due' then coalesce(v_due::text, 'Due date cleared') else v_note end,
    case when v_action = 'submit' then v_artifact when v_action in ('accept', 'return') then v_assignment.artifact end);

  if v_action = 'accept' then
    if v_assignment.proposed_library_entry is not null then
      perform public.mc_publish_assignment_library_entry(v_mission, v_assignment, 'owner');
    end if;

    perform public.mc_release_dependencies(v_mission.id, v_assignment.id);
  end if;

  update public.mc_missions set version = version + 1, updated_at = pg_catalog.now() where id = v_mission.id;

  return public.mc_missions_snapshot();
exception
  when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode = '22023', message = 'Invalid mission command value';
end;
$function$;

-- 5. Update mc_worker_finish (8-arg): 16k output, p_proposed_actions staging, p_library_entry saving.
drop function if exists public.mc_worker_finish(text, uuid, text, text, text, text);

create function public.mc_worker_finish(
  p_key text,
  p_attempt uuid,
  p_output text,
  p_block_reason text,
  p_missing_evidence text default null,
  p_error_code text default null,
  p_proposed_actions jsonb default null,
  p_library_entry jsonb default null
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
  v_library_entry jsonb := null;
  v_lib_title text;
  v_lib_kind text;
  v_lib_content text;
  v_item jsonb;
  v_action_type text;
  v_action_title text;
  v_destination text;
  v_payload jsonb;
  v_checklist text[];
  v_list_id text;
  v_inserted_rev integer;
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
    if v_attempt.run_id is null or p_block_reason is not null or p_missing_evidence is not null
      or pg_catalog.char_length(pg_catalog.btrim(p_output)) not between 1 and 16000 then
      return false;
    end if;
    v_artifact := jsonb_build_object('kind', 'note',
      'reference', 'Hermes run ' || v_attempt.run_id, 'summary', pg_catalog.btrim(p_output));
    v_note := 'Hermes submitted an output for owner review.';
    v_error_code := null;

    if p_library_entry is not null and pg_catalog.jsonb_typeof(p_library_entry) = 'object' then
      v_lib_title := nullif(pg_catalog.btrim(p_library_entry ->> 'title'), '');
      v_lib_kind := p_library_entry ->> 'kind';
      v_lib_content := nullif(pg_catalog.btrim(p_library_entry ->> 'content'), '');

      if pg_catalog.jsonb_typeof(p_library_entry -> 'title') = 'string'
        and pg_catalog.jsonb_typeof(p_library_entry -> 'kind') = 'string'
        and pg_catalog.jsonb_typeof(p_library_entry -> 'content') = 'string'
        and v_lib_title is not null and pg_catalog.char_length(v_lib_title) between 1 and 200
        and v_lib_kind in ('sop', 'artifact')
        and v_lib_content is not null and pg_catalog.char_length(v_lib_content) between 1 and 16000 then
        v_library_entry := jsonb_build_object(
          'title', v_lib_title,
          'kind', v_lib_kind,
          'content', v_lib_content
        );
        if pg_catalog.octet_length(v_library_entry::text) > 20000 then
          v_library_entry := null;
        end if;
      end if;
    end if;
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

  update public.mc_assignments
  set status = case when p_output is null then 'blocked' else 'submitted' end,
    version = version + 1,
    updated_at = clock_timestamp(),
    artifact = coalesce(v_artifact, artifact),
    proposed_library_entry = case when p_output is null then proposed_library_entry else v_library_entry end
  where id = v_assignment.id;

  update public.mc_hermes_attempts
  set status = case when p_output is null then 'blocked' else 'submitted' end,
    finished_at = clock_timestamp(),
    error_code = v_error_code
  where id = p_attempt;

  insert into public.mc_mission_events(mission_id, assignment_id, action, actor, note, artifact)
  values (v_mission, v_assignment.id, case when p_output is null then 'hermes_blocked' else 'hermes_submitted' end,
    v_attempt.profile, v_note, v_artifact);

  if p_output is not null
    and p_proposed_actions is not null
    and pg_catalog.jsonb_typeof(p_proposed_actions) = 'array'
    and pg_catalog.jsonb_array_length(p_proposed_actions) between 1 and 5 then
    for v_item in
      select value from pg_catalog.jsonb_array_elements(p_proposed_actions)
    loop
      if pg_catalog.jsonb_typeof(v_item) is distinct from 'object' then
        continue;
      end if;

      v_action_type := v_item ->> 'actionType';
      if pg_catalog.jsonb_typeof(v_item -> 'actionType') is distinct from 'string'
        or v_action_type not in (
          'clickup_kickoff', 'email_draft', 'invoice_draft', 'crm_update',
          'drive_artifact', 'sheet_row', 'slack_brief', 'contract_send'
        ) then
        continue;
      end if;

      if pg_catalog.jsonb_typeof(v_item -> 'title') is distinct from 'string' then
        continue;
      end if;
      v_action_title := pg_catalog.btrim(v_item ->> 'title');
      if pg_catalog.char_length(v_action_title) not between 1 and 180 or v_action_title ~ '[[:cntrl:]]' then
        continue;
      end if;

      v_destination := null;
      if v_item ? 'destination' and v_item -> 'destination' <> 'null'::jsonb then
        if pg_catalog.jsonb_typeof(v_item -> 'destination') is distinct from 'string' then
          continue;
        end if;
        v_destination := nullif(pg_catalog.btrim(v_item ->> 'destination'), '');
        if v_destination is not null and (
          pg_catalog.char_length(v_destination) > 320 or v_destination ~ '[[:cntrl:]]'
        ) then
          continue;
        end if;
      end if;

      v_payload := null;
      if v_item ? 'payload' and v_item -> 'payload' <> 'null'::jsonb then
        v_payload := v_item -> 'payload';
        if pg_catalog.jsonb_typeof(v_payload) is distinct from 'object'
          or pg_catalog.octet_length(v_payload::text) > 8192 then
          continue;
        end if;
      end if;

      v_checklist := array[v_action_title];
      if v_item ? 'checklist' and v_item -> 'checklist' <> 'null'::jsonb then
        if pg_catalog.jsonb_typeof(v_item -> 'checklist') is distinct from 'array'
          or pg_catalog.jsonb_array_length(v_item -> 'checklist') not between 1 and 40
          or exists (
            select 1 from pg_catalog.jsonb_array_elements(v_item -> 'checklist') c
            where pg_catalog.jsonb_typeof(c) is distinct from 'string'
              or pg_catalog.char_length(pg_catalog.btrim(c #>> '{}')) not between 1 and 300
              or (c #>> '{}') ~ '[[:cntrl:]]'
          ) then
          continue;
        end if;
        select array_agg(pg_catalog.btrim(c #>> '{}') order by ord)
        into v_checklist
        from pg_catalog.jsonb_array_elements(v_item -> 'checklist') with ordinality as t(c, ord);
      end if;

      if v_action_type = 'clickup_kickoff' then
        if not exists (
          select 1 from public.mc_missions m
          join public.mc_assignments a on a.mission_id = m.id
          where m.id = v_mission
            and m.template = 'client_kickoff'
            and a.step_key = 'kickoff_receipt'
            and a.execution_mode = 'external_receipt'
            and a.status = 'ready'
        ) then
          continue;
        end if;
        select list_id into v_list_id from public.mc_proposal_destinations where owner = v_owner;
        if v_list_id is null then
          continue;
        end if;
      else
        v_list_id := 'external';
      end if;

      insert into public.mc_actions (
        mission_id, owner, revision, title, checklist, list_id, action_type, payload, destination
      )
      select
        v_mission,
        v_owner,
        coalesce(max(revision), 0) + 1,
        v_action_title,
        v_checklist,
        v_list_id,
        v_action_type,
        v_payload,
        v_destination
      from public.mc_actions
      where mission_id = v_mission
      on conflict do nothing
      returning revision into v_inserted_rev;

      if found then
        insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
        values (
          v_mission,
          v_assignment.id,
          'action_pending',
          v_attempt.profile,
          pg_catalog.format('%s revision %s · %s',
            case v_action_type
              when 'clickup_kickoff' then 'ClickUp kickoff'
              when 'email_draft' then 'Email draft'
              when 'invoice_draft' then 'Invoice draft'
              when 'crm_update' then 'CRM update'
              when 'drive_artifact' then 'Drive artifact'
              when 'sheet_row' then 'Sheet row'
              when 'slack_brief' then 'Slack brief'
              when 'contract_send' then 'Contract send'
            end,
            v_inserted_rev,
            v_action_title)
        );
      end if;
    end loop;
  end if;

  update public.mc_missions set version = version + 1, updated_at = clock_timestamp() where id = v_mission;
  return true;
end;
$$;

revoke all on function public.mc_worker_finish(text, uuid, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.mc_worker_finish(text, uuid, text, text, text, text, jsonb, jsonb) to anon;

-- 6. Update mc_worker_review_finish to auto-publish proposed_library_entry on acceptance.
create or replace function public.mc_worker_review_finish(p_key text, p_attempt uuid, p_review jsonb) returns boolean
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

    if v_assignment.proposed_library_entry is not null then
      perform public.mc_publish_assignment_library_entry(v_mission, v_assignment, v_attempt.profile);
    end if;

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

-- 7. Fix custom_mission.final_report reviewer ('miku' -> 'nash'), add review transitions for the 4 new templates
-- and swarm_* steps, and pass v_assignment.assignee into mc_worker_context in mc_worker_lease_review.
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
    when m.template = 'outbound_prospecting' and a.step_key = 'research' and a.assignee = 'marketing'
      and count(b.id) = 1 and bool_and(b.step_key = 'outreach' and b.assignee = 'sales-revenue-ops' and b.execution_mode = 'worker')
      then 'qa'
    when m.template = 'outbound_prospecting' and a.step_key = 'outreach' and a.assignee = 'sales-revenue-ops'
      and count(b.id) = 1 and bool_and(b.step_key = 'review' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'pre_call_brief' and a.step_key = 'intel' and a.assignee = 'sales-revenue-ops'
      and count(b.id) = 1 and bool_and(b.step_key = 'brief' and b.assignee = 'miku' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'post_call_proposal' and a.step_key = 'recap' and a.assignee = 'sales-revenue-ops'
      and count(b.id) >= 1 and bool_and(b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'post_call_proposal' and a.step_key in ('scoping', 'pricing')
      and ((a.step_key = 'scoping' and a.assignee = 'delivery-client-ops')
        or (a.step_key = 'pricing' and a.assignee = 'finance-back-office'))
      and count(b.id) = 1 and bool_and(b.step_key = 'proposal' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'support_triage' and a.step_key = 'triage' and a.assignee = 'client-success'
      and count(b.id) = 1 and bool_and(b.step_key = 'diagnose' and b.assignee = 'engineering-data' and b.execution_mode = 'worker')
      then 'qa'
    when m.template = 'support_triage' and a.step_key = 'diagnose' and a.assignee = 'engineering-data'
      and count(b.id) = 1 and bool_and(b.step_key = 'response' and b.assignee = 'nash' and b.execution_mode = 'worker')
      then 'nash'
    when m.template = 'custom_mission' and a.step_key like 'planned_%' and a.execution_mode = 'worker'
      then case when a.assignee = 'qa' then 'nash' else 'qa' end
    when m.template = 'custom_mission' and a.step_key = 'final_report' and a.assignee = 'miku'
      and a.execution_mode = 'worker' and count(b.id) = 0
      then 'nash'
    when a.step_key like 'swarm_%' and a.execution_mode = 'worker'
      and (count(b.id) = 0 or bool_and(b.execution_mode = 'worker'))
      then case
        when a.step_key = 'swarm_synthesis' and a.assignee = 'miku' then 'nash'
        when a.step_key = 'swarm_consolidate' and a.assignee = 'nash' then 'miku'
        when a.step_key = 'swarm_plan' and a.assignee = 'nash' then 'miku'
        when a.assignee = 'qa' then 'nash'
        else 'qa'
      end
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

create or replace function public.mc_worker_lease_review(p_owner uuid, p_profile_status jsonb) returns jsonb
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
    'sourceContext', v_mission.source_context, 'operatingContext', public.mc_worker_context(v_mission, v_assignment.assignee),
    'title', v_assignment.title, 'instructions', v_assignment.instructions,
    'prerequisites', v_evidence, 'priorArtifact', v_assignment.artifact);
end;
$$;

-- 8. Insert 4 new Agency OS mission templates.
insert into public.mc_mission_templates (key, title, objective, definition_of_done, steps)
values
('outbound_prospecting', 'Outbound prospecting', 'Research target accounts, draft personalized outbound messaging, and stage CRM and outreach actions.',
 'Accept account research, personalized outreach sequence, and executive routing summary.',
 '[
   {"key":"research","department":"Marketing","assignee":"marketing","mode":"worker","title":"Research target accounts","instructions":"Identify target accounts, ICP fit signals, buying triggers, and key stakeholder contacts.","requires":[]},
   {"key":"outreach","department":"Sales & Revenue Ops","assignee":"sales-revenue-ops","mode":"worker","title":"Draft outbound sequence","instructions":"Draft personalized outbound emails and stage crm_update and email_draft proposals for owner approval.","requires":["research"]},
   {"key":"review","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Consolidate outbound plan","instructions":"Review ICP alignment, outreach quality, and staged CRM/email actions for owner sign-off.","requires":["outreach"]}
 ]'),
('pre_call_brief', 'Pre-call brief', 'Prepare stakeholder research, commercial context, and a crisp pre-call briefing before a scheduled sales call.',
 'Accept account/attendee intelligence and the consolidated pre-call executive brief.',
 '[
   {"key":"intel","department":"Sales & Revenue Ops","assignee":"sales-revenue-ops","mode":"worker","title":"Gather call and account intel","instructions":"Compile prospect background, call agenda, CRM history, and discovery questions.","requires":[]},
   {"key":"brief","department":"Executive Office","assignee":"miku","mode":"worker","title":"Prepare pre-call brief","instructions":"Synthesize account intel, talking points, and risk flags into an executive pre-call brief and optional slack_brief.","requires":["intel"]}
 ]'),
('post_call_proposal', 'Post-call proposal', 'Turn completed sales call notes into scoped delivery, commercial pricing, and a client-ready proposal package.',
 'Accept call recap, delivery scoping, commercial terms, and consolidated proposal package.',
 '[
   {"key":"recap","department":"Sales & Revenue Ops","assignee":"sales-revenue-ops","mode":"worker","title":"Capture call outcomes and scope","instructions":"Summarize call commitments, buyer requirements, timeline, and source references.","requires":[]},
   {"key":"scoping","department":"Delivery & Client Operations","assignee":"delivery-client-ops","mode":"worker","title":"Scope delivery plan","instructions":"Define deliverables, milestones, dependencies, and delivery risks from the call recap.","requires":["recap"]},
   {"key":"pricing","department":"Finance & Back Office","assignee":"finance-back-office","mode":"worker","title":"Structure pricing and terms","instructions":"Prepare pricing breakdown, payment milestones, and commercial terms from the call recap.","requires":["recap"]},
   {"key":"proposal","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Assemble proposal package","instructions":"Consolidate scope, delivery plan, and pricing into a proposal decision package and stage drive_artifact, contract_send, or email_draft actions as appropriate.","requires":["scoping","pricing"]}
 ]'),
('support_triage', 'Support triage', 'Triage an incoming support ticket, diagnose root cause, and prepare a verified customer response plan.',
 'Accept ticket triage, engineering/delivery diagnosis, and customer response handoff.',
 '[
   {"key":"triage","department":"Client Success","assignee":"client-success","mode":"worker","title":"Triage support ticket","instructions":"Classify severity, affected account/workflow, reproduction notes, and SLA deadline.","requires":[]},
   {"key":"diagnose","department":"Engineering & Data","assignee":"engineering-data","mode":"worker","title":"Diagnose root cause","instructions":"Investigate technical root cause, blast radius, and safe remediation steps.","requires":["triage"]},
   {"key":"response","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Prepare customer response plan","instructions":"Consolidate triage and diagnosis into a customer update and stage email_draft or slack_brief actions for owner approval.","requires":["diagnose"]}
 ]')
on conflict (key) do nothing;

-- 9. Update mc_event_credentials source constraint, mc_ingest_business_event mappings, and mc_schedule_save allowlist.
do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select conname from pg_catalog.pg_constraint
    where conrelid = 'public.mc_event_credentials'::regclass
      and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) like '%source%'
  loop
    execute pg_catalog.format('alter table public.mc_event_credentials drop constraint %I', v_constraint);
  end loop;
end
$$;

alter table public.mc_event_credentials
  add constraint mc_event_credentials_source_check
  check (source in ('crm', 'clickup', 'service', 'incident', 'billing', 'esign', 'onboarding', 'sales', 'support'));

create or replace function public.mc_ingest_business_event(p_owner uuid, p_credential text, p_event jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_credential public.mc_event_credentials%rowtype;
  v_event public.mc_business_events%rowtype;
  v_template public.mc_mission_templates%rowtype;
  v_type text := p_event ->> 'type';
  v_event_id text := p_event ->> 'eventId';
  v_summary text := pg_catalog.btrim(p_event ->> 'summary');
  v_references jsonb := p_event -> 'references';
  v_occurred_at timestamptz;
  v_template_key text;
  v_expected_source text;
  v_priority text;
  v_title text;
  v_mission uuid;
  v_context text;
begin
  if p_owner is null or p_credential is null or p_credential !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '28000', message = 'Invalid intake credential';
  end if;
  select * into v_credential from public.mc_event_credentials
  where owner = p_owner and revoked_at is null
    and key_digest = pg_catalog.sha256(pg_catalog.convert_to(p_credential, 'UTF8'))
  for share;
  if not found then
    raise exception using errcode = '28000', message = 'Invalid intake credential';
  end if;

  if pg_catalog.jsonb_typeof(p_event) is distinct from 'object' or pg_catalog.pg_column_size(p_event) > 8192
    or p_event - array['type', 'eventId', 'occurredAt', 'summary', 'references'] <> '{}'::jsonb
    or pg_catalog.jsonb_typeof(p_event -> 'type') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'eventId') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'occurredAt') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_event -> 'summary') is distinct from 'string'
    or pg_catalog.jsonb_typeof(v_references) is distinct from 'array'
    or v_event_id !~ '^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$'
    or pg_catalog.char_length(v_summary) not between 1 and 1200
    or v_summary ~ '[[:cntrl:]]'
    or p_event ->> 'occurredAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
  then
    raise exception using errcode = '22023', message = 'Invalid business event';
  end if;

  if pg_catalog.jsonb_array_length(v_references) not between 1 and 5 or exists (
    select 1 from pg_catalog.jsonb_array_elements(v_references) r(reference)
    where pg_catalog.jsonb_typeof(r.reference) <> 'string'
      or r.reference #>> '{}' !~ '^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$'
  ) then
    raise exception using errcode = '22023', message = 'Invalid source references';
  end if;
  v_occurred_at := (p_event ->> 'occurredAt')::timestamptz;

  v_template_key := case v_type
    when 'crm.lead_received' then 'lead_review'
    when 'crm.deal_won' then 'client_kickoff'
    when 'crm.proposal_requested' then 'proposal_review'
    when 'crm.scope_changed' then 'scope_change'
    when 'crm.renewal_due' then 'renewal_review'
    when 'clickup.milestone_completed' then 'milestone_billing'
    when 'service.issue_opened' then 'client_issue'
    when 'incident.workflow_failed' then 'automation_recovery'
    when 'billing.payment_received' then 'milestone_billing'
    when 'billing.payment_failed' then 'milestone_billing'
    when 'contract.signed' then 'client_kickoff'
    when 'onboarding.form_submitted' then 'client_kickoff'
    when 'sales.call_booked' then 'pre_call_brief'
    when 'sales.call_completed' then 'post_call_proposal'
    when 'support.ticket_received' then 'support_triage'
  end;
  if v_template_key is null then
    raise exception using errcode = '22023', message = 'Unsupported business event';
  end if;

  v_expected_source := case
    when v_type = 'contract.signed' then 'esign'
    else pg_catalog.split_part(v_type, '.', 1)
  end;

  if v_credential.source <> v_expected_source
    or (v_credential.engagement_id is null and v_template_key not in (
      'lead_review', 'automation_recovery', 'pre_call_brief', 'post_call_proposal', 'support_triage'
    ))
    or (v_credential.engagement_id is not null and not exists (
      select 1 from public.engagements where owner = p_owner and id = v_credential.engagement_id
    )) then
    raise exception using errcode = '42501', message = 'Event is outside the credential scope';
  end if;

  insert into public.mc_business_events (
    owner, engagement_id, source, source_event_id, event_type, occurred_at, summary, source_references
  ) values (
    p_owner, v_credential.engagement_id, v_credential.source, v_event_id, v_type, v_occurred_at, v_summary, v_references
  )
  on conflict (owner, source, engagement_id, source_event_id) do nothing
  returning * into v_event;

  if not found then
    select * into strict v_event from public.mc_business_events
    where owner = p_owner and source = v_credential.source
      and engagement_id is not distinct from v_credential.engagement_id and source_event_id = v_event_id;
    if v_event.event_type <> v_type or v_event.occurred_at <> v_occurred_at
      or v_event.summary <> v_summary or v_event.source_references <> v_references then
      raise exception using errcode = 'MC409', message = 'Event ID already exists with different facts';
    end if;

    return pg_catalog.jsonb_build_object('eventId', v_event.id, 'missionId', v_event.mission_id, 'duplicate', true);
  end if;

  select * into strict v_template from public.mc_mission_templates where key = v_template_key;
  v_priority := case v_type
    when 'billing.payment_failed' then 'high'
    when 'contract.signed' then 'high'
    else 'normal'
  end;
  v_title := case
    when v_type = 'onboarding.form_submitted' then 'Onboarding intake · ' || v_template.title
    else v_template.title
  end;
  v_context := pg_catalog.format(
    E'Reported event: %s (%s)\nOccurred at: %s\nSource references: %s\nReported facts: %s',
    v_type, v_event_id, v_occurred_at,
    (select pg_catalog.string_agg(r.reference, ', ' order by r.position)
      from pg_catalog.jsonb_array_elements_text(v_references) with ordinality as r(reference, position)),
    v_summary
  );

  insert into public.mc_missions (
    owner, engagement_id, request_id, template, title, objective, definition_of_done, source_context, priority
  ) values (
    p_owner, v_credential.engagement_id, v_event.id, v_template.key, v_title,
    v_template.objective, v_template.definition_of_done, v_context, v_priority
  )
  returning id into v_mission;
  perform public.mc_seed_assignments(v_mission, v_template.steps);
  update public.mc_business_events set mission_id = v_mission where id = v_event.id;

  insert into public.mc_mission_events (mission_id, action, actor, note, artifact)
  values (v_mission, 'event_received', v_credential.source, v_type,
    pg_catalog.jsonb_build_object('kind', 'record', 'reference', v_event_id, 'summary', v_summary));

  return pg_catalog.jsonb_build_object('eventId', v_event.id, 'missionId', v_mission, 'duplicate', false);
exception
  when invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode = '22023', message = 'Invalid event time';
end;
$function$;

revoke all on function public.mc_ingest_business_event(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_ingest_business_event(uuid, text, jsonb) to anon;

create or replace function public.mc_schedule_save(p_template text, p_days integer, p_next timestamptz, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if p_template is null or p_template not in (
    'founder_brief', 'weekly_review', 'lead_review', 'milestone_billing',
    'renewal_review', 'outbound_prospecting', 'content_campaign', 'ops_audit'
  )
    or p_days not in (1, 7) or p_next is null or not isfinite(p_next) or p_enabled is null
    then raise exception 'Invalid schedule' using errcode = '22023'; end if;
  insert into public.mc_schedules (owner, template, cadence_days, next_at, enabled)
    values (auth.uid(), p_template, p_days, p_next, p_enabled)
    on conflict (owner, template) do update set cadence_days = excluded.cadence_days, next_at = excluded.next_at, enabled = excluded.enabled;
end;
$$;
