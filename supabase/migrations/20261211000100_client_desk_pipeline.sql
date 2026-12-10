-- Client Desk pipeline: a Leads inbox fed by a hashed ingest key, an outreach
-- tracker with the SOP columns, a daily scorecard and an Upwork proposal log.
-- Tables are not reachable by API roles; owners use the RPCs below and the
-- ingest RPC accepts only a 64-character hex key whose SHA-256 is on file.

create table public.cd_ingest_keys (
  owner uuid primary key references auth.users(id) on delete cascade,
  key_digest bytea not null unique check (octet_length(key_digest) = 32),
  created_at timestamptz not null default pg_catalog.now()
);

create table public.cd_leads (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  lead_key text not null check (lead_key ~ '^[A-Za-z0-9._:@+-]{1,160}$'),
  name text not null check (pg_catalog.char_length(name) between 1 and 160),
  company text check (company is null or pg_catalog.char_length(company) <= 160),
  email text check (email is null or pg_catalog.char_length(email) <= 254),
  source text not null default 'manual' check (pg_catalog.char_length(source) between 1 and 60),
  channel text check (channel is null or pg_catalog.char_length(channel) <= 60),
  note text check (note is null or pg_catalog.char_length(note) <= 2000),
  is_sample boolean not null default false,
  status text not null default 'new' check (status in ('new', 'contacted', 'qualified', 'won', 'lost', 'dismissed')),
  received_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (owner, lead_key)
);

create table public.cd_outreach (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  lead_id uuid references public.cd_leads(id) on delete set null,
  name text not null check (pg_catalog.char_length(name) between 1 and 160),
  relationship text check (relationship is null or pg_catalog.char_length(relationship) <= 120),
  company text check (company is null or pg_catalog.char_length(company) <= 160),
  likely_problem text check (likely_problem is null or pg_catalog.char_length(likely_problem) <= 500),
  channel text check (channel is null or pg_catalog.char_length(channel) <= 60),
  status text not null default 'to_contact'
    check (status in ('to_contact', 'contacted', 'replied', 'call_booked', 'proposal', 'won', 'lost', 'paused')),
  last_touch date,
  next_action text check (next_action is null or pg_catalog.char_length(next_action) <= 300),
  next_action_on date,
  is_sample boolean not null default false,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table public.cd_scorecard (
  owner uuid not null references auth.users(id) on delete cascade,
  day date not null,
  outreach_sent integer not null default 0 check (outreach_sent between 0 and 1000),
  replies integer not null default 0 check (replies between 0 and 1000),
  calls_booked integer not null default 0 check (calls_booked between 0 and 1000),
  proposals_sent integer not null default 0 check (proposals_sent between 0 and 1000),
  upwork_proposals integer not null default 0 check (upwork_proposals between 0 and 1000),
  note text check (note is null or pg_catalog.char_length(note) <= 1000),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (owner, day)
);

create table public.cd_upwork_proposals (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  job_title text not null check (pg_catalog.char_length(job_title) between 1 and 200),
  job_url text check (job_url is null or (job_url ~ '^https://' and pg_catalog.char_length(job_url) <= 500)),
  sent_on date not null default (pg_catalog.now() at time zone 'Asia/Manila')::date,
  connects integer check (connects is null or connects between 0 and 500),
  bid text check (bid is null or pg_catalog.char_length(bid) <= 60),
  status text not null default 'sent' check (status in ('sent', 'viewed', 'interview', 'hired', 'declined', 'archived')),
  note text check (note is null or pg_catalog.char_length(note) <= 1000),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index cd_leads_owner_idx on public.cd_leads(owner, status, received_at desc);
create index cd_outreach_owner_idx on public.cd_outreach(owner, status, next_action_on);
create index cd_upwork_owner_idx on public.cd_upwork_proposals(owner, sent_on desc);

alter table public.cd_ingest_keys enable row level security;
alter table public.cd_leads enable row level security;
alter table public.cd_outreach enable row level security;
alter table public.cd_scorecard enable row level security;
alter table public.cd_upwork_proposals enable row level security;
revoke all on public.cd_ingest_keys, public.cd_leads, public.cd_outreach, public.cd_scorecard, public.cd_upwork_proposals
  from public, anon, authenticated;

create function public.cd_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  return pg_catalog.jsonb_build_object(
    'ingestKeySet', exists(select 1 from public.cd_ingest_keys k where k.owner = v_owner),
    'leads', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', l.id, 'leadKey', l.lead_key, 'name', l.name, 'company', l.company, 'email', l.email,
      'source', l.source, 'channel', l.channel, 'note', l.note, 'isSample', l.is_sample,
      'status', l.status, 'receivedAt', l.received_at, 'updatedAt', l.updated_at
    ) order by l.received_at desc) from (
      select * from public.cd_leads where owner = v_owner order by received_at desc limit 500
    ) l), '[]'::jsonb),
    'outreach', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', o.id, 'leadId', o.lead_id, 'name', o.name, 'relationship', o.relationship, 'company', o.company,
      'likelyProblem', o.likely_problem, 'channel', o.channel, 'status', o.status, 'lastTouch', o.last_touch,
      'nextAction', o.next_action, 'nextActionOn', o.next_action_on, 'isSample', o.is_sample,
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

create function public.cd_text(p jsonb, p_field text, p_max integer) returns text
language sql immutable set search_path = '' as $$
  select case when pg_catalog.char_length(pg_catalog.btrim(coalesce(p->>p_field, ''))) = 0 then null
              else pg_catalog.left(pg_catalog.btrim(p->>p_field), p_max) end
$$;

create function public.cd_apply(p_command jsonb) returns jsonb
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
      values (v_owner, v_lead.id, v_lead.name, v_lead.company, v_lead.channel, v_lead.note, v_lead.is_sample,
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

-- Machine entry point for lead sources (n8n, forms). Repeats by lead key are ignored.
create function public.cd_lead_ingest(p_key text, p_lead jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_id uuid;
begin
  select owner into v_owner from public.cd_ingest_keys
  where p_key ~ '^[a-f0-9]{64}$' and key_digest = pg_catalog.sha256(pg_catalog.convert_to(p_key, 'UTF8'));
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  insert into public.cd_leads(owner, lead_key, name, company, email, source, channel, note, is_sample)
  values (
    v_owner, p_lead->>'leadKey', public.cd_text(p_lead, 'name', 160), public.cd_text(p_lead, 'company', 160),
    public.cd_text(p_lead, 'email', 254), coalesce(public.cd_text(p_lead, 'source', 60), 'webhook'),
    public.cd_text(p_lead, 'channel', 60), public.cd_text(p_lead, 'note', 2000),
    coalesce((p_lead->>'isSample')::boolean, false)
  )
  on conflict (owner, lead_key) do nothing
  returning id into v_id;

  return pg_catalog.jsonb_build_object('accepted', v_id is not null, 'duplicate', v_id is null);
end $$;

revoke all on function public.cd_snapshot() from public, anon;
revoke all on function public.cd_apply(jsonb) from public, anon;
revoke all on function public.cd_text(jsonb, text, integer) from public, anon, authenticated;
revoke all on function public.cd_lead_ingest(text, jsonb) from public, authenticated;
grant execute on function public.cd_snapshot() to authenticated;
grant execute on function public.cd_apply(jsonb) to authenticated;
grant execute on function public.cd_lead_ingest(text, jsonb) to anon;
