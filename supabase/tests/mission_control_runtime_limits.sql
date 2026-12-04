-- Run after migrations 001, 002 and 009. Test data is rolled back.
begin;

do $test$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_key text := repeat('c', 64);
  v_settings jsonb;
begin
  if has_function_privilege('anon', 'public.mc_hermes_dispatch_save(integer,boolean,integer,bigint,numeric)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.mc_hermes_dispatch_save(integer,boolean,integer,bigint,numeric)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.mc_worker_keys', 'UPDATE') then
    raise exception 'Invalid dispatch settings grants';
  end if;

  insert into auth.users(id) values (v_owner), (v_other);
  insert into public.mc_worker_keys(owner, key_digest) values (v_owner, sha256(convert_to(v_key,'UTF8')));

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  if public.mc_hermes_dispatch_settings() is not null then raise exception 'Cross-owner settings leak'; end if;
  begin
    perform public.mc_hermes_dispatch_save(1,true,1,1000,1);
    raise exception 'Unprovisioned owner wrote dispatch settings';
  exception when no_data_found then null;
  end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_settings := public.mc_hermes_dispatch_settings();
  if v_settings ->> 'revision' is distinct from '1' or v_settings ? 'keyDigest' then
    raise exception 'Default dispatch settings missing or leaked credential';
  end if;

  v_settings := public.mc_hermes_dispatch_save(1,true,3,1000,1.25);
  if v_settings ->> 'revision' is distinct from '2' or v_settings ->> 'dispatchPaused' is distinct from 'true'
    or v_settings ->> 'maxConcurrent' is distinct from '3' or v_settings ->> 'dailyTokenBudget' is distinct from '1000'
    or v_settings ->> 'dailyCostBudgetUsd' is distinct from '1.25' then
    raise exception 'Dispatch options were not saved';
  end if;

  begin
    perform public.mc_hermes_dispatch_save(1,false,1,null,null);
    raise exception 'A stale save overwrote new settings';
  exception when sqlstate 'MC409' then null;
  end;

  v_settings := public.mc_hermes_dispatch_save(2,false,3,null,null);
  if v_settings ->> 'dailyTokenBudget' is not null or v_settings ->> 'dailyCostBudgetUsd' is not null then
    raise exception 'Could not clear dispatch budgets';
  end if;
end;
$test$;

rollback;
