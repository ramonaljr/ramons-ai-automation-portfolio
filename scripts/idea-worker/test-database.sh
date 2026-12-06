#!/usr/bin/env bash
set -euo pipefail
# Run the Ideas schema, RLS, and worker RPC regression suite on a disposable local PostgreSQL cluster.
root="$(cd "$(dirname "$0")/../.." && pwd)"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/ideas-pg.XXXXXXXX")"
db="$tmp/data"
cleanup() {
  pg_ctl -D "$db" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
initdb -D "$db" --auth=trust --no-locale --encoding=UTF8 --username=ideas_test >/dev/null
pg_ctl -D "$db" -l "$tmp/postgres.log" -o "-k '$tmp' -h ''" start >/dev/null
export PGHOST="$tmp" PGUSER=ideas_test PGDATABASE=postgres PGPORT=5432
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to anon,authenticated,service_role;
grant usage on schema public to anon,authenticated,service_role;
alter default privileges in schema public grant select,insert,update,delete on tables to authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text);
create function storage.foldername(text) returns text[] language sql immutable as $$select regexp_split_to_array($1,'/')$$;
SQL
psql -Xq -v ON_ERROR_STOP=1 -f "$root/supabase/dashboard.sql" >/dev/null
psql -Xq -v ON_ERROR_STOP=1 -f "$root/supabase/migrations/20261206080000_ideas_worker_rpc_and_hardening.sql" >/dev/null
psql -Xq -v ON_ERROR_STOP=1 -f "$root/supabase/tests/ideas_schema_and_worker.sql" >/dev/null
echo "Passed ideas_schema_and_worker.sql"
