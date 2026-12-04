-- Each due occurrence is consumed in the same transaction as its mission and assignment graph.
create table public.mc_schedules (
  id uuid primary key default gen_random_uuid(), owner uuid not null references auth.users(id) on delete cascade,
  template text not null references public.mc_mission_templates(key), cadence_days integer not null check (cadence_days in (1,7)),
  enabled boolean not null default true, next_at timestamptz not null, last_at timestamptz,
  last_mission uuid references public.mc_missions(id), unique(owner,template)
);
create table public.mc_proposal_destinations (
  owner uuid primary key references auth.users(id) on delete cascade,
  list_id text not null check (list_id ~ '^[0-9]{1,32}$')
);
alter table public.mc_schedules enable row level security;
alter table public.mc_proposal_destinations enable row level security;
revoke all on public.mc_schedules, public.mc_proposal_destinations from public,anon,authenticated;
grant select on public.mc_schedules,public.mc_proposal_destinations to authenticated;
create policy mc_schedule_owner on public.mc_schedules for select to authenticated using (owner=auth.uid());
create policy mc_dest_owner on public.mc_proposal_destinations for select to authenticated using (owner=auth.uid());

create function public.mc_schedule_save(p_template text,p_days integer,p_next timestamptz,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if p_template is null or p_template not in ('founder_brief','weekly_review','lead_review','milestone_billing','renewal_review')
    or p_days not in (1,7) or p_next is null or not isfinite(p_next) or p_enabled is null
    then raise exception 'Invalid schedule' using errcode='22023'; end if;
  insert into public.mc_schedules (owner,template,cadence_days,next_at,enabled)
    values(auth.uid(),p_template,p_days,p_next,p_enabled)
    on conflict(owner,template) do update set cadence_days=excluded.cadence_days,next_at=excluded.next_at,enabled=excluded.enabled;
end;
$$;

create function public.mc_proposal_destination_save(p_key text,p_list text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.mc_kickoff_key_valid(p_key),false) then raise insufficient_privilege; end if;
  if p_list is null then delete from public.mc_proposal_destinations where owner=auth.uid(); return; end if;
  insert into public.mc_proposal_destinations values(auth.uid(),p_list)
    on conflict(owner) do update set list_id=excluded.list_id;
end;
$$;

-- Stage a proposal from accepted Delivery evidence. Only an owner decision authorizes dispatch.
create function public.mc_stage_kickoff_proposal()
returns trigger language plpgsql security definer set search_path='' as $$
declare m public.mc_missions; destination text; draft text; items text[]; title text;
begin
  if new.step_key<>'kickoff_receipt' or new.status<>'ready' or old.status='ready' then return new; end if;
  select * into m from public.mc_missions where id=new.mission_id;
  select list_id into destination from public.mc_proposal_destinations where owner=m.owner;
  if destination is null then return new; end if;
  select artifact->>'summary' into draft from public.mc_assignments
    where mission_id=m.id and step_key='checklist' and status='accepted';
  select array_agg(trim(line) order by pos) into items from regexp_split_to_table(draft,E'\n') with ordinality as lines(line,pos)
    where trim(line)<>'';
  if coalesce(cardinality(items),0) not between 1 and 40 or exists(select 1 from unnest(items) i where length(i)>300 or i ~ '[[:cntrl:]]') then return new; end if;
  title := left('Kickoff · '||m.title,180);
  insert into public.mc_actions(mission_id,owner,revision,title,checklist,list_id)
    values(m.id,m.owner,1,title,items,destination) on conflict do nothing;
  if found then insert into public.mc_mission_events(mission_id,action,actor,note)
    values(m.id,'action_pending','Mission Control','Prepared a ClickUp proposal from the accepted delivery checklist.'); end if;
  return new;
end;
$$;
create trigger mc_stage_kickoff after update of status on public.mc_assignments
  for each row when (new.step_key='kickoff_receipt' and new.status='ready') execute function public.mc_stage_kickoff_proposal();

create function public.mc_worker_tick_schedules(p_key text) returns integer
language plpgsql security definer set search_path='' as $$
declare o uuid:=public.mc_worker_owner(p_key); s public.mc_schedules; t public.mc_mission_templates;
  disp timestamptz := clock_timestamp(); mid uuid; count_created integer:=0; context_text text;
begin
  if o is null then raise insufficient_privilege; end if;
  for s in select * from public.mc_schedules where owner=o and enabled and next_at<=disp order by next_at limit 10 for update skip locked loop
    select * into strict t from public.mc_mission_templates where key=s.template;
    select left(string_agg(format('%s [%s] %s · %s%s',x.title,x.step_key,x.status,x.assignee,
      case when x.due_at is not null then ' · due '||x.due_at::text else '' end), E'\n'),3000)
    into context_text from (select m.title,a.step_key,a.status,a.assignee,a.due_at from public.mc_assignments a
      join public.mc_missions m on m.id=a.mission_id where m.owner=o and m.lifecycle='active' and a.status<>'waiting'
      order by case a.status when 'blocked' then 0 when 'returned' then 1 when 'submitted' then 2 else 3 end,a.updated_at desc limit 25) x;
    insert into public.mc_missions(owner,request_id,template,title,objective,definition_of_done,source_context,due_at)
      values(o,gen_random_uuid(),t.key,t.title,t.objective,t.definition_of_done,
        coalesce(context_text,'No current assignment evidence available. Check for missing business records.'),disp+interval '1 day')
      returning id into mid;
    perform public.mc_seed_assignments(mid,t.steps);
    insert into public.mc_mission_events(mission_id,action,actor,note) values(mid,'scheduled','scheduler',
      'Scheduled occurrence '||s.next_at::text||'. Missed intervals are coalesced into one current review.');
    update public.mc_schedules set last_mission=mid,last_at=disp,
      next_at=s.next_at+((floor(extract(epoch from (disp-s.next_at))/(86400*s.cadence_days))::int+1)*s.cadence_days)*interval '24 hours'
      where id=s.id;
    count_created:=count_created+1;
  end loop;
  return count_created;
end;
$$;
revoke all on function public.mc_schedule_save(text,integer,timestamptz,boolean),public.mc_proposal_destination_save(text,text) from public,anon;
grant execute on function public.mc_schedule_save(text,integer,timestamptz,boolean),public.mc_proposal_destination_save(text,text) to authenticated;
revoke all on function public.mc_stage_kickoff_proposal(),public.mc_worker_tick_schedules(text) from public,anon,authenticated;
grant execute on function public.mc_worker_tick_schedules(text) to anon;
