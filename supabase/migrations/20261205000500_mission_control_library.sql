-- Owner-approved reference material. Each save appends an immutable revision.
create table public.mc_library_items (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  engagement_id uuid references public.engagements(id) on delete cascade,
  current_version integer not null default 1 check (current_version > 0),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
create table public.mc_library_versions (
  item_id uuid not null references public.mc_library_items(id) on delete cascade,
  version integer not null check (version > 0),
  title text not null check (pg_catalog.char_length(title) between 1 and 200),
  kind text not null check (kind in ('sop', 'artifact')),
  content text not null check (pg_catalog.char_length(content) between 1 and 12000),
  created_at timestamptz not null default pg_catalog.now(),
  primary key (item_id, version)
);
create index mc_library_owner_scope_idx on public.mc_library_items(owner, engagement_id, updated_at desc);
alter table public.mc_library_items enable row level security;
alter table public.mc_library_versions enable row level security;
revoke all on public.mc_library_items, public.mc_library_versions from public, anon, authenticated;

create function public.mc_library_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  return pg_catalog.jsonb_build_object(
    'engagements', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', e.id, 'client', e.client, 'project', e.project) order by e.client, e.project) from public.engagements e where e.owner = v_owner), '[]'::jsonb),
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id, 'engagementId', i.engagement_id, 'currentVersion', i.current_version,
      'updatedAt', i.updated_at, 'versions', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'version', v.version, 'title', v.title, 'kind', v.kind, 'content', v.content, 'createdAt', v.created_at
      ) order by v.version desc) from public.mc_library_versions v where v.item_id = i.id)
    ) order by i.updated_at desc) from public.mc_library_items i where i.owner = v_owner), '[]'::jsonb)
  );
end $$;

create function public.mc_library_apply(p_command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid(); v_action text := p_command->>'action'; v_id uuid;
  v_scope uuid; v_current integer; v_source integer; v_title text; v_kind text; v_content text;
begin
  if v_owner is null then raise exception 'Unauthorized' using errcode = '42501'; end if;
  if v_action = 'create' then
    v_scope := nullif(p_command->>'engagementId', '')::uuid;
    if v_scope is not null then
      perform 1 from public.engagements where id = v_scope and owner = v_owner for key share;
      if not found then raise exception 'Engagement not found' using errcode = 'P0002'; end if;
    end if;
    v_title := pg_catalog.btrim(p_command->>'title'); v_kind := p_command->>'kind'; v_content := pg_catalog.btrim(p_command->>'content');
    if coalesce(pg_catalog.char_length(v_title), 0) not between 1 and 200 or v_kind not in ('sop', 'artifact') or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 12000 then raise exception 'Invalid content' using errcode = '22023'; end if;
    insert into public.mc_library_items(owner, engagement_id) values(v_owner, v_scope) returning id into v_id;
    insert into public.mc_library_versions(item_id, version, title, kind, content) values(v_id, 1, v_title, v_kind, v_content);
  elsif v_action in ('save', 'restore') then
    v_id := (p_command->>'id')::uuid;
    select current_version into v_current from public.mc_library_items where id = v_id and owner = v_owner for update;
    if not found then raise exception 'Item not found' using errcode = 'P0002'; end if;
    if v_current <> (p_command->>'expectedVersion')::integer then raise exception 'Version conflict' using errcode = 'MC409'; end if;
    if v_action = 'restore' then
      v_source := (p_command->>'version')::integer;
      select title, kind, content into v_title, v_kind, v_content from public.mc_library_versions where item_id = v_id and version = v_source;
      if not found then raise exception 'Version not found' using errcode = 'P0002'; end if;
    else
      v_title := pg_catalog.btrim(p_command->>'title'); v_kind := p_command->>'kind'; v_content := pg_catalog.btrim(p_command->>'content');
      if coalesce(pg_catalog.char_length(v_title), 0) not between 1 and 200 or v_kind not in ('sop', 'artifact') or coalesce(pg_catalog.char_length(v_content), 0) not between 1 and 12000 then raise exception 'Invalid content' using errcode = '22023'; end if;
    end if;
    insert into public.mc_library_versions(item_id, version, title, kind, content) values(v_id, v_current + 1, v_title, v_kind, v_content);
    update public.mc_library_items set current_version = v_current + 1, updated_at = pg_catalog.now() where id = v_id;
  else raise exception 'Invalid command' using errcode = '22023'; end if;
  return public.mc_library_snapshot();
end $$;
revoke all on function public.mc_library_snapshot(), public.mc_library_apply(jsonb) from public, anon;
grant execute on function public.mc_library_snapshot(), public.mc_library_apply(jsonb) to authenticated;

-- Called by the trusted worker only after claiming a mission. A mission never sees
-- another owner's library or another engagement's material. Bound the context size.
create function public.mc_worker_continuity(p_mission uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('library', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', item.id, 'version', item.current_version, 'title', item.title,
      'kind', item.kind, 'content', pg_catalog.left(item.content, 2000),
      'scope', case when item.engagement_id is null then 'general' else 'engagement' end
    ) order by item.updated_at desc)
    from (
      select i.id, i.current_version, i.engagement_id, i.updated_at, v.title, v.kind, v.content
      from public.mc_library_items i
      join public.mc_library_versions v on v.item_id = i.id and v.version = i.current_version
      where i.owner = m.owner and (i.engagement_id is null or i.engagement_id = m.engagement_id) and v.kind = 'sop'
      order by i.updated_at desc, i.id
      limit 10
    ) item
  ), '[]'::jsonb))
  from public.mc_missions m where m.id = p_mission
$$;
revoke all on function public.mc_worker_continuity(uuid) from public, anon, authenticated;
grant execute on function public.mc_worker_continuity(uuid) to service_role;
