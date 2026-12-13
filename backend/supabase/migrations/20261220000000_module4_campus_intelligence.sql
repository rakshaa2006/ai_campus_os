-- Module 4 (Slice 4.1): Campus Intelligence schema, RLS, status RPCs, match_chunks, and private storage
-- Prerequisite applied migrations:
--   20261208000000_profiles_and_roles.sql (profiles, user_role, account_status, current_user_role, set_updated_at)
--   20261211000000_grant_profiles_to_authenticated.sql
--   20261212000000_announcements.sql (is_active_user)
--   20261218000000_moderation.sql (audit_log)
-- Supersedes: 20261219000000_campus_intelligence.sql (replaces earlier draft schema with MODULE4_SPEC schema)

-- 0. Supersede earlier Module 4 objects from 20261219000000_campus_intelligence.sql
drop policy if exists "campus_documents students read approved" on storage.objects;
drop policy if exists "campus_documents faculty read approved" on storage.objects;
drop policy if exists "campus_documents admins read all" on storage.objects;
drop policy if exists "campus_documents admins upload" on storage.objects;
drop policy if exists "campus_documents admins update" on storage.objects;
drop policy if exists "campus_documents admins delete" on storage.objects;

drop function if exists public.match_document_chunks(extensions.vector(1536), integer, double precision);
drop function if exists public.transition_document_status(uuid, text, text);

drop table if exists public.assistant_messages cascade;
drop table if exists public.assistant_conversations cascade;
drop table if exists public.document_chunks cascade;
drop table if exists public.document_events cascade;
drop table if exists public.documents cascade;

drop function if exists public.documents_before_insert();
drop function if exists public.documents_after_insert();
drop function if exists public.documents_before_update();
drop function if exists public.assistant_conversations_before_insert();
drop function if exists public.assistant_conversations_before_update();
drop function if exists public.assistant_messages_before_insert();
drop function if exists public.assistant_messages_after_insert();
drop function if exists public.assistant_messages_before_update();

-- 1. Ensure pgvector is enabled inside extensions schema
create extension if not exists vector with schema extensions;

-- 2. Expand audit_log target_type check for document lifecycle events
alter table public.audit_log
  drop constraint if exists audit_log_target_type_check;

alter table public.audit_log
  add constraint audit_log_target_type_check
  check (target_type in ('announcement', 'campusfind', 'report', 'document', 'document_version'));

-- 3. Documents metadata table
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 150),
  category text not null check (category in ('regulations', 'circulars', 'syllabus', 'policies')),
  description text not null default '' check (char_length(description) <= 500),
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index documents_category_created_idx
  on public.documents (category, created_at desc, id asc);
create index documents_created_by_idx
  on public.documents (created_by);

-- 4. Document versions table (one approved version per document)
create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  version_label text not null check (char_length(btrim(version_label)) >= 1 and char_length(version_label) <= 40),
  status text not null default 'draft' check (
    status in ('draft', 'processing', 'pending_approval', 'approved', 'rejected', 'archived')
  ),
  file_path text not null check (
    char_length(btrim(file_path)) >= 3
    and char_length(file_path) <= 300
    and position('..' in file_path) = 0
    and left(file_path, 1) <> '/'
  ),
  page_count integer not null default 0 check (page_count >= 0 and page_count <= 150),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  error_message text check (error_message is null or char_length(error_message) <= 500),
  created_at timestamptz not null default now(),
  constraint document_versions_doc_label_unique unique (document_id, version_label)
);

create unique index document_versions_one_approved_uidx
  on public.document_versions (document_id)
  where status = 'approved';
create unique index document_versions_file_path_uidx
  on public.document_versions (file_path);
create index document_versions_doc_created_idx
  on public.document_versions (document_id, created_at desc, id asc);
create index document_versions_status_created_idx
  on public.document_versions (status, created_at desc);
create index document_versions_uploaded_by_idx
  on public.document_versions (uploaded_by);
create index document_versions_approved_by_idx
  on public.document_versions (approved_by);

-- 5. Embedded document chunks (vector dimension N=1536 from trial config)
create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.document_versions (id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  page_number integer not null check (page_number >= 1 and page_number <= 150),
  heading text not null default '' check (char_length(heading) <= 300),
  content text not null check (char_length(btrim(content)) >= 1),
  embedding extensions.vector(1536) not null,
  created_at timestamptz not null default now(),
  constraint document_chunks_version_index_unique unique (version_id, chunk_index)
);

create index document_chunks_version_page_idx
  on public.document_chunks (version_id, page_number);
create index document_chunks_embedding_hnsw_idx
  on public.document_chunks using hnsw (embedding extensions.vector_cosine_ops);

-- 6. Chat sessions, messages, sources, feedback, and daily AI usage
create table public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) >= 1 and char_length(title) <= 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index chat_sessions_user_updated_idx
  on public.chat_sessions (user_id, updated_at desc, id asc);

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(btrim(content)) >= 1 and char_length(content) <= 20000),
  answer_status text,
  created_at timestamptz not null default now(),
  constraint chat_messages_role_status_check check (
    (role = 'user' and answer_status is null)
    or (
      role = 'assistant'
      and answer_status in ('answered', 'not_found', 'error', 'rate_limited')
    )
  )
);

create index chat_messages_session_created_idx
  on public.chat_messages (session_id, created_at asc, id asc);
create index chat_messages_user_idx
  on public.chat_messages (user_id);

create table public.message_sources (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  chunk_id uuid not null references public.document_chunks (id) on delete cascade,
  version_id uuid not null references public.document_versions (id) on delete cascade,
  rank integer not null check (rank >= 1 and rank <= 20),
  similarity double precision not null check (similarity >= -1 and similarity <= 1),
  constraint message_sources_message_rank_unique unique (message_id, rank)
);

create index message_sources_message_rank_idx
  on public.message_sources (message_id, rank asc);
create index message_sources_chunk_id_idx
  on public.message_sources (chunk_id);
create index message_sources_version_id_idx
  on public.message_sources (version_id);

create table public.answer_feedback (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  helpful boolean not null,
  comment text check (comment is null or char_length(comment) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint answer_feedback_user_message_unique unique (message_id, user_id)
);

create index answer_feedback_user_idx
  on public.answer_feedback (user_id);
create index answer_feedback_message_idx
  on public.answer_feedback (message_id);

create table public.ai_usage (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  question_count integer not null default 0 check (question_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- 7. Grants (revoke everything from public and anon; scope authenticated strictly)
grant usage on schema public to authenticated;

revoke all on public.documents from public, anon, authenticated;
grant select, insert, update, delete on public.documents to authenticated;

revoke all on public.document_versions from public, anon, authenticated;
grant select, insert, update, delete on public.document_versions to authenticated;

revoke all on public.document_chunks from public, anon, authenticated;
grant select on public.document_chunks to authenticated;

revoke all on public.chat_sessions from public, anon, authenticated;
grant select on public.chat_sessions to authenticated;

revoke all on public.chat_messages from public, anon, authenticated;
grant select on public.chat_messages to authenticated;

revoke all on public.message_sources from public, anon, authenticated;
grant select on public.message_sources to authenticated;

revoke all on public.answer_feedback from public, anon, authenticated;
grant select, insert, update on public.answer_feedback to authenticated;

revoke all on public.ai_usage from public, anon, authenticated;
grant select on public.ai_usage to authenticated;

-- 8. Triggers & ownership/transition protection
create or replace function public.documents_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
begin
  v_actor_id := coalesce((select auth.uid()), new.created_by);

  if v_actor_id is null then
    raise exception 'Document creator is required';
  end if;

  if (select auth.uid()) is not null then
    if not public.is_active_user()
       or coalesce(public.current_user_role(), 'student') <> 'admin' then
      raise exception 'Only active administrators can create documents'
        using errcode = '42501';
    end if;
  end if;

  if not exists (select 1 from public.profiles p where p.id = v_actor_id) then
    raise exception 'Creator profile not found';
  end if;

  new.created_by := v_actor_id;
  new.title := btrim(new.title);
  new.description := btrim(coalesce(new.description, ''));
  return new;
end;
$$;
revoke execute on function public.documents_before_insert() from public, anon, authenticated;

create trigger documents_before_insert_trigger
  before insert on public.documents
  for each row execute function public.documents_before_insert();

create or replace function public.documents_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if not public.is_active_user()
       or coalesce(public.current_user_role(), 'student') <> 'admin' then
      raise exception 'Only active administrators can update documents'
        using errcode = '42501';
    end if;

    if new.id is distinct from old.id
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
      raise exception 'Document ownership and audit fields cannot be modified';
    end if;
  end if;

  new.title := btrim(new.title);
  new.description := btrim(coalesce(new.description, ''));
  return new;
end;
$$;
revoke execute on function public.documents_before_update() from public, anon, authenticated;

create trigger documents_before_update_trigger
  before update on public.documents
  for each row execute function public.documents_before_update();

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
  new.uploaded_by := v_actor_id;
  new.status := coalesce(new.status, 'draft');
  new.approved_by := null;
  new.approved_at := null;
  new.page_count := 0;
  new.error_message := null;
  return new;
end;
$$;
revoke execute on function public.document_versions_before_insert() from public, anon, authenticated;

create trigger document_versions_before_insert_trigger
  before insert on public.document_versions
  for each row execute function public.document_versions_before_insert();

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
         or new.error_message is distinct from old.error_message then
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
  return new;
end;
$$;
revoke execute on function public.document_versions_before_update() from public, anon, authenticated;

create trigger document_versions_before_update_trigger
  before update on public.document_versions
  for each row execute function public.document_versions_before_update();

create or replace function public.chat_messages_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session_owner uuid;
begin
  select cs.user_id
    into v_session_owner
  from public.chat_sessions cs
  where cs.id = new.session_id;

  if not found or v_session_owner <> new.user_id then
    raise exception 'Chat message session mismatch' using errcode = '42501';
  end if;

  new.content := btrim(new.content);
  return new;
end;
$$;
revoke execute on function public.chat_messages_before_insert() from public, anon, authenticated;

create trigger chat_messages_before_insert_trigger
  before insert on public.chat_messages
  for each row execute function public.chat_messages_before_insert();

create or replace function public.chat_messages_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.chat_sessions
     set updated_at = now()
   where id = new.session_id;
  return new;
end;
$$;
revoke execute on function public.chat_messages_after_insert() from public, anon, authenticated;

create trigger chat_messages_after_insert_trigger
  after insert on public.chat_messages
  for each row execute function public.chat_messages_after_insert();

create or replace function public.answer_feedback_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_msg_user uuid;
  v_msg_role text;
begin
  v_actor_id := coalesce((select auth.uid()), new.user_id);

  if v_actor_id is null then
    raise exception 'User is required';
  end if;

  if (select auth.uid()) is not null and not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;

  select cm.user_id, cm.role
    into v_msg_user, v_msg_role
  from public.chat_messages cm
  where cm.id = new.message_id;

  if not found or v_msg_user <> v_actor_id or v_msg_role <> 'assistant' then
    raise exception 'Feedback can only be recorded on your own assistant messages'
      using errcode = '42501';
  end if;

  new.user_id := v_actor_id;
  new.comment := nullif(btrim(coalesce(new.comment, '')), '');
  return new;
end;
$$;
revoke execute on function public.answer_feedback_before_insert() from public, anon, authenticated;

create trigger answer_feedback_before_insert_trigger
  before insert on public.answer_feedback
  for each row execute function public.answer_feedback_before_insert();

create or replace function public.answer_feedback_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if not public.is_active_user() then
      raise exception 'Active account required' using errcode = '42501';
    end if;

    if new.id is distinct from old.id
       or new.message_id is distinct from old.message_id
       or new.user_id is distinct from old.user_id
       or new.created_at is distinct from old.created_at then
      raise exception 'Feedback identity fields cannot be modified';
    end if;
  end if;

  new.comment := nullif(btrim(coalesce(new.comment, '')), '');
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.answer_feedback_before_update() from public, anon, authenticated;

create trigger answer_feedback_before_update_trigger
  before update on public.answer_feedback
  for each row execute function public.answer_feedback_before_update();

-- 9. Security-definer status transitions (active admin only)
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

  -- Lock parent document first to serialize concurrent approvals on the same document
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
         error_message = null
   where id = p_version_id
  returning * into v_updated;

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

  if v_ver.status not in ('pending_approval', 'approved', 'draft') then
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

  perform set_config('app.version_transition', 'on', true);

  update public.document_versions
     set status = 'rejected',
         approved_by = null,
         approved_at = null,
         error_message = v_clean_reason
   where id = p_version_id
  returning * into v_updated;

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

  if v_ver.status = 'processing' then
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

  perform set_config('app.version_transition', 'on', true);

  update public.document_versions
     set status = 'archived'
   where id = p_version_id
  returning * into v_updated;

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

-- 10. SECURITY INVOKER retrieval function (enforces caller RLS + approved status only)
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

-- 11. Row Level Security (one policy per role per action)

-- public.documents
alter table public.documents enable row level security;

create policy "students read approved documents" on public.documents
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.document_versions dv
      where dv.document_id = id
        and dv.status = 'approved'
    )
  );

create policy "faculty read approved documents" on public.documents
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.document_versions dv
      where dv.document_id = id
        and dv.status = 'approved'
    )
  );

create policy "admins read all documents" on public.documents
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins insert documents" on public.documents
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins update documents" on public.documents
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins delete unapproved documents" on public.documents
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and not exists (
      select 1
      from public.document_versions dv
      where dv.document_id = id
        and dv.status in ('approved', 'processing')
    )
  );

-- public.document_versions
alter table public.document_versions enable row level security;

create policy "students read approved document versions" on public.document_versions
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and status = 'approved'
  );

create policy "faculty read approved document versions" on public.document_versions
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and status = 'approved'
  );

create policy "admins read all document versions" on public.document_versions
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins insert document versions" on public.document_versions
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins update document versions" on public.document_versions
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins delete non-approved document versions" on public.document_versions
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and status not in ('approved', 'processing')
  );

-- public.document_chunks (read-only to clients; written solely via service credential)
alter table public.document_chunks enable row level security;

create policy "students read approved document chunks" on public.document_chunks
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.document_versions dv
      where dv.id = version_id
        and dv.status = 'approved'
    )
  );

create policy "faculty read approved document chunks" on public.document_chunks
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.document_versions dv
      where dv.id = version_id
        and dv.status = 'approved'
    )
  );

create policy "admins read all document chunks" on public.document_chunks
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

-- public.chat_sessions
alter table public.chat_sessions enable row level security;

create policy "students read own chat sessions" on public.chat_sessions
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty read own chat sessions" on public.chat_sessions
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins read own chat sessions" on public.chat_sessions
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

-- public.chat_messages
alter table public.chat_messages enable row level security;

create policy "students read own chat messages" on public.chat_messages
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_sessions cs
      where cs.id = session_id
        and cs.user_id = (select auth.uid())
    )
  );

create policy "faculty read own chat messages" on public.chat_messages
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_sessions cs
      where cs.id = session_id
        and cs.user_id = (select auth.uid())
    )
  );

create policy "admins read own chat messages" on public.chat_messages
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_sessions cs
      where cs.id = session_id
        and cs.user_id = (select auth.uid())
    )
  );

-- public.message_sources
alter table public.message_sources enable row level security;

create policy "students read own message sources" on public.message_sources
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
    )
  );

create policy "faculty read own message sources" on public.message_sources
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
    )
  );

create policy "admins read own message sources" on public.message_sources
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
    )
  );

-- public.answer_feedback
alter table public.answer_feedback enable row level security;

create policy "students read own answer feedback" on public.answer_feedback
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty read own answer feedback" on public.answer_feedback
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins read own answer feedback" on public.answer_feedback
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

create policy "students insert own answer feedback" on public.answer_feedback
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
        and cm.role = 'assistant'
    )
  );

create policy "faculty insert own answer feedback" on public.answer_feedback
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
        and cm.role = 'assistant'
    )
  );

create policy "admins insert own answer feedback" on public.answer_feedback
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
        and cm.role = 'assistant'
    )
  );

create policy "students update own answer feedback" on public.answer_feedback
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
        and cm.role = 'assistant'
    )
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
        and cm.role = 'assistant'
    )
  );

create policy "faculty update own answer feedback" on public.answer_feedback
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
        and cm.role = 'assistant'
    )
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
        and cm.role = 'assistant'
    )
  );

create policy "admins update own answer feedback" on public.answer_feedback
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
        and cm.role = 'assistant'
    )
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.chat_messages cm
      where cm.id = message_id
        and cm.user_id = (select auth.uid())
        and cm.role = 'assistant'
    )
  );

-- public.ai_usage (read own row only; written solely via service credential)
alter table public.ai_usage enable row level security;

create policy "students read own ai usage" on public.ai_usage
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty read own ai usage" on public.ai_usage
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins read own ai usage" on public.ai_usage
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

-- 12. Private storage bucket "documents" (10 MB limit, PDF only; admin-only access)
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'documents',
  'documents',
  false,
  10485760,
  array['application/pdf']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "documents bucket admins read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "documents bucket admins upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "documents bucket admins update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    bucket_id = 'documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "documents bucket admins delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );
