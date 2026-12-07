-- Gap 8: owner-only "Retry with agent" for a blocked worker step.
-- Unlike the generic 'retry' action inside mc_mission_apply, this RPC requires a written
-- reason, so every recovery leaves an explicit decision row in the audit timeline.
create function public.mc_assignment_retry_blocked(p_command jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_mission public.mc_missions%rowtype;
  v_assignment public.mc_assignments%rowtype;
  v_reason text := pg_catalog.btrim(p_command ->> 'reason');
  v_version integer;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if pg_catalog.jsonb_typeof(p_command) is distinct from 'object' or pg_catalog.pg_column_size(p_command) > 8192 then
    raise exception using errcode = '22023', message = 'Invalid retry command';
  end if;

  v_version := (p_command ->> 'expectedVersion')::integer;
  if v_reason is null or pg_catalog.char_length(v_reason) not between 1 and 3000
    or v_version is null or v_version < 1 then
    raise exception using errcode = '22023', message = 'A reason and version are required';
  end if;

  select * into v_mission from public.mc_missions
  where owner = v_owner and id = (p_command ->> 'missionId')::uuid for update;
  if not found then raise exception using errcode = 'P0002', message = 'Mission not found'; end if;

  select * into v_assignment from public.mc_assignments
  where mission_id = v_mission.id and id = (p_command ->> 'assignmentId')::uuid for update;
  if not found then raise exception using errcode = 'P0002', message = 'Assignment not found'; end if;

  if v_mission.lifecycle <> 'active' or v_assignment.version <> v_version
    or v_assignment.execution_mode <> 'worker' or v_assignment.status <> 'blocked' then
    raise exception using errcode = 'MC409', message = 'Only a blocked worker step can be retried';
  end if;

  update public.mc_assignments
  set status = 'ready', version = version + 1, updated_at = pg_catalog.now()
  where id = v_assignment.id;

  update public.mc_missions set version = version + 1, updated_at = pg_catalog.now() where id = v_mission.id;

  insert into public.mc_mission_events (mission_id, assignment_id, action, actor, note)
  values (v_mission.id, v_assignment.id, 'retry', 'owner', v_reason);

  return public.mc_missions_snapshot();
exception
  when invalid_text_representation or numeric_value_out_of_range then
    raise exception using errcode = '22023', message = 'Invalid retry command';
end;
$function$;

revoke all on function public.mc_assignment_retry_blocked(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_assignment_retry_blocked(jsonb) to authenticated;
