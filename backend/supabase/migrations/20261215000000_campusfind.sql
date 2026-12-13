-- Slice 4: CampusFind (lost & found items, private claims, private photo bucket)
-- Prerequisite migrations:
--   20261208000000_profiles_and_roles.sql
--   20261211000000_grant_profiles_to_authenticated.sql
--   20261212000000_announcements.sql

-- Lost & found items table (items are marked returned/removed, never deleted)
create table public.lost_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('lost', 'found')),
  title text not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 150),
  category text not null check (category in ('electronics', 'id_cards', 'books', 'clothing', 'keys', 'other')),
  description text not null check (char_length(btrim(description)) >= 1 and char_length(description) <= 2000),
  location_text text not null check (char_length(btrim(location_text)) >= 1 and char_length(location_text) <= 150),
  occurred_on date not null check (occurred_on <= current_date),
  status text not null default 'open' check (status in ('open', 'claim_pending', 'returned', 'removed')),
  photo_path text check (
    photo_path is null
    or (
      char_length(btrim(photo_path)) > 0
      and char_length(photo_path) <= 500
      and photo_path not like '%..%'
      and photo_path !~ '^/'
    )
  ),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reporter_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index lost_items_status_created_idx
  on public.lost_items (status, created_at desc, id asc);
create index lost_items_kind_status_idx
  on public.lost_items (kind, status, created_at desc);
create index lost_items_category_idx
  on public.lost_items (category);
create index lost_items_reporter_idx
  on public.lost_items (reporter_id, created_at desc);

-- Item claims table (one pending/approved claim flow per submission)
create table public.item_claims (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.lost_items (id) on delete cascade,
  claimant_id uuid not null references public.profiles (id) on delete cascade,
  claimant_name text not null,
  message text not null check (char_length(btrim(message)) >= 1 and char_length(message) <= 1000),
  contact_note text not null default '' check (char_length(contact_note) <= 200),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index item_claims_item_created_idx
  on public.item_claims (item_id, created_at desc);
create index item_claims_claimant_idx
  on public.item_claims (claimant_id, created_at desc);

-- Table grants (no DELETE grant on lost_items or item_claims; anon stays blocked)
grant usage on schema public to authenticated;

revoke all on public.lost_items from public, anon;
grant select, insert, update on public.lost_items to authenticated;

revoke all on public.item_claims from public, anon;
grant select, insert, update on public.item_claims to authenticated;

-- Before insert on lost_items: fill reporter, force 'open' status, validate own photo path
create or replace function public.lost_items_before_insert()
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
  v_actor_id := coalesce((select auth.uid()), new.reporter_id);

  if v_actor_id is null then
    raise exception 'Reporter is required';
  end if;

  select p.full_name, p.email
    into v_full_name, v_email
  from public.profiles p
  where p.id = v_actor_id;

  if not found then
    raise exception 'Reporter profile not found';
  end if;

  new.reporter_id := v_actor_id;
  new.reporter_name := coalesce(
    nullif(btrim(v_full_name), ''),
    split_part(v_email, '@', 1)
  );
  new.status := 'open';
  new.title := btrim(new.title);
  new.description := btrim(new.description);
  new.location_text := btrim(new.location_text);

  if new.photo_path is not null then
    new.photo_path := btrim(new.photo_path);
    if new.photo_path = '' then
      new.photo_path := null;
    elsif (select auth.uid()) is not null
          and new.photo_path not like (v_actor_id::text || '/%') then
      raise exception 'Photo path must be inside your own user folder'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;
revoke execute on function public.lost_items_before_insert() from public, anon, authenticated;

create trigger lost_items_before_insert_trigger
  before insert on public.lost_items
  for each row execute function public.lost_items_before_insert();

-- Before update on lost_items: guard ownership, text-edit lock after open, and transitions
create or replace function public.lost_items_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_role public.user_role;
  v_is_internal_trigger boolean;
  v_text_changed boolean;
begin
  v_is_internal_trigger := pg_trigger_depth() > 1;
  v_actor_id := (select auth.uid());

  if v_actor_id is not null and not v_is_internal_trigger then
    if not public.is_active_user() then
      raise exception 'Active account required' using errcode = '42501';
    end if;

    v_role := coalesce(public.current_user_role(), 'student');

    if new.id is distinct from old.id
       or new.reporter_id is distinct from old.reporter_id
       or new.reporter_name is distinct from old.reporter_name
       or new.created_at is distinct from old.created_at then
      raise exception 'Reporter and audit fields cannot be modified';
    end if;

    v_text_changed :=
      new.kind is distinct from old.kind
      or new.title is distinct from old.title
      or new.category is distinct from old.category
      or new.description is distinct from old.description
      or new.location_text is distinct from old.location_text
      or new.occurred_on is distinct from old.occurred_on
      or new.photo_path is distinct from old.photo_path;

    if v_role <> 'admin' then
      if old.reporter_id is distinct from v_actor_id then
        raise exception 'You can only edit your own reports' using errcode = '42501';
      end if;

      if old.status = 'removed' then
        raise exception 'Removed reports cannot be edited' using errcode = '42501';
      end if;

      if v_text_changed and old.status <> 'open' then
        raise exception 'Item details can only be edited while status is open';
      end if;

      if new.status is distinct from old.status then
        if new.status = 'removed' then
          raise exception 'Only administrators can remove items' using errcode = '42501';
        elsif new.status = 'claim_pending' then
          raise exception 'Items move to claim_pending only when a claim is submitted';
        elsif new.status = 'returned' and old.status in ('open', 'claim_pending') then
          null;
        else
          raise exception 'Invalid status transition';
        end if;
      end if;

      if new.photo_path is distinct from old.photo_path and new.photo_path is not null then
        new.photo_path := btrim(new.photo_path);
        if new.photo_path = '' then
          new.photo_path := null;
        elsif new.photo_path not like (old.reporter_id::text || '/%') then
          raise exception 'Photo path must be inside your own user folder'
            using errcode = '42501';
        end if;
      end if;
    end if;
  end if;

  new.title := btrim(new.title);
  new.description := btrim(new.description);
  new.location_text := btrim(new.location_text);

  return new;
end;
$$;
revoke execute on function public.lost_items_before_update() from public, anon, authenticated;

create trigger lost_items_before_update_trigger
  before update on public.lost_items
  for each row execute function public.lost_items_before_update();

create trigger lost_items_set_updated_at
  before update on public.lost_items
  for each row execute function public.set_updated_at();

-- Claims triggers: lock item, forbid self-claims, sync lost_items status
create or replace function public.item_claims_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_full_name text;
  v_email text;
  v_item_status text;
  v_item_reporter uuid;
begin
  v_actor_id := coalesce((select auth.uid()), new.claimant_id);

  if v_actor_id is null then
    raise exception 'Claimant is required';
  end if;

  if (select auth.uid()) is not null and not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;

  select p.full_name, p.email
    into v_full_name, v_email
  from public.profiles p
  where p.id = v_actor_id;

  if not found then
    raise exception 'Claimant profile not found';
  end if;

  -- Lock parent item row to prevent two concurrent claims on one open item
  select li.status, li.reporter_id
    into v_item_status, v_item_reporter
  from public.lost_items li
  where li.id = new.item_id
  for update;

  if not found then
    raise exception 'Item not found';
  end if;

  if v_item_reporter = v_actor_id then
    raise exception 'You cannot claim your own reported item';
  end if;

  if v_item_status <> 'open' then
    raise exception 'Only open items can receive a claim';
  end if;

  new.claimant_id := v_actor_id;
  new.claimant_name := coalesce(
    nullif(btrim(v_full_name), ''),
    split_part(v_email, '@', 1)
  );
  new.message := btrim(new.message);
  new.contact_note := btrim(coalesce(new.contact_note, ''));
  new.status := 'pending';
  new.reviewed_by := null;
  new.reviewed_at := null;

  return new;
end;
$$;
revoke execute on function public.item_claims_before_insert() from public, anon, authenticated;

create trigger item_claims_before_insert_trigger
  before insert on public.item_claims
  for each row execute function public.item_claims_before_insert();

create or replace function public.item_claims_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.lost_items
     set status = 'claim_pending'
   where id = new.item_id
     and status = 'open';

  return new;
end;
$$;
revoke execute on function public.item_claims_after_insert() from public, anon, authenticated;

create trigger item_claims_after_insert_trigger
  after insert on public.item_claims
  for each row execute function public.item_claims_after_insert();

create or replace function public.item_claims_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_role public.user_role;
  v_item_reporter uuid;
begin
  v_actor_id := (select auth.uid());

  if v_actor_id is not null then
    if not public.is_active_user() then
      raise exception 'Active account required' using errcode = '42501';
    end if;

    v_role := coalesce(public.current_user_role(), 'student');

    select li.reporter_id
      into v_item_reporter
    from public.lost_items li
    where li.id = old.item_id;

    if v_role <> 'admin' and v_item_reporter is distinct from v_actor_id then
      raise exception 'Only the reporter or an administrator can decide a claim'
        using errcode = '42501';
    end if;
  end if;

  if new.id is distinct from old.id
     or new.item_id is distinct from old.item_id
     or new.claimant_id is distinct from old.claimant_id
     or new.claimant_name is distinct from old.claimant_name
     or new.message is distinct from old.message
     or new.contact_note is distinct from old.contact_note
     or new.created_at is distinct from old.created_at then
    raise exception 'Claim details cannot be modified';
  end if;

  if old.status <> 'pending' or new.status not in ('approved', 'rejected') then
    raise exception 'Only pending claims can be approved or rejected';
  end if;

  new.reviewed_by := v_actor_id;
  new.reviewed_at := now();

  return new;
end;
$$;
revoke execute on function public.item_claims_before_update() from public, anon, authenticated;

create trigger item_claims_before_update_trigger
  before update on public.item_claims
  for each row execute function public.item_claims_before_update();

create or replace function public.item_claims_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved' then
    update public.lost_items
       set status = 'returned'
     where id = new.item_id
       and status in ('open', 'claim_pending');
  elsif new.status = 'rejected' then
    update public.lost_items
       set status = 'open'
     where id = new.item_id
       and status = 'claim_pending';
  end if;

  return new;
end;
$$;
revoke execute on function public.item_claims_after_update() from public, anon, authenticated;

create trigger item_claims_after_update_trigger
  after update on public.item_claims
  for each row execute function public.item_claims_after_update();

create trigger item_claims_set_updated_at
  before update on public.item_claims
  for each row execute function public.set_updated_at();

-- Row Level Security: public.lost_items (one policy per role per action)
alter table public.lost_items enable row level security;

create policy "students read non-removed lost items" on public.lost_items
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and status <> 'removed'
  );

create policy "faculty read non-removed lost items" on public.lost_items
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and status <> 'removed'
  );

create policy "admins read all lost items" on public.lost_items
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "students insert lost items" on public.lost_items
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
  );

create policy "faculty insert lost items" on public.lost_items
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
  );

create policy "admins insert lost items" on public.lost_items
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "students update own lost items" on public.lost_items
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and reporter_id = (select auth.uid())
    and status <> 'removed'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and reporter_id = (select auth.uid())
    and status in ('open', 'returned')
  );

create policy "faculty update own lost items" on public.lost_items
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and reporter_id = (select auth.uid())
    and status <> 'removed'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and reporter_id = (select auth.uid())
    and status in ('open', 'returned')
  );

create policy "admins update any lost item" on public.lost_items
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

-- Row Level Security: public.item_claims (one policy per role per action)
alter table public.item_claims enable row level security;

create policy "students read own or reported item claims" on public.item_claims
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and (
      claimant_id = (select auth.uid())
      or exists (
        select 1
        from public.lost_items li
        where li.id = item_id
          and li.reporter_id = (select auth.uid())
      )
    )
  );

create policy "faculty read own or reported item claims" on public.item_claims
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and (
      claimant_id = (select auth.uid())
      or exists (
        select 1
        from public.lost_items li
        where li.id = item_id
          and li.reporter_id = (select auth.uid())
      )
    )
  );

create policy "admins read all item claims" on public.item_claims
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "students insert claims on others open items" on public.item_claims
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.lost_items li
      where li.id = item_id
        and li.status = 'open'
        and li.reporter_id <> (select auth.uid())
    )
  );

create policy "faculty insert claims on others open items" on public.item_claims
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.lost_items li
      where li.id = item_id
        and li.status = 'open'
        and li.reporter_id <> (select auth.uid())
    )
  );

create policy "admins insert claims on others open items" on public.item_claims
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and exists (
      select 1
      from public.lost_items li
      where li.id = item_id
        and li.status = 'open'
        and li.reporter_id <> (select auth.uid())
    )
  );

create policy "students decide claims on own items" on public.item_claims
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.lost_items li
      where li.id = item_id
        and li.reporter_id = (select auth.uid())
    )
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and status in ('approved', 'rejected')
    and exists (
      select 1
      from public.lost_items li
      where li.id = item_id
        and li.reporter_id = (select auth.uid())
    )
  );

create policy "faculty decide claims on own items" on public.item_claims
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.lost_items li
      where li.id = item_id
        and li.reporter_id = (select auth.uid())
    )
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and status in ('approved', 'rejected')
    and exists (
      select 1
      from public.lost_items li
      where li.id = item_id
        and li.reporter_id = (select auth.uid())
    )
  );

create policy "admins decide any item claim" on public.item_claims
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and status in ('approved', 'rejected')
  );

-- Private storage bucket: campusfind-photos (5 MB max, JPEG / PNG / WebP)
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'campusfind-photos',
  'campusfind-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Storage RLS policies for campusfind-photos (one policy per role per action)
create policy "campusfind students read photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
  );

create policy "campusfind faculty read photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
  );

create policy "campusfind admins read photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "campusfind students upload own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "campusfind faculty upload own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "campusfind admins upload own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "campusfind students replace own folder" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "campusfind faculty replace own folder" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "campusfind admins replace own folder" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "campusfind students delete own folder" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "campusfind faculty delete own folder" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "campusfind admins delete any photo" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'campusfind-photos'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );
