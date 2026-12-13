-- Slice 2: Events, capacity-locked RSVPs, private saves, and attendee count RPCs
-- Prerequisite migrations:
--   20261208000000_profiles_and_roles.sql
--   20261211000000_grant_profiles_to_authenticated.sql
--   20261212000000_announcements.sql

-- Events table (events are cancelled, never deleted)
create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 150),
  description text not null default '' check (char_length(description) <= 5000),
  category text not null default 'seminar' check (category in ('academic', 'seminar', 'workshop', 'competition', 'project_expo', 'campus')),
  venue text not null check (char_length(btrim(venue)) >= 1 and char_length(venue) <= 150),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer check (capacity is null or capacity > 0),
  status text not null default 'published' check (status in ('published', 'cancelled')),
  organiser_id uuid not null references public.profiles (id) on delete cascade,
  organiser_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_time_order_check check (ends_at > starts_at)
);

create index events_starts_at_idx
  on public.events (starts_at asc, id asc);
create index events_organiser_id_idx
  on public.events (organiser_id);
create index events_status_idx
  on public.events (status);
create index events_category_idx
  on public.events (category);

-- Event RSVPs (one per person per event)
create table public.event_rsvps (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index event_rsvps_user_id_idx
  on public.event_rsvps (user_id);

-- Private bookmarked events (Saved tab)
create table public.event_saves (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index event_saves_user_id_idx
  on public.event_saves (user_id);

-- Table grants (no DELETE grant on events; anon stays blocked)
grant usage on schema public to authenticated;

revoke all on public.events from public, anon;
grant select, insert, update on public.events to authenticated;

revoke all on public.event_rsvps from public, anon;
grant select, insert, delete on public.event_rsvps to authenticated;

revoke all on public.event_saves from public, anon;
grant select, insert, delete on public.event_saves to authenticated;

-- Database-filled organiser fields on insert
create or replace function public.events_fill_organiser()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_full_name text;
  v_email text;
begin
  v_actor_id := coalesce((select auth.uid()), new.organiser_id);

  if v_actor_id is null then
    raise exception 'Organiser is required';
  end if;

  select p.full_name, p.email
    into v_full_name, v_email
  from public.profiles p
  where p.id = v_actor_id;

  if not found then
    raise exception 'Organiser profile not found';
  end if;

  new.organiser_id := v_actor_id;
  new.organiser_name := coalesce(
    nullif(btrim(v_full_name), ''),
    split_part(v_email, '@', 1)
  );
  new.status := 'published';
  new.venue := btrim(new.venue);

  return new;
end;
$$;
revoke execute on function public.events_fill_organiser() from public, anon, authenticated;

create trigger events_before_insert
  before insert on public.events
  for each row execute function public.events_fill_organiser();

-- Protect organiser & audit fields and guard capacity decreases on update
create or replace function public.events_protect_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rsvp_count integer;
begin
  if (select auth.uid()) is not null
     and (
       new.id is distinct from old.id
       or new.organiser_id is distinct from old.organiser_id
       or new.organiser_name is distinct from old.organiser_name
       or new.created_at is distinct from old.created_at
     ) then
    raise exception 'Organiser and audit fields cannot be modified';
  end if;

  if new.capacity is not null
     and (old.capacity is null or new.capacity < old.capacity) then
    select count(*)::integer
      into v_rsvp_count
    from public.event_rsvps
    where event_id = new.id;

    if v_rsvp_count > new.capacity then
      raise exception 'Capacity cannot be lower than current attendee count';
    end if;
  end if;

  new.venue := btrim(new.venue);
  return new;
end;
$$;
revoke execute on function public.events_protect_columns() from public, anon, authenticated;

create trigger events_protect_columns_trigger
  before update on public.events
  for each row execute function public.events_protect_columns();

create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

-- Concurrency-safe RSVP gatekeeper: locks the event row FOR UPDATE
create or replace function public.event_rsvps_check_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_status text;
  v_starts_at timestamptz;
  v_capacity integer;
  v_rsvp_count integer;
begin
  v_actor_id := (select auth.uid());

  if v_actor_id is not null then
    if not public.is_active_user() then
      raise exception 'Only active users can RSVP' using errcode = '42501';
    end if;

    if new.user_id is null then
      new.user_id := v_actor_id;
    elsif new.user_id is distinct from v_actor_id then
      raise exception 'Cannot RSVP for another user' using errcode = '42501';
    end if;
  end if;

  if new.user_id is null then
    raise exception 'User is required for RSVP';
  end if;

  -- Lock parent event row so concurrent RSVPs serialize on capacity checks
  select e.status, e.starts_at, e.capacity
    into v_status, v_starts_at, v_capacity
  from public.events e
  where e.id = new.event_id
  for update;

  if not found then
    raise exception 'Event not found';
  end if;

  if v_status <> 'published' then
    raise exception 'Event is cancelled';
  end if;

  if v_starts_at <= now() then
    raise exception 'Event has already started';
  end if;

  if exists (
    select 1
    from public.event_rsvps r
    where r.event_id = new.event_id
      and r.user_id = new.user_id
  ) then
    raise exception 'Duplicate RSVP' using errcode = '23505';
  end if;

  if v_capacity is not null then
    select count(*)::integer
      into v_rsvp_count
    from public.event_rsvps r
    where r.event_id = new.event_id;

    if v_rsvp_count >= v_capacity then
      raise exception 'Event is at full capacity';
    end if;
  end if;

  return new;
end;
$$;
revoke execute on function public.event_rsvps_check_capacity() from public, anon, authenticated;

create trigger event_rsvps_before_insert
  before insert on public.event_rsvps
  for each row execute function public.event_rsvps_check_capacity();

-- Attendee count RPC functions (expose only numbers, never user IDs)
create or replace function public.get_event_attendee_count(p_event_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_active_user() then
    raise exception 'Permission denied' using errcode = '42501';
  end if;

  return (
    select count(*)::integer
    from public.event_rsvps
    where event_id = p_event_id
  );
end;
$$;
revoke execute on function public.get_event_attendee_count(uuid) from public, anon;
grant execute on function public.get_event_attendee_count(uuid) to authenticated;

create or replace function public.get_event_attendee_counts(p_event_ids uuid[])
returns table (event_id uuid, attendee_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_active_user() then
    raise exception 'Permission denied' using errcode = '42501';
  end if;

  return query
  select r.event_id, count(*)::integer as attendee_count
  from public.event_rsvps r
  where r.event_id = any(coalesce(p_event_ids, '{}'::uuid[]))
  group by r.event_id;
end;
$$;
revoke execute on function public.get_event_attendee_counts(uuid[]) from public, anon;
grant execute on function public.get_event_attendee_counts(uuid[]) to authenticated;

-- Row Level Security: public.events (one policy per role per action; no delete)
alter table public.events enable row level security;

create policy "students read events" on public.events
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
  );

create policy "faculty read events" on public.events
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
  );

create policy "admins read events" on public.events
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "faculty insert events" on public.events
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
  );

create policy "admins insert events" on public.events
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "faculty update own events" on public.events
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and organiser_id = (select auth.uid())
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and organiser_id = (select auth.uid())
  );

create policy "admins update any event" on public.events
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

-- Row Level Security: public.event_rsvps (one policy per role per action)
alter table public.event_rsvps enable row level security;

create policy "students read own event rsvps" on public.event_rsvps
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty read own or organised event rsvps" on public.event_rsvps
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and (
      user_id = (select auth.uid())
      or exists (
        select 1
        from public.events e
        where e.id = event_id
          and e.organiser_id = (select auth.uid())
      )
    )
  );

create policy "admins read all event rsvps" on public.event_rsvps
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "students insert own event rsvps" on public.event_rsvps
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty insert own event rsvps" on public.event_rsvps
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins insert own event rsvps" on public.event_rsvps
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

create policy "students delete own event rsvps" on public.event_rsvps
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty delete own event rsvps" on public.event_rsvps
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins delete own event rsvps" on public.event_rsvps
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

-- Row Level Security: public.event_saves (one policy per role per action)
alter table public.event_saves enable row level security;

create policy "students read own event saves" on public.event_saves
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty read own event saves" on public.event_saves
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins read own event saves" on public.event_saves
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

create policy "students insert own event saves" on public.event_saves
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.events e where e.id = event_id
    )
  );

create policy "faculty insert own event saves" on public.event_saves
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.events e where e.id = event_id
    )
  );

create policy "admins insert own event saves" on public.event_saves
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.events e where e.id = event_id
    )
  );

create policy "students delete own event saves" on public.event_saves
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty delete own event saves" on public.event_saves
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins delete own event saves" on public.event_saves
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );
