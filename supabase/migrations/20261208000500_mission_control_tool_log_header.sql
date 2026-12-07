-- The n8n Agent Tools runner keeps its tool-log key in an n8n Header Auth credential, which can
-- only set a request header. This wrapper reads the key from the x-mc-tool-log-key header and
-- applies the same checks as mc_tool_log_insert. The key is never accepted in the body here.
create or replace function public.mc_tool_log_record(p_owner uuid, p_call jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_headers jsonb;
begin
  begin
    v_headers := pg_catalog.current_setting('request.headers', true)::jsonb;
  exception when others then
    v_headers := null;
  end;

  return public.mc_tool_log_insert(p_owner, v_headers ->> 'x-mc-tool-log-key', p_call);
end;
$function$;

revoke all on function public.mc_tool_log_record(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mc_tool_log_record(uuid, jsonb) to anon;
