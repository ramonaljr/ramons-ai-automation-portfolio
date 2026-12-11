-- Client Desk: leads can be deleted (only dismissed before), and a won lead or outreach row can become a
-- Client Desk client (public.engagements). The row keeps the client's id so the button shows it is done,
-- and a kickoff in Mission Control can be started for that client.

alter table public.cd_leads add column engagement_id uuid references public.engagements(id) on delete set null;
alter table public.cd_outreach add column engagement_id uuid references public.engagements(id) on delete set null;

create or replace function public.cd_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  return pg_catalog.jsonb_build_object(
    'ingestKeySet', exists(select 1 from public.cd_ingest_keys k where k.owner = v_owner),
    'leads', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', l.id, 'leadKey', l.lead_key, 'name', l.name, 'company', l.company, 'email', l.email,
      'source', l.source, 'channel', l.channel, 'note', l.note, 'isSample', l.is_sample,
      'status', l.status, 'engagementId', l.engagement_id, 'receivedAt', l.received_at, 'updatedAt', l.updated_at
    ) order by l.received_at desc) from (
      select * from public.cd_leads where owner = v_owner order by received_at desc limit 500
    ) l), '[]'::jsonb),
    'outreach', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', o.id, 'leadId', o.lead_id, 'name', o.name, 'relationship', o.relationship, 'company', o.company,
      'likelyProblem', o.likely_problem, 'channel', o.channel, 'status', o.status, 'lastTouch', o.last_touch,
      'nextAction', o.next_action, 'nextActionOn', o.next_action_on, 'isSample', o.is_sample, 'engagementId', o.engagement_id,
      'updatedAt', o.updated_at
    ) order by o.next_action_on nulls last, o.updated_at desc) from public.cd_outreach o where o.owner = v_owner), '[]'::jsonb),
    'scorecard', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'day', s.day, 'outreachSent', s.outreach_sent, 'replies', s.replies, 'callsBooked', s.calls_booked,
      'proposalsSent', s.proposals_sent, 'upworkProposals', s.upwork_proposals, 'note', s.note
    ) order by s.day desc) from (
      select * from public.cd_scorecard where owner = v_owner order by day desc limit 60
    ) s), '[]'::jsonb),
    'upwork', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', u.id, 'jobTitle', u.job_title, 'jobUrl', u.job_url, 'sentOn', u.sent_on, 'connects', u.connects,
      'bid', u.bid, 'status', u.status, 'note', u.note, 'updatedAt', u.updated_at
    ) order by u.sent_on desc, u.created_at desc) from (
      select * from public.cd_upwork_proposals where owner = v_owner order by sent_on desc limit 300
    ) u), '[]'::jsonb)
  );
end $$;

create or replace function public.cd_apply(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_action text := p_command->>'action';
  v_id uuid;
  v_lead public.cd_leads%rowtype;
  v_out public.cd_outreach%rowtype;
  v_engagement uuid;
  v_row_count bigint;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  if v_action = 'set_ingest_key' then
    if coalesce(p_command->>'key', '') !~ '^[a-f0-9]{64}$' then raise exception 'Invalid key' using errcode = '22023'; end if;
    insert into public.cd_ingest_keys(owner, key_digest)
    values (v_owner, pg_catalog.sha256(pg_catalog.convert_to(p_command->>'key', 'UTF8')))
    on conflict (owner) do update set key_digest = excluded.key_digest, created_at = pg_catalog.now();

  elsif v_action = 'lead_add' then
    insert into public.cd_leads(owner, lead_key, name, company, email, source, channel, note)
    values (
      v_owner, 'manual:' || pg_catalog.gen_random_uuid()::text,
      public.cd_text(p_command, 'name', 160), public.cd_text(p_command, 'company', 160),
      public.cd_text(p_command, 'email', 254), 'manual', public.cd_text(p_command, 'channel', 60),
      public.cd_text(p_command, 'note', 2000)
    );

  elsif v_action = 'lead_status' then
    update public.cd_leads set status = p_command->>'status', updated_at = pg_catalog.now()
    where id = (p_command->>'id')::uuid and owner = v_owner;
    get diagnostics v_row_count = row_count;
    if v_row_count = 0 then raise exception 'Lead not found' using errcode = 'P0002'; end if;

  elsif v_action = 'lead_to_outreach' then
    select * into v_lead from public.cd_leads where id = (p_command->>'id')::uuid and owner = v_owner for update;
    if not found then raise exception 'Lead not found' using errcode = 'P0002'; end if;
    if not exists(select 1 from public.cd_outreach where owner = v_owner and lead_id = v_lead.id) then
      insert into public.cd_outreach(owner, lead_id, name, company, channel, likely_problem, is_sample, next_action, next_action_on)
      values (v_owner, v_lead.id, v_lead.name, v_lead.company, v_lead.channel, pg_catalog.left(v_lead.note, 500), v_lead.is_sample,
              'First message', (pg_catalog.now() at time zone 'Asia/Manila')::date);
    end if;
    update public.cd_leads set status = 'qualified', updated_at = pg_catalog.now() where id = v_lead.id and status = 'new';

  elsif v_action = 'lead_delete' then
    delete from public.cd_leads where id = (p_command->>'id')::uuid and owner = v_owner;
    get diagnostics v_row_count = row_count;
    if v_row_count = 0 then raise exception 'Lead not found' using errcode = 'P0002'; end if;

  elsif v_action = 'lead_to_client' then
    select * into v_lead from public.cd_leads where id = (p_command->>'id')::uuid and owner = v_owner for update;
    if not found then raise exception 'Lead not found' using errcode = 'P0002'; end if;
    select e.id into v_engagement from public.engagements e where e.id = v_lead.engagement_id and e.owner = v_owner;
    if v_engagement is null then
      insert into public.engagements(owner, client, project)
      values (v_owner, pg_catalog.left(coalesce(nullif(pg_catalog.btrim(v_lead.company), ''), v_lead.name), 200), 'First project')
      returning id into v_engagement;
    end if;
    update public.cd_leads set engagement_id = v_engagement, status = 'won', updated_at = pg_catalog.now() where id = v_lead.id;
    update public.cd_outreach set engagement_id = v_engagement, status = 'won', updated_at = pg_catalog.now()
    where owner = v_owner and lead_id = v_lead.id;

  elsif v_action = 'outreach_to_client' then
    select * into v_out from public.cd_outreach where id = (p_command->>'id')::uuid and owner = v_owner for update;
    if not found then raise exception 'Outreach row not found' using errcode = 'P0002'; end if;
    select e.id into v_engagement from public.engagements e where e.id = v_out.engagement_id and e.owner = v_owner;
    if v_engagement is null then
      insert into public.engagements(owner, client, project)
      values (v_owner, pg_catalog.left(coalesce(nullif(pg_catalog.btrim(v_out.company), ''), v_out.name), 200), 'First project')
      returning id into v_engagement;
    end if;
    update public.cd_outreach set engagement_id = v_engagement, status = 'won', updated_at = pg_catalog.now() where id = v_out.id;
    if v_out.lead_id is not null then
      update public.cd_leads set engagement_id = v_engagement, status = 'won', updated_at = pg_catalog.now()
      where id = v_out.lead_id and owner = v_owner;
    end if;

  elsif v_action = 'outreach_save' then
    v_id := nullif(p_command->>'id', '')::uuid;
    if v_id is null then
      insert into public.cd_outreach(owner, name, relationship, company, likely_problem, channel, status, last_touch, next_action, next_action_on)
      values (
        v_owner, public.cd_text(p_command, 'name', 160), public.cd_text(p_command, 'relationship', 120),
        public.cd_text(p_command, 'company', 160), public.cd_text(p_command, 'likelyProblem', 500),
        public.cd_text(p_command, 'channel', 60), coalesce(p_command->>'status', 'to_contact'),
        nullif(p_command->>'lastTouch', '')::date, public.cd_text(p_command, 'nextAction', 300),
        nullif(p_command->>'nextActionOn', '')::date
      );
    else
      update public.cd_outreach set
        name = public.cd_text(p_command, 'name', 160), relationship = public.cd_text(p_command, 'relationship', 120),
        company = public.cd_text(p_command, 'company', 160), likely_problem = public.cd_text(p_command, 'likelyProblem', 500),
        channel = public.cd_text(p_command, 'channel', 60), status = coalesce(p_command->>'status', status),
        last_touch = nullif(p_command->>'lastTouch', '')::date, next_action = public.cd_text(p_command, 'nextAction', 300),
        next_action_on = nullif(p_command->>'nextActionOn', '')::date, updated_at = pg_catalog.now()
      where id = v_id and owner = v_owner;
      get diagnostics v_row_count = row_count;
      if v_row_count = 0 then raise exception 'Outreach row not found' using errcode = 'P0002'; end if;
    end if;

  elsif v_action = 'outreach_delete' then
    delete from public.cd_outreach where id = (p_command->>'id')::uuid and owner = v_owner;

  elsif v_action = 'scorecard_save' then
    insert into public.cd_scorecard(owner, day, outreach_sent, replies, calls_booked, proposals_sent, upwork_proposals, note)
    values (
      v_owner, (p_command->>'day')::date, coalesce((p_command->>'outreachSent')::integer, 0),
      coalesce((p_command->>'replies')::integer, 0), coalesce((p_command->>'callsBooked')::integer, 0),
      coalesce((p_command->>'proposalsSent')::integer, 0), coalesce((p_command->>'upworkProposals')::integer, 0),
      public.cd_text(p_command, 'note', 1000)
    )
    on conflict (owner, day) do update set
      outreach_sent = excluded.outreach_sent, replies = excluded.replies, calls_booked = excluded.calls_booked,
      proposals_sent = excluded.proposals_sent, upwork_proposals = excluded.upwork_proposals,
      note = excluded.note, updated_at = pg_catalog.now();

  elsif v_action = 'upwork_save' then
    v_id := nullif(p_command->>'id', '')::uuid;
    if v_id is null then
      insert into public.cd_upwork_proposals(owner, job_title, job_url, sent_on, connects, bid, status, note)
      values (
        v_owner, public.cd_text(p_command, 'jobTitle', 200), public.cd_text(p_command, 'jobUrl', 500),
        coalesce(nullif(p_command->>'sentOn', '')::date, (pg_catalog.now() at time zone 'Asia/Manila')::date),
        nullif(p_command->>'connects', '')::integer, public.cd_text(p_command, 'bid', 60),
        coalesce(p_command->>'status', 'sent'), public.cd_text(p_command, 'note', 1000)
      );
    else
      update public.cd_upwork_proposals set
        job_title = public.cd_text(p_command, 'jobTitle', 200), job_url = public.cd_text(p_command, 'jobUrl', 500),
        sent_on = coalesce(nullif(p_command->>'sentOn', '')::date, sent_on),
        connects = nullif(p_command->>'connects', '')::integer, bid = public.cd_text(p_command, 'bid', 60),
        status = coalesce(p_command->>'status', status), note = public.cd_text(p_command, 'note', 1000),
        updated_at = pg_catalog.now()
      where id = v_id and owner = v_owner;
      get diagnostics v_row_count = row_count;
      if v_row_count = 0 then raise exception 'Proposal not found' using errcode = 'P0002'; end if;
    end if;

  elsif v_action = 'upwork_delete' then
    delete from public.cd_upwork_proposals where id = (p_command->>'id')::uuid and owner = v_owner;

  else
    raise exception 'Unknown action' using errcode = '22023';
  end if;

  return public.cd_snapshot();
end $$;
