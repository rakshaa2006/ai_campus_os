-- Slice 1: Announcements & helper functions
-- Prerequisite migrations:
--   20261208000000_profiles_and_roles.sql
--   20261211000000_grant_profiles_to_authenticated.sql

-- Helper functions used across Module 3 RLS policies
create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and status = 'active'
  )
$$;
revoke execute on function public.is_active_user() from public, anon;
grant execute on function public.is_active_user() to authenticated;

create or replace function public.current_user_department()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select department from public.profiles where id = (select auth.uid())
$$;
revoke execute on function public.current_user_department() from public, anon;
grant execute on function public.current_user_department() to authenticated;

create or replace function public.current_user_study_year()
returns smallint
language sql
stable
security definer
set search_path = ''
as $$
  select study_year from public.profiles where id = (select auth.uid())
$$;
revoke execute on function public.current_user_study_year() from public, anon;
grant execute on function public.current_user_study_year() to authenticated;

-- Announcements table
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 150),
  body text not null check (char_length(btrim(body)) >= 1 and char_length(body) <= 10000),
  category text not null check (category in ('academic', 'campus', 'administrative', 'safety')),
  is_pinned boolean not null default false,
  is_urgent boolean not null default false,
  audience_type text not null default 'all' check (audience_type in ('all', 'department', 'year')),
  target_department text,
  target_study_year smallint check (target_study_year is null or target_study_year between 1 and 6),
  author_id uuid not null references public.profiles (id) on delete cascade,
  author_name text not null,
  author_role public.user_role not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint announcements_audience_check check (
    (audience_type = 'all' and target_department is null and target_study_year is null)
    or (
      audience_type = 'department'
      and target_department is not null
      and char_length(btrim(target_department)) > 0
      and target_study_year is null
    )
    or (
      audience_type = 'year'
      and target_study_year between 1 and 6
      and target_department is null
    )
  )
);

create index announcements_pinned_created_idx
  on public.announcements (is_pinned desc, created_at desc);
create index announcements_author_id_idx
  on public.announcements (author_id);
create index announcements_category_idx
  on public.announcements (category);
create index announcements_audience_idx
  on public.announcements (audience_type, target_department, target_study_year);

-- Read receipts table (private per user)
create table public.announcement_reads (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create index announcement_reads_user_id_idx
  on public.announcement_reads (user_id);

-- Table grants (RLS still enforces row/role access; anon stays blocked)
grant usage on schema public to authenticated;

revoke all on public.announcements from public, anon;
grant select, insert, update, delete on public.announcements to authenticated;

revoke all on public.announcement_reads from public, anon;
grant select, insert on public.announcement_reads to authenticated;

-- Database-filled ownership fields on insert
create or replace function public.announcements_fill_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_full_name text;
  v_email text;
  v_role public.user_role;
begin
  v_actor_id := coalesce((select auth.uid()), new.author_id);

  if v_actor_id is null then
    raise exception 'Author is required';
  end if;

  select p.full_name, p.email, p.role
    into v_full_name, v_email, v_role
  from public.profiles p
  where p.id = v_actor_id;

  if not found then
    raise exception 'Author profile not found';
  end if;

  new.author_id := v_actor_id;
  new.author_name := coalesce(
    nullif(btrim(v_full_name), ''),
    split_part(v_email, '@', 1)
  );
  new.author_role := v_role;

  if new.target_department is not null then
    new.target_department := btrim(new.target_department);
  end if;

  return new;
end;
$$;
revoke execute on function public.announcements_fill_author() from public, anon, authenticated;

create trigger announcements_before_insert
  before insert on public.announcements
  for each row execute function public.announcements_fill_author();

-- Protect ownership and audit fields on update
create or replace function public.announcements_protect_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and (
       new.id is distinct from old.id
       or new.author_id is distinct from old.author_id
       or new.author_name is distinct from old.author_name
       or new.author_role is distinct from old.author_role
       or new.created_at is distinct from old.created_at
     ) then
    raise exception 'Author and audit fields cannot be modified';
  end if;

  if new.target_department is not null then
    new.target_department := btrim(new.target_department);
  end if;

  return new;
end;
$$;
revoke execute on function public.announcements_protect_columns() from public, anon, authenticated;

create trigger announcements_protect_columns_trigger
  before update on public.announcements
  for each row execute function public.announcements_protect_columns();

create trigger announcements_set_updated_at
  before update on public.announcements
  for each row execute function public.set_updated_at();

-- Row Level Security: public.announcements (one policy per role per action)
alter table public.announcements enable row level security;

create policy "students read targeted announcements" on public.announcements
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and (
      audience_type = 'all'
      or (
        audience_type = 'department'
        and lower(btrim(target_department)) = lower(btrim(coalesce((select public.current_user_department()), '')))
      )
      or (
        audience_type = 'year'
        and target_study_year = (select public.current_user_study_year())
      )
    )
  );

create policy "faculty read all announcements" on public.announcements
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
  );

create policy "admins read all announcements" on public.announcements
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "faculty insert announcements" on public.announcements
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
  );

create policy "admins insert announcements" on public.announcements
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "faculty update own announcements" on public.announcements
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and author_id = (select auth.uid())
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and author_id = (select auth.uid())
  );

create policy "admins update any announcement" on public.announcements
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "faculty delete own announcements" on public.announcements
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and author_id = (select auth.uid())
  );

create policy "admins delete any announcement" on public.announcements
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

-- Row Level Security: public.announcement_reads (one policy per role per action)
alter table public.announcement_reads enable row level security;

create policy "students read own announcement reads" on public.announcement_reads
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty read own announcement reads" on public.announcement_reads
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins read own announcement reads" on public.announcement_reads
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

create policy "students insert own announcement reads" on public.announcement_reads
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.announcements a where a.id = announcement_id
    )
  );

create policy "faculty insert own announcement reads" on public.announcement_reads
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.announcements a where a.id = announcement_id
    )
  );

create policy "admins insert own announcement reads" on public.announcement_reads
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.announcements a where a.id = announcement_id
    )
  );
