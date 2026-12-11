\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select (public.cd_apply('{"action":"set_ingest_key","key":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'))->>'ingestKeySet';
select jsonb_array_length(public.cd_apply('{"action":"lead_add","name":"Jo","company":"Acme"}')->'leads');
reset role;
set role anon;
select public.cd_lead_ingest('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','{"leadKey":"form:1","name":"Ann","source":"tally"}');
select public.cd_lead_ingest('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','{"leadKey":"form:1","name":"Ann again"}');
do $$ begin perform public.cd_lead_ingest('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb','{"leadKey":"x","name":"x"}'); raise exception 'should fail'; exception when insufficient_privilege then raise notice 'bad key refused'; end $$;
do $$ begin perform public.cd_snapshot(); raise exception 'anon read'; exception when insufficient_privilege then raise notice 'anon snapshot refused'; end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select jsonb_array_length(public.cd_snapshot()->'leads') as leads;
select public.cd_apply(jsonb_build_object('action','lead_to_outreach','id',(select l->>'id' from jsonb_array_elements(public.cd_snapshot()->'leads') l where l->>'leadKey'='form:1')))->'outreach'->0->>'name';
select public.cd_apply('{"action":"scorecard_save","day":"2026-12-11","outreachSent":5,"replies":1}')->'scorecard'->0->>'outreachSent';
select public.cd_apply('{"action":"upwork_save","jobTitle":"n8n build","jobUrl":"https://www.upwork.com/jobs/1","connects":12}')->'upwork'->0->>'jobTitle';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
select jsonb_array_length(public.cd_snapshot()->'leads') as other_owner_leads;
do $$ begin perform 1 from public.cd_leads; raise exception 'table readable'; exception when insufficient_privilege then raise notice 'table refused'; end $$;
-- 20261211000700: delete a lead; a won lead or outreach row becomes a Client Desk client once.
-- (Supabase grants authenticated table access; the local harness does not, so grant reads for the checks.)
reset role;
grant select on public.engagements to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$
declare v_lead text; v_eng text; v_eng2 text; v_snap jsonb; v_out text;
begin
  v_snap := public.cd_apply('{"action":"lead_add","name":"Bea","company":"Bea Bakery"}');
  select l->>'id' into v_lead from jsonb_array_elements(v_snap->'leads') l where l->>'name' = 'Bea';
  v_snap := public.cd_apply(jsonb_build_object('action','lead_to_outreach','id',v_lead));
  v_snap := public.cd_apply(jsonb_build_object('action','lead_to_client','id',v_lead));
  select l->>'engagementId' into v_eng from jsonb_array_elements(v_snap->'leads') l where l->>'id' = v_lead;
  if v_eng is null then raise exception 'no client made'; end if;
  if (select l->>'status' from jsonb_array_elements(v_snap->'leads') l where l->>'id' = v_lead) <> 'won' then raise exception 'lead not won'; end if;
  if (select o->>'engagementId' from jsonb_array_elements(v_snap->'outreach') o where o->>'leadId' = v_lead) <> v_eng then raise exception 'outreach not linked'; end if;
  if (select client from public.engagements where id = v_eng::uuid) <> 'Bea Bakery' then raise exception 'client name wrong'; end if;
  -- Pressing again keeps the same client.
  v_snap := public.cd_apply(jsonb_build_object('action','lead_to_client','id',v_lead));
  select l->>'engagementId' into v_eng2 from jsonb_array_elements(v_snap->'leads') l where l->>'id' = v_lead;
  if v_eng2 <> v_eng then raise exception 'second client made'; end if;
  select o->>'id' into v_out from jsonb_array_elements(v_snap->'outreach') o where o->>'leadId' = v_lead;
  v_snap := public.cd_apply(jsonb_build_object('action','outreach_to_client','id',v_out));
  if (select count(*) from public.engagements where client = 'Bea Bakery') <> 1 then raise exception 'outreach made another client'; end if;
  -- Delete the lead: outreach keeps its row, the client stays.
  v_snap := public.cd_apply(jsonb_build_object('action','lead_delete','id',v_lead));
  if exists(select 1 from jsonb_array_elements(v_snap->'leads') l where l->>'id' = v_lead) then raise exception 'lead not deleted'; end if;
  if (select o->>'leadId' from jsonb_array_elements(v_snap->'outreach') o where o->>'id' = v_out) is not null then raise exception 'outreach still points at deleted lead'; end if;
  begin
    perform public.cd_apply(jsonb_build_object('action','lead_delete','id',v_lead));
    raise exception 'second delete passed';
  exception when no_data_found then null;
  end;
  raise notice 'delete and client checks passed';
end $$;
-- Another owner cannot touch these rows.
reset role;
select set_config('test.outreach_id', (select id::text from public.cd_outreach limit 1), false);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ begin
  perform public.cd_apply(jsonb_build_object('action','outreach_to_client','id',current_setting('test.outreach_id')));
  raise exception 'other owner made client';
exception when no_data_found then raise notice 'other owner refused';
end $$;
do $$ begin
  perform public.cd_apply(jsonb_build_object('action','lead_delete','id',gen_random_uuid()));
  raise exception 'missing lead deleted';
exception when no_data_found then raise notice 'missing lead refused';
end $$;
