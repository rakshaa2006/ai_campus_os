-- ============================================================================
-- Pre-deployment security hardening
-- 1. Enforce active-account check when users update their own profile.
-- 2. Add length checks on profiles.full_name and profiles.department (NOT VALID
--    validates all new inserts and updates without failing on legacy test rows).
-- 3. Prevent students and faculty from signing/reading CampusFind photos tied
--    to items that have been moderated/removed, and index lost_items(photo_path).
-- ============================================================================

drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles
  for update to authenticated
  using (
    id = (select auth.uid())
    and (select public.is_active_user())
  )
  with check (
    id = (select auth.uid())
    and (select public.is_active_user())
  );

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_full_name_len_chk'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_full_name_len_chk
      check (char_length(full_name) <= 120) not valid;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_department_len_chk'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_department_len_chk
      check (department is null or char_length(department) <= 100) not valid;
  end if;
end
$$;

create index if not exists lost_items_photo_path_idx
  on public.lost_items (photo_path)
  where photo_path is not null;

drop policy if exists "campusfind students read photos" on storage.objects;
create policy "campusfind students read photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and not exists (
      select 1
      from public.lost_items li
      where li.photo_path = storage.objects.name
        and li.status = 'removed'
    )
  );

drop policy if exists "campusfind faculty read photos" on storage.objects;
create policy "campusfind faculty read photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and not exists (
      select 1
      from public.lost_items li
      where li.photo_path = storage.objects.name
        and li.status = 'removed'
    )
  );
