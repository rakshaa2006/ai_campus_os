-- Slice 7: Content reporting, moderate_report RPC, append-only audit log, and announcement removal
-- Prerequisite migrations:
--   20261208000000_profiles_and_roles.sql
--   20261211000000_grant_profiles_to_authenticated.sql
--   20261212000000_announcements.sql
--   20261214000000_service_requests.sql (provides public.prevent_append_only_mutation)
--   20261215000000_campusfind.sql
--   20261216000000_notifications.sql (provides public.notifications_truncate_text)

-- 1. Add soft-removal timestamp to public.announcements and update read/author policies
alter table public.announcements
  add column removed_at timestamptz;

create index announcements_removed_at_idx
  on public.announcements (removed_at)
  where removed_at is null;

-- Replace column-protection function so non-admins cannot alter removed_at or edit removed notices
create or replace function public.announcements_protect_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if new.id is distinct from old.id
       or new.author_id is distinct from old.author_id
       or new.author_name is distinct from old.author_name
       or new.author_role is distinct from old.author_role
       or new.created_at is distinct from old.created_at then
      raise exception 'Author and audit fields cannot be modified';
    end if;

    if coalesce(public.current_user_role(), 'student') <> 'admin' then
      if new.removed_at is distinct from old.removed_at then
        raise exception 'Only administrators can moderate announcement removal status'
          using errcode = '42501';
      end if;

      if old.removed_at is not null then
        raise exception 'Removed announcements cannot be modified'
          using errcode = '42501';
      end if;
    end if;
  end if;

  if new.target_department is not null then
    new.target_department := btrim(new.target_department);
  end if;

  return new;
end;
$$;
revoke execute on function public.announcements_protect_columns() from public, anon, authenticated;

-- Hide removed announcements from everyone except admins
drop policy "students read targeted announcements" on public.announcements;
create policy "students read targeted announcements" on public.announcements
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and removed_at is null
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

drop policy "faculty read all announcements" on public.announcements;
create policy "faculty read all announcements" on public.announcements
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and removed_at is null
  );

drop policy "faculty update own announcements" on public.announcements;
create policy "faculty update own announcements" on public.announcements
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and author_id = (select auth.uid())
    and removed_at is null
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and author_id = (select auth.uid())
    and removed_at is null
  );

drop policy "faculty delete own announcements" on public.announcements;
create policy "faculty delete own announcements" on public.announcements
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and author_id = (select auth.uid())
    and removed_at is null
  );

-- 2. Moderation reports table
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('announcement', 'campusfind')),
  target_id uuid not null,
  reason text not null check (char_length(btrim(reason)) >= 1 and char_length(reason) <= 500),
  target_preview text not null default '',
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reporter_name text not null,
  status text not null default 'open' check (status in ('open', 'dismissed', 'removed')),
  handled_by uuid references public.profiles (id) on delete set null,
  handled_by_name text,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  constraint reports_unique_reporter_target unique (reporter_id, target_type, target_id)
);

create index reports_status_created_idx
  on public.reports (status, created_at desc, id asc);
create index reports_reporter_idx
  on public.reports (reporter_id, created_at desc);
create index reports_target_idx
  on public.reports (target_type, target_id);

-- 3. Append-only audit log (written only by SECURITY DEFINER functions)
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_name text not null,
  action text not null check (char_length(btrim(action)) >= 1 and char_length(action) <= 80),
  target_type text not null check (target_type in ('announcement', 'campusfind', 'report')),
  target_id uuid not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_created_idx
  on public.audit_log (created_at desc, id asc);

-- Table grants (reports updated solely via moderate_report; audit_log is SELECT-only for admins)
grant usage on schema public to authenticated;

revoke all on public.reports from public, anon, authenticated;
grant select, insert on public.reports to authenticated;

revoke all on public.audit_log from public, anon, authenticated;
grant select on public.audit_log to authenticated;

-- Immutability trigger on audit_log (blocks UPDATE and DELETE for everyone)
create trigger audit_log_immutable_trigger
  before update or delete on public.audit_log
  for each row execute function public.prevent_append_only_mutation();

-- Before insert on reports: fill reporter, snapshot preview, force open status, validate target
create or replace function public.reports_before_insert()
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
  v_dept text;
  v_year smallint;
  v_ann_title text;
  v_ann_body text;
  v_ann_audience text;
  v_ann_dept text;
  v_ann_year smallint;
  v_ann_removed_at timestamptz;
  v_cf_kind text;
  v_cf_title text;
  v_cf_desc text;
  v_cf_status text;
  v_preview text;
begin
  v_actor_id := coalesce((select auth.uid()), new.reporter_id);

  if v_actor_id is null then
    raise exception 'Reporter is required';
  end if;

  if (select auth.uid()) is not null and not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;

  select p.full_name, p.email, p.role, p.department, p.study_year
    into v_full_name, v_email, v_role, v_dept, v_year
  from public.profiles p
  where p.id = v_actor_id;

  if not found then
    raise exception 'Reporter profile not found';
  end if;

  if new.target_type = 'announcement' then
    select a.title, a.body, a.audience_type, a.target_department, a.target_study_year, a.removed_at
      into v_ann_title, v_ann_body, v_ann_audience, v_ann_dept, v_ann_year, v_ann_removed_at
    from public.announcements a
    where a.id = new.target_id;

    if not found or v_ann_removed_at is not null then
      raise exception 'Target announcement not found';
    end if;

    if v_role = 'student' then
      if not (
        v_ann_audience = 'all'
        or (
          v_ann_audience = 'department'
          and lower(btrim(coalesce(v_ann_dept, ''))) = lower(btrim(coalesce(v_dept, '')))
        )
        or (
          v_ann_audience = 'year'
          and v_ann_year = v_year
        )
      ) then
        raise exception 'Target announcement not found';
      end if;
    end if;

    v_preview := public.notifications_truncate_text(
      v_ann_title || ' — ' || v_ann_body,
      300
    );
  elsif new.target_type = 'campusfind' then
    select li.kind, li.title, li.description, li.status
      into v_cf_kind, v_cf_title, v_cf_desc, v_cf_status
    from public.lost_items li
    where li.id = new.target_id;

    if not found or v_cf_status = 'removed' then
      raise exception 'Target CampusFind post not found';
    end if;

    v_preview := public.notifications_truncate_text(
      initcap(v_cf_kind) || ': ' || v_cf_title || ' — ' || v_cf_desc,
      300
    );
  else
    raise exception 'Unsupported report target type';
  end if;

  new.reporter_id := v_actor_id;
  new.reporter_name := coalesce(
    nullif(btrim(v_full_name), ''),
    split_part(v_email, '@', 1)
  );
  new.target_preview := v_preview;
  new.reason := btrim(new.reason);
  new.status := 'open';
  new.handled_by := null;
  new.handled_by_name := null;
  new.handled_at := null;

  return new;
end;
$$;
revoke execute on function public.reports_before_insert() from public, anon, authenticated;

create trigger reports_before_insert_trigger
  before insert on public.reports
  for each row execute function public.reports_before_insert();

-- Single-transaction SECURITY DEFINER moderation handler (admin-only)
create or replace function public.moderate_report(
  p_report_id uuid,
  p_decision text
)
returns public.reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_actor_full_name text;
  v_actor_email text;
  v_actor_name text;
  v_report public.reports%rowtype;
  v_updated public.reports%rowtype;
begin
  v_actor_id := (select auth.uid());

  if v_actor_id is null
     or not public.is_active_user()
     or coalesce(public.current_user_role(), 'student') <> 'admin' then
    raise exception 'Only active administrators can moderate reports'
      using errcode = '42501';
  end if;

  if p_decision not in ('dismissed', 'removed') then
    raise exception 'Moderation decision must be dismissed or removed';
  end if;

  select *
    into v_report
  from public.reports r
  where r.id = p_report_id
  for update;

  if not found then
    raise exception 'Report not found';
  end if;

  if v_report.status <> 'open' then
    raise exception 'Report has already been handled';
  end if;

  select p.full_name, p.email
    into v_actor_full_name, v_actor_email
  from public.profiles p
  where p.id = v_actor_id;

  v_actor_name := coalesce(
    nullif(btrim(v_actor_full_name), ''),
    split_part(v_actor_email, '@', 1)
  );

  update public.reports
     set status = p_decision,
         handled_by = v_actor_id,
         handled_by_name = v_actor_name,
         handled_at = now()
   where id = p_report_id
  returning * into v_updated;

  if p_decision = 'removed' then
    if v_report.target_type = 'announcement' then
      update public.announcements
         set removed_at = coalesce(removed_at, now())
       where id = v_report.target_id;
    elsif v_report.target_type = 'campusfind' then
      update public.lost_items
         set status = 'removed'
       where id = v_report.target_id;
    end if;
  end if;

  insert into public.audit_log (
    actor_id,
    actor_name,
    action,
    target_type,
    target_id,
    details
  ) values (
    v_actor_id,
    v_actor_name,
    'report_' || p_decision,
    v_report.target_type,
    v_report.target_id,
    jsonb_build_object(
      'report_id', v_report.id,
      'decision', p_decision,
      'reason', v_report.reason,
      'target_preview', v_report.target_preview
    )
  );

  return v_updated;
end;
$$;
revoke execute on function public.moderate_report(uuid, text) from public, anon;
grant execute on function public.moderate_report(uuid, text) to authenticated;

-- Row Level Security: public.reports (one policy per role per action)
alter table public.reports enable row level security;

create policy "students read own reports" on public.reports
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and reporter_id = (select auth.uid())
  );

create policy "faculty read own reports" on public.reports
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and reporter_id = (select auth.uid())
  );

create policy "admins read all reports" on public.reports
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "students insert own reports" on public.reports
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
  );

create policy "faculty insert own reports" on public.reports
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
  );

create policy "admins insert own reports" on public.reports
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

-- Row Level Security: public.audit_log (admins read only)
alter table public.audit_log enable row level security;

create policy "admins read audit log" on public.audit_log
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );
