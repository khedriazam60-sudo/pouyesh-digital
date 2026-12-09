create table if not exists public.traffic_events (
  id bigint generated always as identity primary key,
  event_id uuid not null unique,
  event_type text not null check (event_type in ('page_view','contact_click')),
  page_path text not null check (length(page_path) <= 500),
  referrer_host text,
  utm_source text,
  utm_campaign text,
  created_at timestamptz not null default now()
);
create index if not exists traffic_events_created_at_idx on public.traffic_events (created_at desc);
create index if not exists traffic_events_page_created_idx on public.traffic_events (page_path, created_at desc);
alter table public.traffic_events enable row level security;
revoke all on public.traffic_events from anon, authenticated;
grant all on public.traffic_events to service_role;
