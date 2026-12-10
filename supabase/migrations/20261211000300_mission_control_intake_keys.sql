-- Event intake keys the owner can make from Mission Control.
-- An n8n flow or another app sends business events with one of these keys. The page makes a random
-- key, the database keeps only its SHA-256 digest, and the key is shown once. A key covers one source
-- and can be revoked; a revoked key stops working at once.

alter table public.mc_event_credentials
  add column if not exists created_at timestamptz not null default pg_catalog.now(),
  add column if not exists label text check (label is null or pg_catalog.char_length(label) between 1 and 80);

create function public.mc_intake_keys_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', c.id,
      'source', c.source,
      'label', c.label,
      'createdAt', c.created_at,
      'revokedAt', c.revoked_at
    ) order by c.revoked_at nulls first, c.created_at desc)
    from public.mc_event_credentials c
    where c.owner = v_owner
  ), '[]'::jsonb);
end;
$$;

create function public.mc_intake_key_create(p_source text, p_label text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_id uuid;
  v_label text := nullif(pg_catalog.btrim(coalesce(p_label, '')), '');
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if p_key is null or p_key !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid key' using errcode = '22023';
  end if;
  if p_source is null or p_source not in (
    'crm', 'clickup', 'service', 'incident', 'billing', 'esign', 'onboarding', 'sales', 'support'
  ) then
    raise exception 'Unknown event source' using errcode = '22023';
  end if;
  if v_label is not null and (pg_catalog.char_length(v_label) > 80 or v_label ~ '[\u0000-\u001f\u007f]') then
    raise exception 'Invalid label' using errcode = '22023';
  end if;
  if (select pg_catalog.count(*) from public.mc_event_credentials c where c.owner = v_owner and c.revoked_at is null) >= 25 then
    raise exception 'Revoke an old key before making another' using errcode = 'P0001';
  end if;

  insert into public.mc_event_credentials (owner, source, key_digest, label)
  values (v_owner, p_source, pg_catalog.sha256(pg_catalog.convert_to(p_key, 'UTF8')), v_label)
  returning id into v_id;

  return pg_catalog.jsonb_build_object('id', v_id, 'source', p_source, 'label', v_label);
end;
$$;

create function public.mc_intake_key_revoke(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;

  update public.mc_event_credentials
  set revoked_at = coalesce(revoked_at, pg_catalog.now())
  where id = p_id and owner = v_owner;

  if not found then raise exception 'Key not found' using errcode = 'P0002'; end if;

  return pg_catalog.jsonb_build_object('id', p_id, 'revoked', true);
end;
$$;

revoke all on function public.mc_intake_keys_list() from public, anon;
revoke all on function public.mc_intake_key_create(text, text, text) from public, anon;
revoke all on function public.mc_intake_key_revoke(uuid) from public, anon;
grant execute on function public.mc_intake_keys_list() to authenticated;
grant execute on function public.mc_intake_key_create(text, text, text) to authenticated;
grant execute on function public.mc_intake_key_revoke(uuid) to authenticated;
