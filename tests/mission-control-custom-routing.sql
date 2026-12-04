\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'), ('10000000-0000-4000-8000-000000000002') on conflict do nothing;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
insert into public.engagements(id,owner,client,project) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Client A','Project A'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Client B','Project B') on conflict do nothing;
select public.mc_mission_apply('{"action":"create","requestId":"30000000-0000-4000-8000-000000000001","template":"custom_mission","engagementId":"20000000-0000-4000-8000-000000000001","objective":"Draft an internal launch plan"}'::jsonb);
do $$
declare m uuid; a uuid; v integer; result jsonb; item uuid; current_version integer;
begin
 select id into strict m from public.mc_missions where request_id='30000000-0000-4000-8000-000000000001';
 select id into strict a from public.mc_assignments where mission_id=m and step_key='route_plan';
 if (select count(*) from public.mc_assignments where mission_id=m) <> 1 then raise exception 'unexpected initial assignments'; end if;
 update public.mc_assignments set status='submitted', artifact=jsonb_build_object('kind','note','reference','test','summary','{"steps":[{"profile":"evil","title":"Bad","instructions":"Bad","dependsOn":[]}]}') where id=a;
 select version into v from public.mc_assignments where id=a;
 begin
   perform public.mc_mission_apply(jsonb_build_object('action','accept','missionId',m,'assignmentId',a,'expectedVersion',v));
   raise exception 'invalid plan accepted';
 exception when sqlstate '22023' then null; end;
 if (select status from public.mc_assignments where id=a) <> 'submitted' or (select count(*) from public.mc_assignments where mission_id=m) <> 1 then raise exception 'invalid plan was not rolled back'; end if;
 update public.mc_assignments set artifact=jsonb_build_object('kind','note','reference','test','summary','{"steps":[{"profile":"marketing","title":"Bad","instructions":"Bad","dependsOn":[1]}]}') where id=a;
 begin
   perform public.mc_mission_apply(jsonb_build_object('action','accept','missionId',m,'assignmentId',a,'expectedVersion',v));
   raise exception 'cyclic plan accepted';
 exception when sqlstate '22023' then null; end;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
 begin
   perform public.mc_mission_apply(jsonb_build_object('action','accept','missionId',m,'assignmentId',a,'expectedVersion',v));
   raise exception 'other owner accepted plan';
 exception when sqlstate 'P0002' then null; end;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
 update public.mc_assignments set artifact=jsonb_build_object('kind','note','reference','test','summary','{"steps":[{"profile":"marketing","title":"Research","instructions":"Draft positioning","dependsOn":[]},{"profile":"qa","title":"Review","instructions":"Review draft","dependsOn":[1]}]}') where id=a;
 perform public.mc_mission_apply(jsonb_build_object('action','accept','missionId',m,'assignmentId',a,'expectedVersion',v));
 if (select count(*) from public.mc_assignments where mission_id=m) <> 4 then raise exception 'plan did not create tasks'; end if;
 if (select status from public.mc_assignments where mission_id=m and step_key='planned_1') <> 'ready' or (select status from public.mc_assignments where mission_id=m and step_key='planned_2') <> 'waiting' or (select assignee from public.mc_assignments where mission_id=m and step_key='final_report') <> 'miku' then raise exception 'wrong routing'; end if;
 if exists(select 1 from public.mc_assignments where mission_id=m and execution_mode='external_receipt') then raise exception 'external authority introduced'; end if;
 perform public.mc_library_apply('{"action":"create","engagementId":null,"title":"Global SOP","kind":"sop","content":"General guidance"}'::jsonb);
 perform public.mc_library_apply('{"action":"create","engagementId":"20000000-0000-4000-8000-000000000002","title":"Other client","kind":"sop","content":"Private other client"}'::jsonb);
 perform public.mc_library_apply('{"action":"create","engagementId":"20000000-0000-4000-8000-000000000001","title":"Matching SOP","kind":"sop","content":"Matching guidance"}'::jsonb);
 select i.id,i.current_version into item,current_version from public.mc_library_items i where i.engagement_id='20000000-0000-4000-8000-000000000001' and i.owner=auth.uid() limit 1;
 perform public.mc_library_apply(jsonb_build_object('action','save','id',item,'expectedVersion',current_version,'title','New version','kind','sop','content','Updated guidance'));
 perform public.mc_library_apply(jsonb_build_object('action','restore','id',item,'expectedVersion',current_version+1,'version',1));
 if (select count(*) from public.mc_library_versions where item_id=item) <> 3 then raise exception 'library revisions lost'; end if;
 result := public.mc_worker_continuity(m);
 if result::text not like '%Global SOP%' or result::text not like '%Matching SOP%' or result::text like '%Other client%' then raise exception 'library scope leaked: %', result; end if;
end $$;
rollback;
