create table if not exists public.pouyesh_bale_outbox (
  id bigint generated always as identity primary key,
  announcement_id uuid not null unique references public.pouyesh_announcements(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','sending','sent','skipped','failed')),
  attempts integer not null default 0,
  bale_message_id bigint,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pouyesh_bale_outbox_pending_idx on public.pouyesh_bale_outbox (status, created_at);
alter table public.pouyesh_bale_outbox enable row level security;
revoke all on public.pouyesh_bale_outbox from anon, authenticated;
grant all on public.pouyesh_bale_outbox to service_role;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create or replace function private.enqueue_pouyesh_bale_announcement()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  if new.is_active = true and new.review_required = false
     and new.status in ('مهلت فعال','اطلاع‌رسانی','منتشر شده')
     and new.registration_url ~ '^https?://'
     and (new.deadline_at is null or new.deadline_at > now()) then
    insert into public.pouyesh_bale_outbox (announcement_id)
    values (new.id) on conflict (announcement_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.enqueue_pouyesh_bale_announcement() from public, anon, authenticated;
drop trigger if exists pouyesh_announcement_bale_enqueue on public.pouyesh_announcements;
create trigger pouyesh_announcement_bale_enqueue
after insert or update of title, summary, category, source_name, registration_url, is_active, status, review_required, deadline_at
on public.pouyesh_announcements for each row execute function private.enqueue_pouyesh_bale_announcement();
