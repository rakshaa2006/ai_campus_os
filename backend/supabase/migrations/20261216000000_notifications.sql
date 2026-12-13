-- Slice 5: Notifications, trigger fan-out across slices 1-4, and mark-all-read RPC
-- Prerequisite migrations:
--   20261208000000_profiles_and_roles.sql
--   20261211000000_grant_profiles_to_authenticated.sql
--   20261212000000_announcements.sql
--   20261213000000_events.sql
--   20261214000000_service_requests.sql
--   20261215000000_campusfind.sql

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null check (type in ('announcement', 'event', 'request', 'campusfind', 'system')),
  title text not null check (char_length(btrim(title)) >= 1 and char_length(title) <= 150),
  body text not null default '' check (char_length(body) <= 500),
  link text not null check (link ~ '^/[A-Za-z0-9/_-]*$'),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index notifications_user_read_created_idx
  on public.notifications (user_id, is_read, created_at desc, id asc);

-- Only SELECT and UPDATE (restricted to is_read) for authenticated; triggers insert
grant usage on schema public to authenticated;

revoke all on public.notifications from public, anon, authenticated;
grant select, update on public.notifications to authenticated;

-- Block updating any notification column except is_read
create or replace function public.notifications_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and (
       new.id is distinct from old.id
       or new.user_id is distinct from old.user_id
       or new.type is distinct from old.type
       or new.title is distinct from old.title
       or new.body is distinct from old.body
       or new.link is distinct from old.link
       or new.created_at is distinct from old.created_at
     ) then
    raise exception 'Only is_read can be updated on notifications'
      using errcode = '42501';
  end if;

  return new;
end;
$$;
revoke execute on function public.notifications_before_update() from public, anon, authenticated;

create trigger notifications_before_update_trigger
  before update on public.notifications
  for each row execute function public.notifications_before_update();

-- Internal summary formatting helper
create or replace function public.notifications_truncate_text(
  p_raw text,
  p_limit integer
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when char_length(v_clean) <= p_limit then v_clean
    else left(v_clean, greatest(1, p_limit - 3)) || '...'
  end
  from (
    select regexp_replace(btrim(coalesce(p_raw, '')), '\s+', ' ', 'g') as v_clean
  ) s;
$$;
revoke execute on function public.notifications_truncate_text(text, integer) from public, anon, authenticated;

-- Mark all unread notifications for caller as read
create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer;
begin
  if not public.is_active_user() then
    raise exception 'Permission denied' using errcode = '42501';
  end if;

  update public.notifications
     set is_read = true
   where user_id = (select auth.uid())
     and is_read = false;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;
revoke execute on function public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_all_notifications_read() to authenticated;

-- Row Level Security: public.notifications (one policy per role per action)
alter table public.notifications enable row level security;

create policy "students read own notifications" on public.notifications
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty read own notifications" on public.notifications
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins read own notifications" on public.notifications
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

create policy "students mark own notifications read" on public.notifications
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty mark own notifications read" on public.notifications
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins mark own notifications read" on public.notifications
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

-- 1. Trigger: new announcement -> active audience (excluding author)
create or replace function public.notify_on_announcement_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_body text;
  v_link text;
begin
  v_title := public.notifications_truncate_text(new.title, 150);
  v_body := public.notifications_truncate_text(new.body, 500);
  v_link := '/announcements/' || new.id::text;

  insert into public.notifications (user_id, type, title, body, link)
  select
    p.id,
    'announcement',
    v_title,
    v_body,
    v_link
  from public.profiles p
  where p.status = 'active'
    and p.id <> new.author_id
    and (
      p.role in ('faculty', 'admin')
      or new.audience_type = 'all'
      or (
        new.audience_type = 'department'
        and lower(btrim(coalesce(p.department, ''))) =
            lower(btrim(coalesce(new.target_department, '')))
      )
      or (
        new.audience_type = 'year'
        and p.study_year = new.target_study_year
      )
    );

  return new;
end;
$$;
revoke execute on function public.notify_on_announcement_insert() from public, anon, authenticated;

create trigger announcements_notify_after_insert
  after insert on public.announcements
  for each row execute function public.notify_on_announcement_insert();

-- 2. Trigger: service request status change -> active requester
create or replace function public.notify_on_request_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_body text;
  v_link text;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  v_title := public.notifications_truncate_text(
    new.reference_number || ' updated to ' || replace(new.status, '_', ' '),
    150
  );
  v_body := public.notifications_truncate_text(
    new.title || ' moved from ' || replace(old.status, '_', ' ') ||
      ' to ' || replace(new.status, '_', ' ') || '.',
    500
  );
  v_link := '/requests/' || new.id::text;

  insert into public.notifications (user_id, type, title, body, link)
  select
    p.id,
    'request',
    v_title,
    v_body,
    v_link
  from public.profiles p
  where p.id = new.requester_id
    and p.status = 'active';

  return new;
end;
$$;
revoke execute on function public.notify_on_request_status_change() from public, anon, authenticated;

create trigger service_requests_notify_status_update
  after update on public.service_requests
  for each row execute function public.notify_on_request_status_change();

-- 3. Trigger: new request comment -> other active participant(s) (or admins if unassigned)
create or replace function public.notify_on_request_comment_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_requester_id uuid;
  v_assignee_id uuid;
  v_ref text;
  v_title text;
  v_body text;
  v_link text;
begin
  select r.requester_id, r.assignee_id, r.reference_number
    into v_requester_id, v_assignee_id, v_ref
  from public.service_requests r
  where r.id = new.request_id;

  if not found then
    return new;
  end if;

  v_title := public.notifications_truncate_text(
    'New comment on ' || v_ref,
    150
  );
  v_body := public.notifications_truncate_text(
    new.author_name || ': ' || new.body,
    500
  );
  v_link := '/requests/' || new.request_id::text;

  insert into public.notifications (user_id, type, title, body, link)
  select
    p.id,
    'request',
    v_title,
    v_body,
    v_link
  from public.profiles p
  where p.status = 'active'
    and p.id <> new.author_id
    and (
      p.id = v_requester_id
      or (v_assignee_id is not null and p.id = v_assignee_id)
      or (v_assignee_id is null and new.author_id = v_requester_id and p.role = 'admin')
    );

  return new;
end;
$$;
revoke execute on function public.notify_on_request_comment_insert() from public, anon, authenticated;

create trigger request_comments_notify_after_insert
  after insert on public.request_comments
  for each row execute function public.notify_on_request_comment_insert();

-- 4. Trigger: event cancellation or meaningful detail change -> active RSVPs
create or replace function public.notify_on_event_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_title text;
  v_body text;
  v_link text;
begin
  if new.status is not distinct from old.status
     and new.title is not distinct from old.title
     and new.venue is not distinct from old.venue
     and new.starts_at is not distinct from old.starts_at
     and new.ends_at is not distinct from old.ends_at
     and new.description is not distinct from old.description then
    return new;
  end if;

  v_actor_id := (select auth.uid());
  v_link := '/events/' || new.id::text;

  if new.status = 'cancelled' and old.status <> 'cancelled' then
    v_title := public.notifications_truncate_text(
      'Event cancelled: ' || new.title,
      150
    );
    v_body := public.notifications_truncate_text(
      new.venue || ' — this event has been cancelled.',
      500
    );
  else
    v_title := public.notifications_truncate_text(
      'Event updated: ' || new.title,
      150
    );
    v_body := public.notifications_truncate_text(
      'Schedule or details updated for ' || new.title || ' at ' || new.venue || '.',
      500
    );
  end if;

  insert into public.notifications (user_id, type, title, body, link)
  select
    p.id,
    'event',
    v_title,
    v_body,
    v_link
  from public.event_rsvps r
  join public.profiles p on p.id = r.user_id
  where r.event_id = new.id
    and p.status = 'active'
    and (v_actor_id is null or p.id <> v_actor_id);

  return new;
end;
$$;
revoke execute on function public.notify_on_event_change() from public, anon, authenticated;

create trigger events_notify_after_update
  after update on public.events
  for each row execute function public.notify_on_event_change();

-- 5. Trigger: new CampusFind claim -> active item reporter
create or replace function public.notify_on_item_claim_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reporter_id uuid;
  v_item_title text;
  v_title text;
  v_body text;
  v_link text;
begin
  select li.reporter_id, li.title
    into v_reporter_id, v_item_title
  from public.lost_items li
  where li.id = new.item_id;

  if not found then
    return new;
  end if;

  v_title := public.notifications_truncate_text(
    'New claim on ' || v_item_title,
    150
  );
  v_body := public.notifications_truncate_text(
    new.claimant_name || ': ' || new.message,
    500
  );
  v_link := '/campusfind/' || new.item_id::text;

  insert into public.notifications (user_id, type, title, body, link)
  select
    p.id,
    'campusfind',
    v_title,
    v_body,
    v_link
  from public.profiles p
  where p.id = v_reporter_id
    and p.status = 'active'
    and p.id <> new.claimant_id;

  return new;
end;
$$;
revoke execute on function public.notify_on_item_claim_insert() from public, anon, authenticated;

create trigger item_claims_notify_after_insert
  after insert on public.item_claims
  for each row execute function public.notify_on_item_claim_insert();
