alter table public.mc_worker_keys add column settings_revision integer not null default 1;

create function public.mc_hermes_dispatch_settings() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('revision', settings_revision, 'dispatchPaused', dispatch_paused,
    'maxConcurrent', max_concurrent, 'dailyTokenBudget', daily_token_budget,
    'dailyCostBudgetUsd', daily_cost_budget_usd)
  from public.mc_worker_keys where owner = auth.uid()
$$;

create function public.mc_hermes_dispatch_save(
  p_revision integer,
  p_paused boolean,
  p_max_concurrent integer,
  p_daily_token_budget bigint,
  p_daily_cost_budget_usd numeric
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_settings public.mc_worker_keys;
begin
  if v_owner is null then raise insufficient_privilege; end if;
  if p_revision is null or p_revision < 1 or p_paused is null
    or p_max_concurrent is null or p_max_concurrent not between 1 and 5
    or (p_daily_token_budget is not null and p_daily_token_budget not between 1 and 100000000000)
    or (p_daily_cost_budget_usd is not null and (
      p_daily_cost_budget_usd not between 0.000001 and 1000000 or
      scale(p_daily_cost_budget_usd) > 6
    )) then
    raise exception 'Invalid Hermes dispatch settings' using errcode = '22023';
  end if;

  update public.mc_worker_keys
  set dispatch_paused = p_paused, max_concurrent = p_max_concurrent,
    daily_token_budget = p_daily_token_budget, daily_cost_budget_usd = p_daily_cost_budget_usd,
    settings_revision = settings_revision + 1
  where owner = v_owner and settings_revision = p_revision returning * into v_settings;

  if not found then
    if exists (select 1 from public.mc_worker_keys where owner = v_owner) then
      raise exception 'Hermes dispatch settings changed' using errcode = 'MC409';
    end if;
    raise exception 'Hermes worker is not provisioned' using errcode = 'P0002';
  end if;

  return jsonb_build_object('revision', v_settings.settings_revision, 'dispatchPaused', v_settings.dispatch_paused,
    'maxConcurrent', v_settings.max_concurrent, 'dailyTokenBudget', v_settings.daily_token_budget,
    'dailyCostBudgetUsd', v_settings.daily_cost_budget_usd);
end;
$$;

revoke all on function public.mc_hermes_dispatch_settings() from public, anon, authenticated;
revoke all on function public.mc_hermes_dispatch_save(integer,boolean,integer,bigint,numeric) from public, anon, authenticated;
grant execute on function public.mc_hermes_dispatch_settings() to authenticated;
grant execute on function public.mc_hermes_dispatch_save(integer,boolean,integer,bigint,numeric) to authenticated;
