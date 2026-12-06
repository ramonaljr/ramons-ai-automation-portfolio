alter table public.vc_insights
    add column if not exists ret_1w_observed_on date,
    add column if not exists ret_1m_observed_on date;

alter table public.vc_price_alerts
    add column if not exists delivery_state text check (delivery_state in ('pending','retry','sent','failed','no_devices')),
    add column if not exists delivery_attempts integer not null default 0,
    add column if not exists next_delivery_at timestamptz,
    add column if not exists delivery_payload jsonb,
    add column if not exists delivered_devices jsonb not null default '[]',
    add column if not exists delivery_note text;

create index if not exists vc_price_alerts_delivery_due
    on public.vc_price_alerts(next_delivery_at) where delivery_state in ('pending','retry');;
