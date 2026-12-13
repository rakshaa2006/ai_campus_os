-- Module 4 Slice 4.4 Security & Hardening Migration
-- 1. Atomic daily AI quota RPCs (fixes concurrent rate-limit race and transient upstream refund)
-- 2. Stale processing recovery column & safe lock reclaim after 10 minutes
-- 3. Immediate reset of app.version_transition GUC in status-transition RPCs + .pdf path enforcement
-- 4. Unfiltered documents(created_at desc, id asc) index + match_chunks threshold validation

-- 1. Processing timestamp for stale lock detection
alter table public.document_versions
  add column if not exists processing_started_at timestamptz;

-- 2. Index for unfiltered /documents listing ordered by (created_at desc, id asc)
create index if not exists documents_created_idx
  on public.documents (created_at desc, id asc);

-- 3. Harden document_versions triggers (.pdf extension check + processing_started_at protection)
create or replace function public.document_versions_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
begin
  v_actor_id := coalesce((select auth.uid()), new.uploaded_by);

  if v_actor_id is null then
    raise exception 'Uploader is required';
  end if;

  if (select auth.uid()) is not null then
    if not public.is_active_user()
       or coalesce(public.current_user_role(), 'student') <> 'admin' then
      raise exception 'Only active administrators can upload document versions'
        using errcode = '42501';
    end if;

    if new.status is distinct from 'draft' then
      raise exception 'New document versions must start in draft status'
        using errcode = '42501';
    end if;
  end if;

  if not exists (select 1 from public.profiles p where p.id = v_actor_id) then
    raise exception 'Uploader profile not found';
  end if;

  new.version_label := btrim(new.version_label);
  new.file_path := btrim(new.file_path);

  if lower(new.file_path) not like '%.pdf' then
    raise exception 'Document file_path must end in .pdf';
  end if;

  new.uploaded_by := v_actor_id;
  new.status := coalesce(new.status, 'draft');
  new.approved_by := null;
  new.approved_at := null;
  new.page_count := 0;
  new.error_message := null;
  new.processing_started_at := null;
  return new;
end;
$$;
revoke execute on function public.document_versions_before_insert() from public, anon, authenticated;

create or replace function public.document_versions_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if not public.is_active_user()
       or coalesce(public.current_user_role(), 'student') <> 'admin' then
      raise exception 'Only active administrators can update document versions'
        using errcode = '42501';
    end if;

    if new.id is distinct from old.id
       or new.document_id is distinct from old.document_id
       or new.uploaded_by is distinct from old.uploaded_by
       or new.created_at is distinct from old.created_at then
      raise exception 'Version ownership and identity fields cannot be modified';
    end if;

    if coalesce(current_setting('app.version_transition', true), '') <> 'on' then
      if new.status is distinct from old.status
         or new.approved_by is distinct from old.approved_by
         or new.approved_at is distinct from old.approved_at
         or new.page_count is distinct from old.page_count
         or new.error_message is distinct from old.error_message
         or new.processing_started_at is distinct from old.processing_started_at then
        raise exception 'Status changes must use approve_document_version, reject_document_version, or archive_document_version'
          using errcode = '42501';
      end if;

      if old.status not in ('draft', 'rejected')
         and (new.file_path is distinct from old.file_path or new.size_bytes is distinct from old.size_bytes) then
        raise exception 'File metadata cannot be changed after processing';
      end if;
    end if;
  end if;

  new.version_label := btrim(new.version_label);
  new.file_path := btrim(new.file_path);

  if lower(new.file_path) not like '%.pdf' then
    raise exception 'Document file_path must end in .pdf';
  end if;

  return new;
end;
$$;
revoke execute on function public.document_versions_before_update() from public, anon, authenticated;

-- 4. Harden workflow RPCs: reset app.version_transition GUC and allow stale (>10m) processing recovery
create or replace function public.approve_document_version(p_version_id uuid)
returns public.document_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_full_name text;
  v_email text;
  v_actor_name text;
  v_doc_id uuid;
  v_doc_title text;
  v_ver public.document_versions%rowtype;
  v_updated public.document_versions%rowtype;
  v_archived_count integer := 0;
begin
  v_actor_id := (select auth.uid());

  if v_actor_id is null
     or not public.is_active_user()
     or coalesce(public.current_user_role(), 'student') <> 'admin' then
    raise exception 'Only active administrators can approve document versions'
      using errcode = '42501';
  end if;

  select dv.document_id
    into v_doc_id
  from public.document_versions dv
  where dv.id = p_version_id;

  if not found then
    raise exception 'Document version not found';
  end if;

  select d.title
    into v_doc_title
  from public.documents d
  where d.id = v_doc_id
  for update;

  select *
    into v_ver
  from public.document_versions dv
  where dv.id = p_version_id
  for update;

  if v_ver.status not in ('pending_approval', 'archived') then
    raise exception 'Only pending_approval or archived versions can be approved';
  end if;

  if v_ver.page_count <= 0 or v_ver.page_count > 150 then
    raise exception 'Document version must have valid processed pages (1-150) before approval';
  end if;

  if not exists (
    select 1
    from public.document_chunks dc
    where dc.version_id = p_version_id
  ) then
    raise exception 'Document version must have indexed chunks before approval';
  end if;

  select p.full_name, p.email
    into v_full_name, v_email
  from public.profiles p
  where p.id = v_actor_id;

  v_actor_name := coalesce(
    nullif(btrim(v_full_name), ''),
    nullif(split_part(coalesce(v_email, ''), '@', 1), ''),
    'Admin'
  );

  begin
    perform set_config('app.version_transition', 'on', true);

    update public.document_versions
       set status = 'archived'
     where document_id = v_doc_id
       and status = 'approved'
       and id <> p_version_id;
    get diagnostics v_archived_count = row_count;

    update public.document_versions
       set status = 'approved',
           approved_by = v_actor_id,
           approved_at = now(),
           processing_started_at = null,
           error_message = null
     where id = p_version_id
    returning * into v_updated;

    perform set_config('app.version_transition', 'off', true);
  exception when others then
    perform set_config('app.version_transition', 'off', true);
    raise;
  end;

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
    'document_version_approved',
    'document_version',
    v_updated.id,
    jsonb_build_object(
      'document_id', v_doc_id,
      'document_title', v_doc_title,
      'version_label', v_updated.version_label,
      'from_status', v_ver.status,
      'to_status', 'approved',
      'archived_previous_count', v_archived_count
    )
  );

  return v_updated;
end;
$$;
revoke execute on function public.approve_document_version(uuid) from public, anon;
grant execute on function public.approve_document_version(uuid) to authenticated;

create or replace function public.reject_document_version(
  p_version_id uuid,
  p_reason text default null
)
returns public.document_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_full_name text;
  v_email text;
  v_actor_name text;
  v_doc_title text;
  v_ver public.document_versions%rowtype;
  v_updated public.document_versions%rowtype;
  v_clean_reason text;
begin
  v_actor_id := (select auth.uid());

  if v_actor_id is null
     or not public.is_active_user()
     or coalesce(public.current_user_role(), 'student') <> 'admin' then
    raise exception 'Only active administrators can reject document versions'
      using errcode = '42501';
  end if;

  select *
    into v_ver
  from public.document_versions dv
  where dv.id = p_version_id
  for update;

  if not found then
    raise exception 'Document version not found';
  end if;

  if v_ver.status = 'processing' then
    if coalesce(v_ver.processing_started_at, v_ver.created_at) >= now() - interval '10 minutes' then
      raise exception 'Cannot reject a document version while processing is in progress';
    end if;
  elsif v_ver.status not in ('pending_approval', 'approved', 'draft') then
    raise exception 'Only draft, pending_approval, or approved versions can be rejected';
  end if;

  select d.title
    into v_doc_title
  from public.documents d
  where d.id = v_ver.document_id;

  select p.full_name, p.email
    into v_full_name, v_email
  from public.profiles p
  where p.id = v_actor_id;

  v_actor_name := coalesce(
    nullif(btrim(v_full_name), ''),
    nullif(split_part(coalesce(v_email, ''), '@', 1), ''),
    'Admin'
  );
  v_clean_reason := left(nullif(btrim(coalesce(p_reason, '')), ''), 500);

  begin
    perform set_config('app.version_transition', 'on', true);

    update public.document_versions
       set status = 'rejected',
           approved_by = null,
           approved_at = null,
           processing_started_at = null,
           error_message = v_clean_reason
     where id = p_version_id
    returning * into v_updated;

    perform set_config('app.version_transition', 'off', true);
  exception when others then
    perform set_config('app.version_transition', 'off', true);
    raise;
  end;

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
    'document_version_rejected',
    'document_version',
    v_updated.id,
    jsonb_build_object(
      'document_id', v_ver.document_id,
      'document_title', v_doc_title,
      'version_label', v_updated.version_label,
      'from_status', v_ver.status,
      'to_status', 'rejected',
      'reason', v_clean_reason
    )
  );

  return v_updated;
end;
$$;
revoke execute on function public.reject_document_version(uuid, text) from public, anon;
grant execute on function public.reject_document_version(uuid, text) to authenticated;

create or replace function public.archive_document_version(p_version_id uuid)
returns public.document_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_full_name text;
  v_email text;
  v_actor_name text;
  v_doc_title text;
  v_ver public.document_versions%rowtype;
  v_updated public.document_versions%rowtype;
begin
  v_actor_id := (select auth.uid());

  if v_actor_id is null
     or not public.is_active_user()
     or coalesce(public.current_user_role(), 'student') <> 'admin' then
    raise exception 'Only active administrators can archive document versions'
      using errcode = '42501';
  end if;

  select *
    into v_ver
  from public.document_versions dv
  where dv.id = p_version_id
  for update;

  if not found then
    raise exception 'Document version not found';
  end if;

  if v_ver.status = 'processing'
     and coalesce(v_ver.processing_started_at, v_ver.created_at) >= now() - interval '10 minutes' then
    raise exception 'Cannot archive a document version while processing is in progress';
  end if;

  select d.title
    into v_doc_title
  from public.documents d
  where d.id = v_ver.document_id;

  select p.full_name, p.email
    into v_full_name, v_email
  from public.profiles p
  where p.id = v_actor_id;

  v_actor_name := coalesce(
    nullif(btrim(v_full_name), ''),
    nullif(split_part(coalesce(v_email, ''), '@', 1), ''),
    'Admin'
  );

  begin
    perform set_config('app.version_transition', 'on', true);

    update public.document_versions
       set status = 'archived',
           processing_started_at = null
     where id = p_version_id
    returning * into v_updated;

    perform set_config('app.version_transition', 'off', true);
  exception when others then
    perform set_config('app.version_transition', 'off', true);
    raise;
  end;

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
    'document_version_archived',
    'document_version',
    v_updated.id,
    jsonb_build_object(
      'document_id', v_ver.document_id,
      'document_title', v_doc_title,
      'version_label', v_updated.version_label,
      'from_status', v_ver.status,
      'to_status', 'archived'
    )
  );

  return v_updated;
end;
$$;
revoke execute on function public.archive_document_version(uuid) from public, anon;
grant execute on function public.archive_document_version(uuid) to authenticated;

-- 5. Guard match_chunks against NaN or invalid similarity thresholds
create or replace function public.match_chunks(
  query_embedding extensions.vector(1536),
  k integer default 5,
  threshold double precision default 0.45
)
returns table (
  chunk_id uuid,
  version_id uuid,
  document_id uuid,
  document_title text,
  version_label text,
  page_number integer,
  heading text,
  content text,
  similarity double precision
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limit integer;
  v_threshold double precision;
begin
  if not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;

  v_limit := least(greatest(coalesce(k, 5), 1), 20);
  v_threshold := coalesce(threshold, 0.45);

  if v_threshold = 'NaN'::double precision or v_threshold < -1 or v_threshold > 1 then
    raise exception 'Invalid similarity threshold';
  end if;

  return query
  select
    dc.id as chunk_id,
    dv.id as version_id,
    d.id as document_id,
    d.title as document_title,
    dv.version_label,
    dc.page_number,
    dc.heading,
    dc.content,
    (1 - (dc.embedding operator(extensions.<=>) query_embedding))::double precision as similarity
  from public.document_chunks dc
  join public.document_versions dv on dv.id = dc.version_id
  join public.documents d on d.id = dv.document_id
  where dv.status = 'approved'
    and (1 - (dc.embedding operator(extensions.<=>) query_embedding)) >= v_threshold
  order by dc.embedding operator(extensions.<=>) query_embedding asc
  limit v_limit;
end;
$$;
revoke execute on function public.match_chunks(extensions.vector(1536), integer, double precision) from public, anon;
grant execute on function public.match_chunks(extensions.vector(1536), integer, double precision) to authenticated;

-- 6. Atomic AI quota consume & transient-error refund RPCs (service_role only)
create or replace function public.consume_ai_quota(
  p_user_id uuid,
  p_day date,
  p_limit integer default 30
)
returns table (
  allowed boolean,
  question_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(coalesce(p_limit, 30), 1);
  v_new_count integer;
  v_existing integer;
begin
  insert into public.ai_usage as u (user_id, day, question_count, updated_at)
  values (p_user_id, p_day, 1, now())
  on conflict (user_id, day) do update
    set question_count = u.question_count + 1,
        updated_at = now()
    where u.question_count < v_limit
  returning u.question_count into v_new_count;

  if found then
    return query select true, v_new_count;
    return;
  end if;

  select u.question_count
    into v_existing
  from public.ai_usage u
  where u.user_id = p_user_id
    and u.day = p_day;

  return query select false, coalesce(v_existing, v_limit);
end;
$$;
revoke all on function public.consume_ai_quota(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid, date, integer) to service_role;

create or replace function public.refund_ai_quota(
  p_user_id uuid,
  p_day date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ai_usage
     set question_count = greatest(question_count - 1, 0),
         updated_at = now()
   where user_id = p_user_id
     and day = p_day
     and question_count > 0;
end;
$$;
revoke all on function public.refund_ai_quota(uuid, date) from public, anon, authenticated;
grant execute on function public.refund_ai_quota(uuid, date) to service_role;
