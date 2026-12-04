-- A custom mission starts with one internal planning assignment. The JSON plan
-- is untrusted until the owner accepts it; only fixed internal profiles are allowed.
insert into public.mc_mission_templates(key, title, objective, definition_of_done, steps)
values ('custom_mission', 'Custom mission', 'Develop and carry out an internal plan for the owner objective.',
  'Accepted specialist outputs and a final owner report.',
  '[{"key":"route_plan","department":"Chief of Staff","assignee":"nash","mode":"worker","title":"Propose an internal mission plan","instructions":"Return only JSON: {\"steps\":[{\"profile\":\"sales-revenue-ops\",\"title\":\"...\",\"instructions\":\"...\",\"dependsOn\":[]}]}. Propose 1 to 5 internal-only specialist steps. Allowed profiles: sales-revenue-ops, delivery-client-ops, finance-back-office, marketing, client-success, engineering-data, qa, operations. dependsOn contains unique 1-based indexes of earlier proposed steps only. Do not propose external actions, tool calls, sending messages, approvals, or a final report; Miku will compile the final report automatically. Keep the whole JSON under 2000 characters.","requires":[]}]'::jsonb)
on conflict (key) do nothing;

create function public.mc_materialize_custom_plan() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_mission public.mc_missions%rowtype; v_plan jsonb; v_steps jsonb; v_step jsonb;
  v_i integer; v_dep jsonb; v_index integer; v_profile text; v_department text;
  v_id uuid; v_ids uuid[] := array[]::uuid[]; v_seen integer[]; v_last uuid;
begin
  if new.step_key <> 'route_plan' or old.status <> 'submitted' or new.status <> 'accepted' then return new; end if;
  select * into v_mission from public.mc_missions where id = new.mission_id;
  if v_mission.template <> 'custom_mission' then return new; end if;
  if auth.uid() is distinct from v_mission.owner then raise exception 'Owner review required' using errcode='42501'; end if;
  if exists (select 1 from public.mc_assignments where mission_id = new.mission_id and step_key <> 'route_plan') then
    raise exception 'Plan already materialized' using errcode='MC409';
  end if;
  begin v_plan := (new.artifact->>'summary')::jsonb;
  exception when others then raise exception 'Invalid plan JSON' using errcode='22023'; end;
  if pg_catalog.jsonb_typeof(v_plan) is distinct from 'object' or v_plan - 'steps' <> '{}'::jsonb
    or pg_catalog.jsonb_typeof(v_plan->'steps') is distinct from 'array' then
    raise exception 'Invalid plan structure' using errcode='22023';
  end if;
  v_steps := v_plan->'steps';
  if pg_catalog.jsonb_array_length(v_steps) not between 1 and 5 then raise exception 'Invalid plan size' using errcode='22023'; end if;
  for v_i in 1..pg_catalog.jsonb_array_length(v_steps) loop
    v_step := v_steps->(v_i-1);
    if pg_catalog.jsonb_typeof(v_step) is distinct from 'object'
      or v_step - array['profile','title','instructions','dependsOn'] <> '{}'::jsonb
      or pg_catalog.jsonb_typeof(v_step->'profile') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_step->'title') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_step->'instructions') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_step->'dependsOn') is distinct from 'array'
      or pg_catalog.char_length(pg_catalog.btrim(v_step->>'title')) not between 1 and 120
      or pg_catalog.char_length(pg_catalog.btrim(v_step->>'instructions')) not between 1 and 500
      or pg_catalog.jsonb_array_length(v_step->'dependsOn') > 4 then
      raise exception 'Invalid plan step' using errcode='22023';
    end if;
    v_profile := v_step->>'profile';
    v_department := case v_profile when 'sales-revenue-ops' then 'Sales & Revenue Ops'
      when 'delivery-client-ops' then 'Delivery & Client Operations' when 'finance-back-office' then 'Finance & Back Office'
      when 'qa' then 'Quality Assurance' when 'operations' then 'Operations' when 'marketing' then 'Marketing' when 'client-success' then 'Client Success' when 'engineering-data' then 'Engineering & Data' end;
    if v_department is null then raise exception 'Profile not allowed' using errcode='22023'; end if;
    v_seen := array[]::integer[];
    for v_dep in select value from pg_catalog.jsonb_array_elements(v_step->'dependsOn') loop
      if pg_catalog.jsonb_typeof(v_dep) <> 'number' or v_dep::text !~ '^[1-5]$' then raise exception 'Invalid dependency' using errcode='22023'; end if;
      v_index := (v_dep::text)::integer;
      if v_index >= v_i or v_index = any(v_seen) then raise exception 'Invalid dependency order' using errcode='22023'; end if;
      v_seen := pg_catalog.array_append(v_seen, v_index);
    end loop;
    insert into public.mc_assignments(mission_id,step_key,position,department,assignee,title,instructions,execution_mode,status,due_at)
    values (new.mission_id, 'planned_' || v_i, v_i+1, v_department, v_profile, pg_catalog.btrim(v_step->>'title'),
      pg_catalog.btrim(v_step->>'instructions') || E'\nInternal draft only. Do not take external actions or send messages.',
      'worker', case when pg_catalog.cardinality(v_seen)=0 then 'ready' else 'waiting' end, v_mission.due_at) returning id into v_id;
    insert into public.mc_assignment_dependencies(mission_id,assignment_id,prerequisite_id) values(new.mission_id,v_id,new.id);
    foreach v_index in array v_seen loop
      insert into public.mc_assignment_dependencies(mission_id,assignment_id,prerequisite_id) values(new.mission_id,v_id,v_ids[v_index]);
    end loop;
    v_ids := pg_catalog.array_append(v_ids, v_id);
  end loop;
  insert into public.mc_assignments(mission_id,step_key,position,department,assignee,title,instructions,execution_mode,status,due_at)
  values(new.mission_id,'final_report',pg_catalog.jsonb_array_length(v_steps)+2,'Executive Business Partner','miku',
    'Prepare final owner report','Summarize accepted specialist outputs, evidence, open questions, and next decisions for the owner. Internal draft only.',
    'worker','waiting',v_mission.due_at) returning id into v_last;
  foreach v_id in array v_ids loop
    insert into public.mc_assignment_dependencies(mission_id,assignment_id,prerequisite_id) values(new.mission_id,v_last,v_id);
  end loop;
  insert into public.mc_mission_events(mission_id,assignment_id,action,actor,note)
  values(new.mission_id,new.id,'plan_materialized','control_plane','Owner accepted the internal plan; specialist assignments and final report were created.');
  return new;
end $$;
revoke all on function public.mc_materialize_custom_plan() from public, anon, authenticated, service_role;
create trigger mc_custom_plan_on_accept after update of status on public.mc_assignments
for each row when (old.status is distinct from new.status) execute function public.mc_materialize_custom_plan();
