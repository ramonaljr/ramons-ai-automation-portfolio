-- Tools registry switches and the Runs list.
-- 1. mc_tool_switches lets the owner switch a tool off in the database without a code change.
--    A tool with no row is on. The table is not reachable by API roles; owners use the RPCs below.
-- 2. mc_runs_recent lists the newest Hermes attempts with their steps, tokens and USD. Attempts are
--    not readable by the owner session, so this definer function returns only the caller's own rows.

create table public.mc_tool_switches (
  owner uuid not null references auth.users(id) on delete cascade,
  tool_id text not null check (tool_id ~ '^[a-z0-9_]{2,60}$'),
  enabled boolean not null,
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (owner, tool_id)
);

alter table public.mc_tool_switches enable row level security;
revoke all on public.mc_tool_switches from public, anon, authenticated;

create function public.mc_tool_switches_get() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  return coalesce((
    select pg_catalog.jsonb_object_agg(s.tool_id, s.enabled)
    from public.mc_tool_switches s
    where s.owner = v_owner
  ), '{}'::jsonb);
end;
$$;

create function public.mc_tool_switch_set(p_tool text, p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_tool is null or p_tool !~ '^[a-z0-9_]{2,60}$' or p_enabled is null then
    raise exception 'Invalid tool switch' using errcode = '22023';
  end if;

  insert into public.mc_tool_switches (owner, tool_id, enabled, updated_at)
  values (v_owner, p_tool, p_enabled, pg_catalog.now())
  on conflict (owner, tool_id) do update set enabled = excluded.enabled, updated_at = excluded.updated_at;

  return public.mc_tool_switches_get();
end;
$$;

create function public.mc_runs_recent(p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  return coalesce((
    select pg_catalog.jsonb_agg(row_data order by started_at desc)
    from (
      select r.started_at, pg_catalog.jsonb_build_object(
        'id', r.id,
        'missionId', m.id,
        'missionTitle', m.title,
        'assignmentId', a.id,
        'stepTitle', a.title,
        'profile', r.profile,
        'purpose', r.purpose,
        'status', case
          when r.status in ('leased', 'running') and r.lease_until <= pg_catalog.now() then 'expired'
          when r.status in ('leased', 'running') and r.assignment_version <> a.version then 'superseded'
          else r.status end,
        'startedAt', r.started_at,
        'finishedAt', r.finished_at,
        'tokensIn', r.tokens_in,
        'tokensOut', r.tokens_out,
        'tokensTotal', r.tokens_total,
        'costUsd', r.cost_usd,
        'billingSource', r.billing_source,
        'model', r.usage ->> 'model'
      ) as row_data
      from public.mc_hermes_attempts r
      join public.mc_assignments a on a.id = r.assignment_id
      join public.mc_missions m on m.id = a.mission_id
      where m.owner = v_owner
      order by r.started_at desc
      limit v_limit
    ) recent
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mc_tool_switches_get() from public, anon;
revoke all on function public.mc_tool_switch_set(text, boolean) from public, anon;
revoke all on function public.mc_runs_recent(integer) from public, anon;
grant execute on function public.mc_tool_switches_get() to authenticated;
grant execute on function public.mc_tool_switch_set(text, boolean) to authenticated;
grant execute on function public.mc_runs_recent(integer) to authenticated;
