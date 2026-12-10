\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select public.mc_subscription_save('{"name":"Google One AI Pro","amountMinor":110000,"currency":"PHP","cadence":"monthly","covers":["ai_assistant","cloud_storage","ai_assistant"]}') ? 'id' as saved;
select public.mc_subscription_rate_set(57.5)->>'usdRate' as rate;
select jsonb_array_length(public.mc_subscriptions_get()->'items') as items, public.mc_subscriptions_get()->'items'->0->'covers' as covers;
do $$ begin perform public.mc_subscription_save('{"name":"Bad","amountMinor":100,"currency":"PHP","cadence":"monthly","covers":["bank"]}'); raise exception 'bad cover saved'; exception when check_violation then raise notice 'bad cover refused'; end $$;
do $$ begin perform public.mc_subscription_save('{"name":"Bad","amountMinor":0,"currency":"PHP","cadence":"monthly","covers":["music"]}'); raise exception 'zero saved'; exception when check_violation then raise notice 'zero price refused'; end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
select jsonb_array_length(public.mc_subscriptions_get()->'items') as other_owner_items, public.mc_subscriptions_get()->'usdRate' as other_rate;
do $$ declare v uuid; begin
  select id into v from public.mc_subscriptions limit 1; raise exception 'table readable';
exception when insufficient_privilege then raise notice 'table refused'; end $$;
reset role;
do $$ declare v uuid; begin
  select id into v from public.mc_subscriptions limit 1;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  perform public.mc_subscription_delete(v); raise exception 'other owner deleted';
exception when sqlstate 'P0002' then raise notice 'other owner delete refused'; end $$;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $$ begin perform public.mc_subscriptions_get(); raise exception 'anon read'; exception when insufficient_privilege then raise notice 'anon refused'; end $$;
