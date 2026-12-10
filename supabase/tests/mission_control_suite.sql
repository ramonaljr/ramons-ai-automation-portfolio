\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select public.mc_suite_project_save('{"name":"n8n starter kit","offer":"Five ready n8n flows","priceMinor":99900,"currency":"PHP","stage":"build","spendCapMinor":200000}') ? 'id' as saved;
select public.mc_suite_spend_add((select (p->>'id')::uuid from jsonb_array_elements(public.mc_suite_get()) p limit 1), 150000, 'Ads test')->>'spentMinor' as spent;
do $$ begin
  perform public.mc_suite_spend_add((select (p->>'id')::uuid from jsonb_array_elements(public.mc_suite_get()) p limit 1), 60000, 'Too much');
  raise exception 'cap passed';
exception when sqlstate 'P0001' then raise notice 'over cap refused'; end $$;
select (public.mc_suite_get()->0->>'spentMinor')::bigint as spent_after, jsonb_array_length(public.mc_suite_get()->0->'spend') as spend_rows;
do $$ begin perform public.mc_suite_project_save('{"name":"x","offer":"y","currency":"PHP","stage":"secret"}'); raise exception 'bad stage'; exception when check_violation then raise notice 'bad stage refused'; end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
select jsonb_array_length(public.mc_suite_get()) as other_owner_projects;
reset role;
do $$ declare v uuid; begin
  select id into v from public.mc_suite_projects limit 1;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  perform public.mc_suite_spend_add(v, 100, 'sneaky'); raise exception 'other owner spend';
exception when sqlstate 'P0002' then raise notice 'other owner spend refused'; end $$;
do $$ declare v uuid; begin
  select id into v from public.mc_suite_projects limit 1;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  perform public.mc_suite_project_save(jsonb_build_object('id',v,'name','taken','offer','taken','currency','PHP','stage','build'));
  raise exception 'other owner edit';
exception when sqlstate 'P0002' then raise notice 'other owner edit refused'; end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ begin perform 1 from public.mc_suite_spend; raise exception 'table readable'; exception when insufficient_privilege then raise notice 'table refused'; end $$;
