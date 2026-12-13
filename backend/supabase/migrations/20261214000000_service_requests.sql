-- Slice 3: Service requests, trigger-driven status history, and immutable comments
-- Prerequisite migrations:
--   20261208000000_profiles_and_roles.sql
--   20261211000000_grant_profiles_to_authenticated.sql
--   20261212000000_announcements.sql

-- Sequence for database-generated reference numbers (SR-000001)
create sequence public.service_requests_ref_seq
  as bigint
  start with 1
  increment by 1
  minvalue 1
  no cycle;

revoke all on sequence public.service_requests_ref_seq from public, anon, authenticated;

-- Service requests table
create table public.service_requests (
  id uuid primary key default gen_random_uuid(),
  reference_number text not null unique,
  title text not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 150),
  description text not null check (char_length(btrim(description)) >= 1 and char_length(description) <= 5000),
  category text not null check (category in ('it', 'facilities', 'academic', 'hostel', 'other')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status text not null default 'submitted' check (status in ('submitted', 'in_review', 'in_progress', 'resolved')),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  requester_name text not null,
  assignee_id uuid references public.profiles (id) on delete set null,
  assignee_name text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index service_requests_requester_idx
  on public.service_requests (requester_id, created_at desc);
create index service_requests_assignee_idx
  on public.service_requests (assignee_id, created_at desc);
create index service_requests_status_idx
  on public.service_requests (status, created_at desc);
create index service_requests_created_idx
  on public.service_requests (created_at desc, id asc);

-- Comments table (immutable: no edits or deletes)
create table public.request_comments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.service_requests (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  author_name text not null,
  author_role public.user_role not null,
  body text not null check (char_length(btrim(body)) >= 1 and char_length(body) <= 2000),
  created_at timestamptz not null default now()
);

create index request_comments_request_created_idx
  on public.request_comments (request_id, created_at asc);

-- Append-only status history (written exclusively by security-definer triggers)
create table public.request_status_history (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.service_requests (id) on delete cascade,
  from_status text check (from_status is null or from_status in ('submitted', 'in_review', 'in_progress', 'resolved')),
  to_status text not null check (to_status in ('submitted', 'in_review', 'in_progress', 'resolved')),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_name text not null default 'System',
  created_at timestamptz not null default now()
);

create index request_status_history_request_created_idx
  on public.request_status_history (request_id, created_at asc);

-- Table grants (anon stays blocked)
grant usage on schema public to authenticated;

revoke all on public.service_requests from public, anon;
grant select, insert, update on public.service_requests to authenticated;

revoke all on public.request_comments from public, anon;
grant select, insert on public.request_comments to authenticated;

revoke all on public.request_status_history from public, anon, authenticated;
grant select on public.request_status_history to authenticated;

-- Before insert trigger: DB-generated reference, requester snapshot, forced submitted + null assignee
create or replace function public.service_requests_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_full_name text;
  v_email text;
  v_seq bigint;
begin
  v_actor_id := coalesce((select auth.uid()), new.requester_id);

  if v_actor_id is null then
    raise exception 'Requester is required';
  end if;

  select p.full_name, p.email
    into v_full_name, v_email
  from public.profiles p
  where p.id = v_actor_id;

  if not found then
    raise exception 'Requester profile not found';
  end if;

  v_seq := nextval('public.service_requests_ref_seq');

  new.reference_number := 'SR-' || lpad(v_seq::text, 6, '0');
  new.requester_id := v_actor_id;
  new.requester_name := coalesce(
    nullif(btrim(v_full_name), ''),
    split_part(v_email, '@', 1)
  );
  new.status := 'submitted';
  new.assignee_id := null;
  new.assignee_name := null;
  new.resolved_at := null;
  new.title := btrim(new.title);
  new.description := btrim(new.description);

  return new;
end;
$$;
revoke execute on function public.service_requests_before_insert() from public, anon, authenticated;

create trigger service_requests_before_insert_trigger
  before insert on public.service_requests
  for each row execute function public.service_requests_before_insert();

-- Before update trigger: admin-only triage, assignee validation, state transition checks
create or replace function public.service_requests_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_assignee_name text;
  v_assignee_email text;
  v_assignee_role public.user_role;
  v_assignee_status public.account_status;
begin
  v_actor_id := (select auth.uid());

  if v_actor_id is not null then
    if not public.is_active_user()
       or coalesce(public.current_user_role(), 'student') <> 'admin' then
      raise exception 'Only active administrators can update service requests'
        using errcode = '42501';
    end if;

    if new.id is distinct from old.id
       or new.reference_number is distinct from old.reference_number
       or new.requester_id is distinct from old.requester_id
       or new.requester_name is distinct from old.requester_name
       or new.title is distinct from old.title
       or new.description is distinct from old.description
       or new.category is distinct from old.category
       or new.created_at is distinct from old.created_at then
      raise exception 'Core service request details cannot be modified';
    end if;
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    if new.assignee_id is null then
      new.assignee_name := null;
    else
      select p.full_name, p.email, p.role, p.status
        into v_assignee_name, v_assignee_email, v_assignee_role, v_assignee_status
      from public.profiles p
      where p.id = new.assignee_id;

      if not found
         or v_assignee_status <> 'active'
         or v_assignee_role not in ('faculty', 'admin') then
        raise exception 'Assignee must be an active faculty or admin';
      end if;

      new.assignee_name := coalesce(
        nullif(btrim(v_assignee_name), ''),
        split_part(v_assignee_email, '@', 1)
      );
    end if;
  else
    new.assignee_name := old.assignee_name;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'submitted' and old.status <> 'submitted' then
      raise exception 'Triaged requests cannot move back to submitted';
    end if;

    if new.status = 'resolved' then
      new.resolved_at := now();
    else
      new.resolved_at := null;
    end if;
  else
    new.resolved_at := old.resolved_at;
  end if;

  return new;
end;
$$;
revoke execute on function public.service_requests_before_update() from public, anon, authenticated;

create trigger service_requests_before_update_trigger
  before update on public.service_requests
  for each row execute function public.service_requests_before_update();

create trigger service_requests_set_updated_at
  before update on public.service_requests
  for each row execute function public.set_updated_at();

-- After insert / status update trigger: append to request_status_history
create or replace function public.service_requests_record_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_actor_name text;
  v_full_name text;
  v_email text;
begin
  if TG_OP = 'INSERT' then
    insert into public.request_status_history (
      request_id,
      from_status,
      to_status,
      actor_id,
      actor_name
    ) values (
      new.id,
      null,
      new.status,
      new.requester_id,
      new.requester_name
    );
    return new;
  end if;

  if TG_OP = 'UPDATE' and new.status is distinct from old.status then
    v_actor_id := (select auth.uid());
    v_actor_name := 'System';

    if v_actor_id is not null then
      select p.full_name, p.email
        into v_full_name, v_email
      from public.profiles p
      where p.id = v_actor_id;

      if found then
        v_actor_name := coalesce(
          nullif(btrim(v_full_name), ''),
          split_part(v_email, '@', 1)
        );
      end if;
    end if;

    insert into public.request_status_history (
      request_id,
      from_status,
      to_status,
      actor_id,
      actor_name
    ) values (
      new.id,
      old.status,
      new.status,
      v_actor_id,
      v_actor_name
    );
  end if;

  return new;
end;
$$;
revoke execute on function public.service_requests_record_history() from public, anon, authenticated;

create trigger service_requests_after_insert_history
  after insert on public.service_requests
  for each row execute function public.service_requests_record_history();

create trigger service_requests_after_update_history
  after update on public.service_requests
  for each row execute function public.service_requests_record_history();

-- Comments triggers: fill author on insert, block updates/deletes
create or replace function public.request_comments_fill_author()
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
    raise exception 'Comment author is required';
  end if;

  select p.full_name, p.email, p.role
    into v_full_name, v_email, v_role
  from public.profiles p
  where p.id = v_actor_id;

  if not found then
    raise exception 'Comment author profile not found';
  end if;

  new.author_id := v_actor_id;
  new.author_name := coalesce(
    nullif(btrim(v_full_name), ''),
    split_part(v_email, '@', 1)
  );
  new.author_role := v_role;
  new.body := btrim(new.body);

  return new;
end;
$$;
revoke execute on function public.request_comments_fill_author() from public, anon, authenticated;

create trigger request_comments_before_insert_trigger
  before insert on public.request_comments
  for each row execute function public.request_comments_fill_author();

-- Shared append-only trigger for comments and status history
create or replace function public.prevent_append_only_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% records are immutable and cannot be modified or deleted', TG_TABLE_NAME
    using errcode = '42501';
end;
$$;
revoke execute on function public.prevent_append_only_mutation() from public, anon, authenticated;

create trigger request_comments_immutable_trigger
  before update or delete on public.request_comments
  for each row execute function public.prevent_append_only_mutation();

create trigger request_status_history_immutable_trigger
  before update or delete on public.request_status_history
  for each row execute function public.prevent_append_only_mutation();

-- Row Level Security: public.service_requests (one policy per role per action)
alter table public.service_requests enable row level security;

create policy "students read own service requests" on public.service_requests
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and requester_id = (select auth.uid())
  );

create policy "faculty read own or assigned service requests" on public.service_requests
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and (
      requester_id = (select auth.uid())
      or assignee_id = (select auth.uid())
    )
  );

create policy "admins read all service requests" on public.service_requests
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "students insert service requests" on public.service_requests
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
  );

create policy "faculty insert service requests" on public.service_requests
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
  );

create policy "admins insert service requests" on public.service_requests
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins update service requests" on public.service_requests
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

-- Row Level Security: public.request_comments (one policy per role per action)
alter table public.request_comments enable row level security;

create policy "students read own request comments" on public.request_comments
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.service_requests r
      where r.id = request_id
        and r.requester_id = (select auth.uid())
    )
  );

create policy "faculty read own or assigned request comments" on public.request_comments
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.service_requests r
      where r.id = request_id
        and (
          r.requester_id = (select auth.uid())
          or r.assignee_id = (select auth.uid())
        )
    )
  );

create policy "admins read all request comments" on public.request_comments
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and exists (
      select 1
      from public.service_requests r
      where r.id = request_id
    )
  );

create policy "students comment on own requests" on public.request_comments
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.service_requests r
      where r.id = request_id
        and r.requester_id = (select auth.uid())
    )
  );

create policy "faculty comment on own or assigned requests" on public.request_comments
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.service_requests r
      where r.id = request_id
        and (
          r.requester_id = (select auth.uid())
          or r.assignee_id = (select auth.uid())
        )
    )
  );

create policy "admins comment on any request" on public.request_comments
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and exists (
      select 1
      from public.service_requests r
      where r.id = request_id
    )
  );

-- Row Level Security: public.request_status_history (SELECT only, one policy per role)
alter table public.request_status_history enable row level security;

create policy "students read own request history" on public.request_status_history
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.service_requests r
      where r.id = request_id
        and r.requester_id = (select auth.uid())
    )
  );

create policy "faculty read own or assigned request history" on public.request_status_history
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.service_requests r
      where r.id = request_id
        and (
          r.requester_id = (select auth.uid())
          or r.assignee_id = (select auth.uid())
        )
    )
  );

create policy "admins read all request history" on public.request_status_history
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and exists (
      select 1
      from public.service_requests r
      where r.id = request_id
    )
  );
