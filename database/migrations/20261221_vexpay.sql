create table public.vex_orders (
  id uuid primary key,
  buyer text not null,
  live boolean not null,
  cents integer not null check (cents between 1 and 10000000),
  course_ids text[] not null,
  method text not null check (method in ('pago_movil','c2p')),
  session_id text unique,
  payment_id text unique,
  state text not null default 'creating'
    check (state in ('creating','open','processing','failed','paid','expired','canceled','reversed','rejected')),
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  confirmed_at timestamptz,
  webhook_at timestamptz,
  valid_until timestamptz,
  check (live or valid_until is null),
  check (state <> 'paid' or (payment_id is not null and confirmed_at is not null))
);
create unique index vex_one_checkout on public.vex_orders (buyer, live)
  where state in ('creating','open','processing','failed');
create index vex_history on public.vex_orders (buyer, live, created_at desc);
create table public.vex_events (
  event_id text primary key,
  order_id uuid references public.vex_orders(id),
  kind text not null,
  received_at timestamptz not null default now()
);

-- Keep academic grants separate from purchased access. Reversals and expiry
-- automatically disappear from this view without changing academic records.
create view public.vex_active_courses as
select buyer, course_id, max(valid_until) as access_ends_at
from public.vex_orders cross join lateral unnest(course_ids) as granted(course_id)
where live and state='paid' and valid_until>now()
group by buyer,course_id;

do $$
begin
  if exists(select from pg_roles where rolname='cediah_runtime') then
    grant select,insert,update on public.vex_orders to cediah_runtime;
    grant select,insert on public.vex_events to cediah_runtime;
    grant select on public.vex_active_courses to cediah_runtime;
  end if;
end $$;
