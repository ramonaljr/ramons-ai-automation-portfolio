-- Moving a lead to outreach copied its note (up to 2000 characters) into likely_problem, which
-- allows 500, so long-note leads could never be moved. The note is now cut to 500 characters.

create or replace function public.cd_apply(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_action text := p_command->>'action';
  v_id uuid;
  v_lead public.cd_leads%rowtype;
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

