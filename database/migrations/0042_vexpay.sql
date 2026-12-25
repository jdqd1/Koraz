create table public.vexpay_subscriptions (
  id uuid primary key,
  user_id text not null,
  live boolean not null,
  plan text not null check (plan in ('basico','pro','premium')),
  cycle text not null check (cycle in ('mensual','anual')),
  price_id text not null,
  cents integer not null check (cents > 0),
  customer_id text,
  subscription_id text unique,
  invoice_id text,
  paid_until timestamptz,
  ending boolean not null default false,
  canceled boolean not null default false,
  created_at timestamptz not null default now(),
  refreshed_at timestamptz
);
create unique index vexpay_one_subscription on public.vexpay_subscriptions(user_id,live) where not canceled;
create table public.vexpay_events (
  event_id text primary key,
  received_at timestamptz not null default now()
);
revoke all on public.vexpay_subscriptions, public.vexpay_events from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'cediah_runtime') then
    grant select,insert,update on public.vexpay_subscriptions to cediah_runtime;
    grant select,insert on public.vexpay_events to cediah_runtime;
  end if;
end $$;

alter table public.content_items add column requires_subscription boolean not null default false;
-- Keep at least one paid guide when the initial catalog contains only two or three.
with sample as (
  select id, row_number() over (order by published_at desc nulls last, id) as position,
    count(*) over () as total
  from public.content_items where kind='guide' and status='published' and catalog_visibility='catalog'
)
update public.content_items set requires_subscription=true
where id in (select id from sample where position > least(3, greatest(1, total - 1)))
  or (kind in ('quiz','flashcards') and status='published');
