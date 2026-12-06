-- Tests Ideas schema, RLS isolation, worker key RPCs, lease reclamation, and waiting_reply starvation fix.
begin;

insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222')
on conflict (id) do nothing;

-- Register 64-hex worker key for owner 1
insert into public.idea_worker_keys (owner, key_digest)
values (
  '11111111-1111-4111-8111-111111111111',
  sha256(convert_to('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'UTF8'))
)
on conflict (owner) do update set key_digest = excluded.key_digest;

-- 1. Anon cannot read or write tables directly
set local role anon;
do $$
declare c int;
begin
  begin
    select count(*) into c from public.idea_runs;
    raise exception 'anon should not select from idea_runs';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into c from public.idea_worker_keys;
    raise exception 'anon should not select from idea_worker_keys';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 2. Invalid worker key is rejected by RPCs
do $$
begin
  begin
    perform public.idea_worker_heartbeat('badkey', '2', 'w1', 120);
    raise exception 'invalid key should fail';
  exception when raise_exception then null;
  end;
end $$;

-- 3. Valid worker key heartbeats and creates owner row
do $$
declare hb jsonb;
begin
  hb := public.idea_worker_heartbeat('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '2', 'w1', 120);
  if (hb ->> 'owner')::uuid <> '11111111-1111-4111-8111-111111111111' then
    raise exception 'unexpected owner from heartbeat: %', hb;
  end if;
end $$;

-- 4. Owner 1 can create runs, pause queue, and claim_next respects paused & retry_after
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);

insert into public.idea_runs (id, run, status, stage, input)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', '2026-12-06-future', 'queued', 'intake', '{"text":"future"}'),
  ('aaaaaaaa-0000-4000-8000-000000000002', '2026-12-06-due', 'queued', 'intake', '{"text":"due"}');

reset role;
update public.idea_runs set retry_after = now() + interval '1 hour' where id = 'aaaaaaaa-0000-4000-8000-000000000001';

-- Pause queue as owner 1
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select public.set_idea_worker_paused(true);

set local role anon;
do $$
declare res jsonb;
begin
  res := public.idea_worker_claim_next('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'w1', 120);
  if res is not null then
    raise exception 'paused worker must not claim run, got %', res;
  end if;
end $$;

-- Unpause as owner 1 -> claims the due run (skips future retry_after)
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select public.set_idea_worker_paused(false);

set local role anon;
do $$
declare res jsonb;
begin
  res := public.idea_worker_claim_next('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'w1', 120);
  if res is null or (res -> 'run' ->> 'id')::uuid <> 'aaaaaaaa-0000-4000-8000-000000000002' then
    raise exception 'expected due run, got %', res;
  end if;
  -- Posting message on running run works; updating to waiting_reply clears lease
  perform public.idea_worker_post_message('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'aaaaaaaa-0000-4000-8000-000000000002', 'ai', 'question', 'Q?', '{"choices":["A"]}'::jsonb, '{"stage":"intake"}'::jsonb);
  perform public.idea_worker_update_run('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'aaaaaaaa-0000-4000-8000-000000000002', array['running'], '{"status":"waiting_reply"}'::jsonb);
end $$;

-- 5. Verify waiting_reply does NOT starve past 20 older unanswered runs
reset role;
insert into public.idea_runs (id, owner, run, status, stage, created_at)
select gen_random_uuid(), '11111111-1111-4111-8111-111111111111', '2026-12-06-old-' || g, 'waiting_reply', 'intake', now() - interval '10 days'
from generate_series(1, 25) g;

-- Owner 1 answers the question on run ...0002
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
update public.idea_messages
  set answer = '{"choice":"A"}'::jsonb, answered_at = now()
  where run_id = 'aaaaaaaa-0000-4000-8000-000000000002' and kind = 'question';

-- Owner 2 cannot see Owner 1's runs
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
do $$
declare c int;
begin
  select count(*) into c from public.idea_runs;
  if c <> 0 then raise exception 'cross-owner leak'; end if;
end $$;

set local role anon;
do $$
declare res jsonb;
begin
  res := public.idea_worker_claim_next('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'w1', 120);
  if res is null or (res -> 'run' ->> 'id')::uuid <> 'aaaaaaaa-0000-4000-8000-000000000002' or (res -> 'reply_message' ->> 'kind') <> 'question' then
    raise exception 'waiting_reply starved or missing reply_message: %', res;
  end if;
end $$;

-- 6. Expired lease is reclaimed automatically
reset role;
update public.idea_runs set status = 'running', lease_owner = 'dead-w', lease_expires_at = now() - interval '5 minutes'
where id = 'aaaaaaaa-0000-4000-8000-000000000002';

set local role anon;
do $$
declare res jsonb;
begin
  res := public.idea_worker_claim_next('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'w2', 120);
  if res is null or (res -> 'run' ->> 'id')::uuid <> 'aaaaaaaa-0000-4000-8000-000000000002' then
    raise exception 'expired lease was not reclaimed: %', res;
  end if;
end $$;

rollback;
