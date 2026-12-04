-- Each revision has an immutable payload and unique dispatch capability. Old sandbox receipts remain valid.
create table public.mc_actions (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.mc_missions(id),
  owner uuid not null references auth.users(id),
  revision integer not null check (revision > 0),
  title text not null check (length(title) between 1 and 180),
  checklist text[] not null check (cardinality(checklist) between 1 and 40),
  list_id text not null check (list_id ~ '^[0-9]{1,32}$'),
  status text not null default 'pending' check (status in
    ('pending','dispatching','needs_review','verified','rejected','revision_requested','expired','failed')),
  reason text, task_id text, claim_token uuid, consumed_at timestamptz,
  claimed_at timestamptz, expires_at timestamptz not null default now()+interval '7 days',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(mission_id,revision)
);
create unique index mc_action_one_current on public.mc_actions(mission_id)
  where status in ('pending','dispatching','needs_review','verified');
alter table public.mc_actions enable row level security;
create policy mc_action_owner_read on public.mc_actions for select to authenticated using (owner=auth.uid());
revoke all on public.mc_actions from public,anon,authenticated;
grant select (id,mission_id,owner,revision,title,checklist,list_id,status,reason,task_id,
  claimed_at,expires_at,created_at,updated_at) on public.mc_actions to authenticated;

create function public.mc_action_decide(p_key text, p_mission uuid, p_command text,
  p_action uuid default null, p_title text default null, p_items text[] default null,
  p_list text default null, p_note text default null, p_task text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  m public.mc_missions;
  a public.mc_actions;
  token uuid;
  next_state text;
  note text := left(coalesce(p_note,''),1000);
begin
  if auth.uid() is null or not coalesce(public.mc_kickoff_key_valid(p_key),false) then
    raise insufficient_privilege;
  end if;
  select * into m from public.mc_missions where id=p_mission and owner=auth.uid() for update;
  if not found then raise exception 'Mission unavailable' using errcode='P0002'; end if;

  if p_command in ('propose','approve') then
    if m.lifecycle <> 'active' or m.template <> 'client_kickoff' or not exists (
      select 1 from public.mc_assignments where mission_id=m.id and step_key='kickoff_receipt'
        and execution_mode='external_receipt' and status='ready'
    ) then raise exception 'Complete and accept the prerequisite mission handoffs first' using errcode='P0001'; end if;
  end if;

  if p_command='propose' then
    if coalesce(length(btrim(p_title)),0) not between 1 and 180
      or coalesce(cardinality(p_items),0) not between 1 and 40
      or exists(select 1 from unnest(p_items) i where coalesce(length(btrim(i)),0) not between 1 and 300 or i ~ '[[:cntrl:]]')
      or p_title ~ '[[:cntrl:]]' or p_list is null or p_list !~ '^[0-9]{1,32}$'
      then raise exception 'Invalid task contents or destination' using errcode='22023'; end if;
    insert into public.mc_actions(mission_id,owner,revision,title,checklist,list_id)
    select m.id,m.owner,coalesce(max(revision),0)+1,btrim(p_title),p_items,p_list
    from public.mc_actions where mission_id=m.id returning * into a;
    next_state := 'pending';
  else
    select * into a from public.mc_actions where id=p_action and mission_id=m.id and owner=m.owner for update;
    if not found then raise exception 'Action unavailable' using errcode='P0002'; end if;
    case
      when p_command='approve' and a.status='pending' and a.expires_at>now() then
        next_state := 'dispatching'; token := gen_random_uuid();
      when p_command in ('reject','revise') and a.status='pending' and length(btrim(note))>0 then
        next_state := case when p_command='reject' then 'rejected' else 'revision_requested' end;
      when p_command='expire' and a.status='pending' and a.expires_at<=now() then next_state:='expired';
      when p_command='refused' and a.status in ('dispatching','needs_review') and a.consumed_at is not null then next_state:='failed';
      when p_command='partial' and a.status in ('dispatching','needs_review') and a.consumed_at is not null
        and p_task ~ '^[A-Za-z0-9_-]{1,64}$' then next_state:='needs_review';
      when p_command='uncertain' and a.status='dispatching' then next_state:='needs_review';
      when p_command='absent' and a.status in ('dispatching','needs_review') and a.consumed_at is null
        and a.claimed_at < clock_timestamp()-interval '2 minutes' then next_state:='failed';
      when p_command='verify' and a.status='verified' and a.task_id=p_task then
        return jsonb_build_object('status','verified','id',a.id);
      when p_command='verify' and a.status in ('dispatching','needs_review') and a.consumed_at is not null
        and p_task ~ '^[A-Za-z0-9_-]{1,64}$' then
        perform public.mc_record_external_receipt(m.id,'kickoff_receipt','ClickUp',
          'https://app.clickup.com/t/'||p_task,'Verified the approved kickoff task and checklist in ClickUp.');
        next_state:='verified';
      else raise exception 'Decision conflicts with the current action state' using errcode='P0001';
    end case;
    update public.mc_actions set status=next_state, reason=nullif(note,''),
      task_id=case when next_state='verified' or p_command='partial' then p_task else task_id end,
      claim_token=case when next_state='dispatching' then token when next_state='needs_review' then claim_token else null end,
      claimed_at=case when next_state='dispatching' then clock_timestamp() else claimed_at end,
      updated_at=clock_timestamp() where id=a.id returning * into a;
  end if;
  insert into public.mc_mission_events(mission_id,action,actor,note)
    values(m.id,'action_'||next_state,case when p_command in ('verify','uncertain','absent','expire') then 'Mission Control' else 'Owner' end,
      format('ClickUp kickoff revision %s · %s%s', a.revision,a.title,case when note<>'' then ' · '||note else '' end));
  return jsonb_build_object('id',a.id,'status',next_state,'claimToken',token);
end;
$$;
revoke all on function public.mc_action_decide(text,uuid,text,uuid,text,text[],text,text,text) from public,anon;
grant execute on function public.mc_action_decide(text,uuid,text,uuid,text,text[],text,text,text) to authenticated;

-- n8n must consume the one-time claim immediately before making the ClickUp write.
create function public.mc_action_consume(p_key text,p_owner uuid,p_action uuid,p_claim uuid,p_title text,p_items text[],p_list text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not coalesce(public.mc_kickoff_key_valid(p_key),false) then return false; end if;
  perform 1 from public.mc_missions m join public.mc_actions a on a.mission_id=m.id
    where a.id=p_action and m.owner=p_owner and m.lifecycle='active' for update of m;
  if not found then return false; end if;
  update public.mc_actions set consumed_at=clock_timestamp() where id=p_action and owner=p_owner
    and title=p_title and checklist=p_items and list_id=p_list
    and status in ('dispatching','needs_review') and consumed_at is null and claim_token=p_claim
    and claimed_at>=clock_timestamp()-interval '2 minutes';
  return found;
end;
$$;
revoke all on function public.mc_action_consume(text,uuid,uuid,uuid,text,text[],text) from public;
grant execute on function public.mc_action_consume(text,uuid,uuid,uuid,text,text[],text) to anon;
