create table if not exists public.vc_tv_alerts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default '00000000-0000-0000-0000-000000000001'
              references public.vc_users (id) on delete cascade,
  status      text not null check (status in ('valid', 'unchecked')),
  indicator   text not null default 'RVJ' check (char_length(indicator) <= 60),
  action      text not null check (action in ('BUY', 'SELL', 'CHECK')),
  symbol      text not null check (char_length(symbol) between 1 and 120),
  pair        text check (pair ~ '^[A-Z]{6}$'),
  timeframe   text check (char_length(timeframe) <= 12),
  price       numeric(18, 8),
  reason      text check (char_length(reason) <= 300),
  ema20       numeric(18, 8),
  ema50       numeric(18, 8),
  ema200      numeric(18, 8),
  macd        numeric(18, 8),
  chart_url   text check (char_length(chart_url) <= 500),
  dedupe_key  text not null check (char_length(dedupe_key) <= 120),
  alerted_at  timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists vc_tv_alerts_user_time_idx on public.vc_tv_alerts (user_id, alerted_at desc);
create index if not exists vc_tv_alerts_user_pair_idx on public.vc_tv_alerts (user_id, pair, alerted_at desc);

alter table public.vc_tv_alerts enable row level security;
revoke all on public.vc_tv_alerts from anon, authenticated;;
