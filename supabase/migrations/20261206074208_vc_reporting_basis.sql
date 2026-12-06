alter table public.vc_trades
  alter column profit_usd type numeric(20,8),
  add column if not exists native_amount numeric,
  add column if not exists native_currency text,
  add column if not exists fx_rate numeric check (fx_rate > 0),
  add column if not exists fx_date date;
alter table public.vc_account_events
  alter column amount_usd type numeric(20,8),
  add column if not exists native_amount numeric,
  add column if not exists native_currency text,
  add column if not exists fx_rate numeric check (fx_rate > 0),
  add column if not exists fx_date date,
  add column if not exists flow_class text check (flow_class in ('external','operating','unclassified'));
alter table public.vc_trading_accounts add column if not exists rule_timezone text default 'UTC';

update public.vc_trades set native_amount = profit_usd
 where import_key like 'mt5:%' and native_amount is null;
update public.vc_account_events set native_amount = amount_usd, flow_class = 'unclassified'
 where import_key like 'mt5:%' and native_amount is null;
update public.vc_mt5_links l set history_synced_at = null
 where revoked_at is null and (
 exists(select 1 from public.vc_trades t where t.account_id=l.account_id and t.import_key like 'mt5:%' and t.fx_rate is null)
 or exists(select 1 from public.vc_account_events e where e.account_id=l.account_id and e.import_key like 'mt5:%' and e.fx_rate is null));

drop function if exists public.vc_mt5_equity_series(uuid[], timestamptz, int);
create function public.vc_mt5_equity_series(p_links uuid[], p_since timestamptz, p_bucket_seconds int)
returns table(at timestamptz, balance numeric, equity numeric, drawdown_pct numeric)
language sql stable security invoker set search_path = '' as $$
 with samples as (
   select e.*, date_bin(make_interval(secs => p_bucket_seconds), e.at, 'epoch'::timestamptz) as bucket,
          max(e.equity) over (order by e.at,e.link_id) as peak
   from public.vc_mt5_equity e where e.link_id=any(p_links) and e.at>=p_since
 ), buckets as (
   select distinct on (s.bucket) s.at,s.balance,s.equity,
          min(100*(s.equity/nullif(s.peak,0)-1)) filter(where s.peak>0) over(partition by s.bucket) as dd
   from samples s order by s.bucket,s.at desc,s.link_id
 )
 select b.at,b.balance,b.equity,b.dd from buckets b order by b.at;
$$;
revoke execute on function public.vc_mt5_equity_series(uuid[],timestamptz,int) from public,anon,authenticated;
grant execute on function public.vc_mt5_equity_series(uuid[],timestamptz,int) to service_role;;
