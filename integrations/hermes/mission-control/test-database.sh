#!/usr/bin/env bash
set -euo pipefail
# Run the mission schema and regression suites on a disposable local PostgreSQL cluster.
root="$(cd "$(dirname "$0")/../../.." && pwd)"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/mc-pg.XXXXXXXX")"
db="$tmp/data"
cleanup() {
  pg_ctl -D "$db" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
initdb -D "$db" --auth=trust --no-locale --encoding=UTF8 --username=mc_test >/dev/null
pg_ctl -D "$db" -l "$tmp/postgres.log" -o "-k '$tmp' -h ''" start >/dev/null
export PGHOST="$tmp" PGUSER=mc_test PGDATABASE=postgres PGPORT=5432
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text);
create function storage.foldername(text) returns text[] language sql immutable as $$select regexp_split_to_array($1,'/')$$;
SQL
psql -Xq -v ON_ERROR_STOP=1 -f "$root/supabase/dashboard.sql" >/dev/null
for f in "$root"/supabase/migrations/*mission_control*.sql; do
  psql -Xq -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done
createdb -T postgres desk_test
for f in "$root"/supabase/tests/mission_control*.sql "$root"/tests/mission-control-custom-routing.sql; do
  psql -Xq -v ON_ERROR_STOP=1 -f "$f" >/dev/null
  echo "Passed $(basename "$f")"
done
for f in "$root"/supabase/migrations/*client_desk*.sql "$root/supabase/migrations/20261214000100_desk_mc_audit_fixes.sql"; do
  psql -d desk_test -Xq -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done
for f in "$root"/supabase/tests/client_desk*.sql "$root/supabase/tests/desk_mc_audit_fixes.sql"; do
  psql -d desk_test -Xq -v ON_ERROR_STOP=1 -f "$f" >/dev/null
  echo "Passed $(basename "$f")"
done
# Exercise restore on a distinct database with one persistent fixture outside the transactional suites.
psql -Xq -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
insert into auth.users values ('00000000-0000-4000-a000-000000000079');
set request.jwt.claim.sub='00000000-0000-4000-a000-000000000079';
select public.mc_mission_apply('{"action":"create","template":"client_kickoff","requestId":"00000000-0000-4000-a000-000000000078","title":"Recovery fixture"}'::jsonb);
SQL
pg_dump -Fc -f "$tmp/mission.dump"
createdb restored_mission
pg_restore -d restored_mission --exit-on-error "$tmp/mission.dump"
restored="$(psql -XAtq -d restored_mission -c "select count(*) from public.mc_assignments a join public.mc_missions m on m.id=a.mission_id where m.request_id='00000000-0000-4000-a000-000000000078' and exists(select 1 from public.mc_mission_events e where e.mission_id=m.id and e.action='created')")"
[[ "$restored" -gt 0 ]]
echo "Passed backup and restore of mission, assignments and audit history"
