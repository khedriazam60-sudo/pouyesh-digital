create or replace function private.enqueue_pouyesh_bale_announcement()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
declare content_text text;
begin
  content_text := coalesce(new.title, '') || ' ' || coalesce(new.summary, '');
  if new.is_active = true and new.review_required = false
     and new.status in ('مهلت فعال','اطلاع‌رسانی','منتشر شده')
     and new.registration_url ~ '^https?://'
     and (new.deadline_at is null or new.deadline_at > now())
     and (new.category not in ('مناقصات و مزایدات','مناقصات','خرید','مزایده')
          or content_text ~ '(شیراز|استان فارس)') then
    insert into public.pouyesh_bale_outbox (announcement_id)
    values (new.id) on conflict (announcement_id) do nothing;
  end if;
  return new;
end;
$$;
