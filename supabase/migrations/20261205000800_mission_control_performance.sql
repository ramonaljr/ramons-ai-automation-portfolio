create function public.mc_performance() returns jsonb language sql stable security definer set search_path='' as $$
with work as (
  select m.id,m.title,m.created_at,m.due_at,m.lifecycle,
    bool_and(a.status='accepted') as complete,max(a.updated_at) as last_step
  from public.mc_missions m join public.mc_assignments a on a.mission_id=m.id
  where m.owner=auth.uid() group by m.id
), stats as (
  select count(*) filter(where complete) as completed,
    count(*) filter(where lifecycle='active' and not complete and due_at<now()) as overdue,
    count(*) filter(where complete and due_at is not null and last_step>due_at) as missed,
    round(avg(extract(epoch from last_step-created_at)/3600) filter(where complete),1) as mean_hours from work
), events as (
  select count(*) filter(where e.actor='owner' and e.action in ('start','submit','accept','return','reassign')) as manual,
    count(*) filter(where e.action in ('return','hermes_returned')) as rework from public.mc_mission_events e join work w on w.id=e.mission_id
), usage as (
  select count(*) as attempts, count(*) filter(where r.usage ? 'cost_usd') as priced,
    sum((r.usage->>'cost_usd')::numeric) as cost, sum((r.usage->>'total_tokens')::bigint) as tokens
  from public.mc_hermes_attempts r join public.mc_assignments a on a.id=r.assignment_id join work w on w.id=a.mission_id
), risks as (
  select w.id,w.title,a.id as assignment,a.title as task,a.assignee,a.status,a.due_at,
    coalesce(a.due_at,w.due_at) as deadline from work w join public.mc_assignments a on a.mission_id=w.id
  where w.lifecycle='active' and a.status<>'accepted' and (a.status in ('blocked','returned') or coalesce(a.due_at,w.due_at)<now())
  order by coalesce(a.due_at,w.due_at) nulls last,a.updated_at limit 30
)
select jsonb_build_object('completed',s.completed,'overdue',s.overdue,'missed',s.missed,'meanHours',s.mean_hours,
  'manual',e.manual,'rework',e.rework,'attempts',u.attempts,'priced',u.priced,'cost',u.cost,'tokens',u.tokens,
  'risks',coalesce((select jsonb_agg(to_jsonb(r)) from risks r),'[]'::jsonb)) from stats s,events e,usage u;
$$;
revoke all on function public.mc_performance() from public,anon;
grant execute on function public.mc_performance() to authenticated;
