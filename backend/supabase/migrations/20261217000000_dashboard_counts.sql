-- Slice 6: Security-invoker dashboard count functions (caller RLS applies)
-- Prerequisite migrations:
--   20261208000000_profiles_and_roles.sql
--   20261212000000_announcements.sql
--   20261215000000_campusfind.sql

create or replace function public.get_unread_announcement_count()
returns integer
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_active_user() then
    raise exception 'Permission denied' using errcode = '42501';
  end if;

  return (
    select count(*)::integer
    from public.announcements a
    where not exists (
      select 1
      from public.announcement_reads ar
      where ar.announcement_id = a.id
        and ar.user_id = (select auth.uid())
    )
  );
end;
$$;
revoke execute on function public.get_unread_announcement_count() from public, anon;
grant execute on function public.get_unread_announcement_count() to authenticated;

create or replace function public.get_campusfind_update_count()
returns integer
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_active_user() then
    raise exception 'Permission denied' using errcode = '42501';
  end if;

  return (
    select count(*)::integer
    from public.lost_items li
    where (
      li.reporter_id = (select auth.uid())
      and li.status in ('claim_pending', 'returned')
    )
    or li.created_at >= (now() - interval '7 days')
  );
end;
$$;
revoke execute on function public.get_campusfind_update_count() from public, anon;
grant execute on function public.get_campusfind_update_count() to authenticated;
