-- Digital Product Suite: product projects with a spend cap, and the spend logged against each one.
-- The cap is enforced here: a spend that would take a project over its cap is refused. The tables
-- are not reachable by API roles; owners use the definer functions below on their own rows only.

create table public.mc_suite_projects (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null check (pg_catalog.char_length(name) between 1 and 80),
  offer text not null check (pg_catalog.char_length(offer) between 1 and 600),
  audience text check (audience is null or pg_catalog.char_length(audience) <= 300),
  price_minor bigint not null default 0 check (price_minor between 0 and 1000000000),
  currency text not null check (currency in ('PHP', 'USD')),
  stage text not null default 'build' check (stage in ('build', 'buyers', 'launch', 'live', 'paused')),
  spend_cap_minor bigint not null default 0 check (spend_cap_minor between 0 and 1000000000),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index mc_suite_projects_owner_idx on public.mc_suite_projects (owner, updated_at desc);

create table public.mc_suite_spend (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.mc_suite_projects(id) on delete cascade,
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 1000000000),
  note text check (note is null or pg_catalog.char_length(note) <= 120),
  spent_on date not null default (pg_catalog.now() at time zone 'utc')::date,
  created_at timestamptz not null default pg_catalog.now()
);

create index mc_suite_spend_project_idx on public.mc_suite_spend (project_id, created_at desc);

alter table public.mc_suite_projects enable row level security;
alter table public.mc_suite_spend enable row level security;
revoke all on public.mc_suite_projects from public, anon, authenticated;
revoke all on public.mc_suite_spend from public, anon, authenticated;

create function public.mc_suite_get() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'offer', p.offer,
      'audience', p.audience,
      'priceMinor', p.price_minor,
      'currency', p.currency,
      'stage', p.stage,
      'spendCapMinor', p.spend_cap_minor,
      'spentMinor', coalesce((select pg_catalog.sum(s.amount_minor) from public.mc_suite_spend s where s.project_id = p.id), 0),
      'updatedAt', p.updated_at,
      'spend', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id', r.id, 'amountMinor', r.amount_minor, 'note', r.note, 'spentOn', r.spent_on
        ) order by r.created_at desc)
        from (
          select s.id, s.amount_minor, s.note, s.spent_on, s.created_at
          from public.mc_suite_spend s
          where s.project_id = p.id
          order by s.created_at desc
          limit 10
        ) r
      ), '[]'::jsonb)
    ) order by p.updated_at desc)
    from public.mc_suite_projects p
    where p.owner = v_owner
  ), '[]'::jsonb);
end;
$$;

create function public.mc_suite_project_save(p_project jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_id uuid;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_project is null or pg_catalog.jsonb_typeof(p_project) <> 'object' then
    raise exception 'Invalid project' using errcode = '22023';
  end if;

  if nullif(p_project ->> 'id', '') is null then
    if (select pg_catalog.count(*) from public.mc_suite_projects p where p.owner = v_owner) >= 50 then
      raise exception 'Too many projects' using errcode = 'P0001';
    end if;

    insert into public.mc_suite_projects (owner, name, offer, audience, price_minor, currency, stage, spend_cap_minor)
    values (
      v_owner,
      p_project ->> 'name',
      p_project ->> 'offer',
      nullif(p_project ->> 'audience', ''),
      coalesce((p_project ->> 'priceMinor')::bigint, 0),
      p_project ->> 'currency',
      coalesce(p_project ->> 'stage', 'build'),
      coalesce((p_project ->> 'spendCapMinor')::bigint, 0)
    )
    returning id into v_id;
  else
    update public.mc_suite_projects p
    set name = p_project ->> 'name',
        offer = p_project ->> 'offer',
        audience = nullif(p_project ->> 'audience', ''),
        price_minor = coalesce((p_project ->> 'priceMinor')::bigint, 0),
        currency = p_project ->> 'currency',
        stage = coalesce(p_project ->> 'stage', 'build'),
        spend_cap_minor = coalesce((p_project ->> 'spendCapMinor')::bigint, 0),
        updated_at = pg_catalog.now()
    where p.id = (p_project ->> 'id')::uuid and p.owner = v_owner
    returning p.id into v_id;

    if v_id is null then raise exception 'Project not found' using errcode = 'P0002'; end if;
  end if;

  return pg_catalog.jsonb_build_object('id', v_id);
end;
$$;

create function public.mc_suite_project_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  delete from public.mc_suite_projects p where p.id = p_id and p.owner = v_owner;

  if not found then raise exception 'Project not found' using errcode = 'P0002'; end if;

  return pg_catalog.jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

create function public.mc_suite_spend_add(p_project uuid, p_amount bigint, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_cap bigint;
  v_spent bigint;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000 then
    raise exception 'Invalid amount' using errcode = '22023';
  end if;
  if v_note is not null and pg_catalog.char_length(v_note) > 120 then
    raise exception 'Invalid note' using errcode = '22023';
  end if;

  -- Lock the project so two spends can't both slip under the cap.
  select p.spend_cap_minor into v_cap
  from public.mc_suite_projects p
  where p.id = p_project and p.owner = v_owner
  for update;

  if v_cap is null then raise exception 'Project not found' using errcode = 'P0002'; end if;

  select coalesce(pg_catalog.sum(s.amount_minor), 0) into v_spent
  from public.mc_suite_spend s
  where s.project_id = p_project;

  if v_spent + p_amount > v_cap then
    raise exception 'Over the spend cap' using errcode = 'P0001';
  end if;

  insert into public.mc_suite_spend (owner, project_id, amount_minor, note)
  values (v_owner, p_project, p_amount, v_note);

  update public.mc_suite_projects p set updated_at = pg_catalog.now() where p.id = p_project;

  return pg_catalog.jsonb_build_object('spentMinor', v_spent + p_amount, 'spendCapMinor', v_cap);
end;
$$;

revoke all on function public.mc_suite_get() from public, anon;
revoke all on function public.mc_suite_project_save(jsonb) from public, anon;
revoke all on function public.mc_suite_project_delete(uuid) from public, anon;
revoke all on function public.mc_suite_spend_add(uuid, bigint, text) from public, anon;
grant execute on function public.mc_suite_get() to authenticated;
grant execute on function public.mc_suite_project_save(jsonb) to authenticated;
grant execute on function public.mc_suite_project_delete(uuid) to authenticated;
grant execute on function public.mc_suite_spend_add(uuid, bigint, text) to authenticated;
