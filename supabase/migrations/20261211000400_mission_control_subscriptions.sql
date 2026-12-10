-- Subscriptions: every AI and app the owner pays for, with the owner's USD to peso rate.
-- Amounts are stored in minor units. The tables are not reachable by API roles; owners use the
-- definer functions below, which only ever touch the caller's own rows.

create table public.mc_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null check (pg_catalog.char_length(name) between 1 and 80),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 1000000000),
  currency text not null check (currency in ('PHP', 'USD')),
  cadence text not null check (cadence in ('monthly', 'yearly')),
  covers text[] not null check (
    pg_catalog.cardinality(covers) between 1 and 4
    and covers <@ array['ai_assistant', 'cloud_storage', 'music', 'video', 'hosting', 'domain', 'vpn',
      'design', 'productivity', 'learning', 'fan_club', 'other']::text[]
  ),
  renews_on date,
  note text check (note is null or pg_catalog.char_length(note) <= 200),
  active boolean not null default true,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index mc_subscriptions_owner_idx on public.mc_subscriptions (owner, active, name);

create table public.mc_subscription_settings (
  owner uuid primary key references auth.users(id) on delete cascade,
  usd_rate numeric(10, 4) not null check (usd_rate between 1 and 1000),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.mc_subscriptions enable row level security;
alter table public.mc_subscription_settings enable row level security;
revoke all on public.mc_subscriptions from public, anon, authenticated;
revoke all on public.mc_subscription_settings from public, anon, authenticated;

create function public.mc_subscriptions_get() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  return pg_catalog.jsonb_build_object(
    'usdRate', (select s.usd_rate from public.mc_subscription_settings s where s.owner = v_owner),
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', m.id,
        'name', m.name,
        'amountMinor', m.amount_minor,
        'currency', m.currency,
        'cadence', m.cadence,
        'covers', pg_catalog.to_jsonb(m.covers),
        'renewsOn', m.renews_on,
        'note', m.note,
        'active', m.active
      ) order by m.active desc, m.name)
      from public.mc_subscriptions m
      where m.owner = v_owner
    ), '[]'::jsonb)
  );
end;
$$;

create function public.mc_subscription_save(p_item jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_id uuid;
  v_covers text[];
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_item is null or pg_catalog.jsonb_typeof(p_item) <> 'object' or pg_catalog.jsonb_typeof(p_item -> 'covers') <> 'array' then
    raise exception 'Invalid subscription' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.array_agg(distinct c), '{}') into v_covers
  from pg_catalog.jsonb_array_elements_text(p_item -> 'covers') c;

  if nullif(p_item ->> 'id', '') is null then
    if (select pg_catalog.count(*) from public.mc_subscriptions m where m.owner = v_owner) >= 100 then
      raise exception 'Too many subscriptions' using errcode = 'P0001';
    end if;

    insert into public.mc_subscriptions (owner, name, amount_minor, currency, cadence, covers, renews_on, note, active)
    values (
      v_owner,
      p_item ->> 'name',
      (p_item ->> 'amountMinor')::bigint,
      p_item ->> 'currency',
      p_item ->> 'cadence',
      v_covers,
      nullif(p_item ->> 'renewsOn', '')::date,
      nullif(p_item ->> 'note', ''),
      coalesce((p_item ->> 'active')::boolean, true)
    )
    returning id into v_id;
  else
    update public.mc_subscriptions m
    set name = p_item ->> 'name',
        amount_minor = (p_item ->> 'amountMinor')::bigint,
        currency = p_item ->> 'currency',
        cadence = p_item ->> 'cadence',
        covers = v_covers,
        renews_on = nullif(p_item ->> 'renewsOn', '')::date,
        note = nullif(p_item ->> 'note', ''),
        active = coalesce((p_item ->> 'active')::boolean, true),
        updated_at = pg_catalog.now()
    where m.id = (p_item ->> 'id')::uuid and m.owner = v_owner
    returning m.id into v_id;

    if v_id is null then raise exception 'Subscription not found' using errcode = 'P0002'; end if;
  end if;

  return pg_catalog.jsonb_build_object('id', v_id);
end;
$$;

create function public.mc_subscription_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  delete from public.mc_subscriptions m where m.id = p_id and m.owner = v_owner;

  if not found then raise exception 'Subscription not found' using errcode = 'P0002'; end if;

  return pg_catalog.jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

create function public.mc_subscription_rate_set(p_rate numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_rate is null or p_rate < 1 or p_rate > 1000 then
    raise exception 'Invalid rate' using errcode = '22023';
  end if;

  insert into public.mc_subscription_settings (owner, usd_rate)
  values (v_owner, p_rate)
  on conflict (owner) do update set usd_rate = excluded.usd_rate, updated_at = pg_catalog.now();

  return pg_catalog.jsonb_build_object('usdRate', p_rate);
end;
$$;

revoke all on function public.mc_subscriptions_get() from public, anon;
revoke all on function public.mc_subscription_save(jsonb) from public, anon;
revoke all on function public.mc_subscription_delete(uuid) from public, anon;
revoke all on function public.mc_subscription_rate_set(numeric) from public, anon;
grant execute on function public.mc_subscriptions_get() to authenticated;
grant execute on function public.mc_subscription_save(jsonb) to authenticated;
grant execute on function public.mc_subscription_delete(uuid) to authenticated;
grant execute on function public.mc_subscription_rate_set(numeric) to authenticated;
