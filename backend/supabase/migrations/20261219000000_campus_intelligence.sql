-- Module 4: Campus Intelligence (documents, pgvector chunks, approval workflow, assistant history)
-- Prerequisite migrations:
--   20261208000000_profiles_and_roles.sql
--   20261211000000_grant_profiles_to_authenticated.sql
--   20261212000000_announcements.sql
--   20261214000000_service_requests.sql (provides public.prevent_append_only_mutation)
--   20261218000000_moderation.sql (provides public.audit_log)

-- 1. Enable pgvector inside Supabase extensions schema
create extension if not exists vector with schema extensions;

-- 2. Expand audit_log target_type check to allow document lifecycle events
alter table public.audit_log
  drop constraint if exists audit_log_target_type_check;

alter table public.audit_log
  add constraint audit_log_target_type_check
  check (target_type in ('announcement', 'campusfind', 'report', 'document'));

-- 3. Approved & staged campus documents metadata
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) >= 3 and char_length(title) <= 200),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null check (category in ('Regulations', 'Circulars', 'Syllabus', 'Policies')),
  version text not null check (char_length(btrim(version)) >= 1 and char_length(version) <= 40),
  status text not null default 'Draft' check (status in ('Draft', 'Pending Approval', 'Approved', 'Archived')),
  storage_path text not null check (
    char_length(btrim(storage_path)) >= 3
    and position('..' in storage_path) = 0
    and left(storage_path, 1) <> '/'
  ),
  file_name text not null check (char_length(btrim(file_name)) >= 1 and char_length(file_name) <= 255),
  file_size_bytes integer not null check (file_size_bytes > 0 and file_size_bytes <= 20971520),
  page_count integer not null default 0 check (page_count >= 0),
  chunk_count integer not null default 0 check (chunk_count >= 0),
  sections jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
  index_status text not null default 'pending' check (index_status in ('pending', 'indexing', 'ready', 'failed')),
  index_error text check (index_error is null or char_length(index_error) <= 500),
  embedding_model text check (embedding_model is null or char_length(embedding_model) <= 100),
  uploaded_by uuid not null references public.profiles (id) on delete cascade,
  uploaded_by_name text not null,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_by_name text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index documents_status_updated_idx
  on public.documents (status, updated_at desc, id asc);
create index documents_category_idx
  on public.documents (category);
create index documents_uploaded_by_idx
  on public.documents (uploaded_by);
create unique index documents_storage_path_uidx
  on public.documents (storage_path);

-- 4. Append-only document lifecycle & version timeline
create table public.document_events (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  status text not null check (status in ('Draft', 'Pending Approval', 'Approved', 'Archived')),
  version text not null,
  note text not null default '' check (char_length(note) <= 500),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_name text not null,
  created_at timestamptz not null default now()
);

create index document_events_doc_created_idx
  on public.document_events (document_id, created_at desc, id asc);

-- 5. Vector chunks for retrieval (only Approved + ready documents are searchable by non-admins)
create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  page_number integer not null check (page_number >= 1),
  heading text not null default '' check (char_length(heading) <= 300),
  content text not null check (char_length(btrim(content)) >= 1),
  token_count integer not null check (token_count >= 1),
  content_hash text not null,
  embedding extensions.vector(1536) not null,
  created_at timestamptz not null default now(),
  constraint document_chunks_doc_idx_unique unique (document_id, chunk_index)
);

create index document_chunks_doc_page_idx
  on public.document_chunks (document_id, page_number);
create index document_chunks_embedding_hnsw_idx
  on public.document_chunks using hnsw (embedding extensions.vector_cosine_ops);

-- 6. Per-user Campus Intelligence chat history
create table public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) >= 1 and char_length(title) <= 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index assistant_conversations_user_updated_idx
  on public.assistant_conversations (user_id, updated_at desc, id asc);

create table public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.assistant_conversations (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(btrim(content)) >= 1 and char_length(content) <= 20000),
  citations jsonb not null default '[]'::jsonb check (jsonb_typeof(citations) = 'array'),
  is_not_found boolean not null default false,
  feedback text check (feedback is null or feedback in ('helpful', 'not-helpful')),
  created_at timestamptz not null default now()
);

create index assistant_messages_conv_created_idx
  on public.assistant_messages (conversation_id, created_at asc, id asc);
create index assistant_messages_user_idx
  on public.assistant_messages (user_id);

-- 7. Grants (revoke from public and anon; authenticated scoped via RLS)
grant usage on schema public to authenticated;

revoke all on public.documents from public, anon, authenticated;
grant select, insert, update, delete on public.documents to authenticated;

revoke all on public.document_events from public, anon, authenticated;
grant select on public.document_events to authenticated;

revoke all on public.document_chunks from public, anon, authenticated;
grant select, insert, update, delete on public.document_chunks to authenticated;

revoke all on public.assistant_conversations from public, anon, authenticated;
grant select, insert, update, delete on public.assistant_conversations to authenticated;

revoke all on public.assistant_messages from public, anon, authenticated;
grant select, insert, update on public.assistant_messages to authenticated;

-- 8. Triggers & lifecycle functions
create trigger document_events_immutable_trigger
  before update or delete on public.document_events
  for each row execute function public.prevent_append_only_mutation();

create or replace function public.documents_before_insert()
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
  v_actor_id := coalesce((select auth.uid()), new.uploaded_by);

  if v_actor_id is null then
    raise exception 'Uploader is required';
  end if;

  if (select auth.uid()) is not null then
    if not public.is_active_user() or coalesce(public.current_user_role(), 'student') <> 'admin' then
      raise exception 'Only active administrators can upload documents'
        using errcode = '42501';
    end if;
  end if;

  select p.full_name, p.email
    into v_full_name, v_email
  from public.profiles p
  where p.id = v_actor_id;

  if not found then
    raise exception 'Uploader profile not found';
  end if;

  new.title := btrim(new.title);
  new.description := btrim(coalesce(new.description, ''));
  new.version := btrim(new.version);
  new.storage_path := btrim(new.storage_path);
  new.file_name := btrim(new.file_name);

  if new.status not in ('Draft', 'Pending Approval') then
    new.status := 'Draft';
  end if;

  new.uploaded_by := v_actor_id;
  new.uploaded_by_name := coalesce(
    nullif(btrim(v_full_name), ''),
    split_part(v_email, '@', 1)
  );
  new.approved_by := null;
  new.approved_by_name := null;
  new.approved_at := null;
  new.page_count := 0;
  new.chunk_count := 0;
  new.sections := '[]'::jsonb;
  new.index_status := 'pending';
  new.index_error := null;
  new.embedding_model := null;

  return new;
end;
$$;
revoke execute on function public.documents_before_insert() from public, anon, authenticated;

create trigger documents_before_insert_trigger
  before insert on public.documents
  for each row execute function public.documents_before_insert();

create or replace function public.documents_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.document_events (
    document_id,
    status,
    version,
    note,
    actor_id,
    actor_name
  ) values (
    new.id,
    new.status,
    new.version,
    'Uploaded ' || new.file_name,
    new.uploaded_by,
    new.uploaded_by_name
  );

  return new;
end;
$$;
revoke execute on function public.documents_after_insert() from public, anon, authenticated;

create trigger documents_after_insert_trigger
  after insert on public.documents
  for each row execute function public.documents_after_insert();

create or replace function public.documents_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if not public.is_active_user() or coalesce(public.current_user_role(), 'student') <> 'admin' then
      raise exception 'Only active administrators can update documents'
        using errcode = '42501';
    end if;

    if new.id is distinct from old.id
       or new.uploaded_by is distinct from old.uploaded_by
       or new.uploaded_by_name is distinct from old.uploaded_by_name
       or new.created_at is distinct from old.created_at then
      raise exception 'Document ownership and audit fields cannot be modified';
    end if;

    if coalesce(current_setting('app.doc_transition', true), '') <> 'on' then
      if new.status is distinct from old.status
         or new.approved_by is distinct from old.approved_by
         or new.approved_by_name is distinct from old.approved_by_name
         or new.approved_at is distinct from old.approved_at then
        raise exception 'Use transition_document_status to change document approval status'
          using errcode = '42501';
      end if;
    end if;
  end if;

  new.title := btrim(new.title);
  new.description := btrim(coalesce(new.description, ''));
  new.version := btrim(new.version);
  new.updated_at := now();

  return new;
end;
$$;
revoke execute on function public.documents_before_update() from public, anon, authenticated;

create trigger documents_before_update_trigger
  before update on public.documents
  for each row execute function public.documents_before_update();

-- Atomic admin status transition RPC (submit / approve / reject / archive)
create or replace function public.transition_document_status(
  p_document_id uuid,
  p_action text,
  p_note text default ''
)
returns public.documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_full_name text;
  v_email text;
  v_actor_name text;
  v_doc public.documents%rowtype;
  v_updated public.documents%rowtype;
  v_next_status text;
  v_clean_note text;
begin
  v_actor_id := (select auth.uid());

  if v_actor_id is null
     or not public.is_active_user()
     or coalesce(public.current_user_role(), 'student') <> 'admin' then
    raise exception 'Only active administrators can change document approval status'
      using errcode = '42501';
  end if;

  if p_action not in ('submit', 'approve', 'reject', 'archive') then
    raise exception 'Action must be submit, approve, reject, or archive';
  end if;

  select *
    into v_doc
  from public.documents d
  where d.id = p_document_id
  for update;

  if not found then
    raise exception 'Document not found';
  end if;

  if p_action = 'submit' then
    v_next_status := 'Pending Approval';
  elsif p_action = 'approve' then
    if v_doc.index_status <> 'ready' or v_doc.chunk_count <= 0 then
      raise exception 'Document must finish indexing before approval';
    end if;
    v_next_status := 'Approved';
  elsif p_action = 'reject' then
    v_next_status := 'Draft';
  else
    v_next_status := 'Archived';
  end if;

  select p.full_name, p.email
    into v_full_name, v_email
  from public.profiles p
  where p.id = v_actor_id;

  v_actor_name := coalesce(
    nullif(btrim(v_full_name), ''),
    split_part(v_email, '@', 1)
  );
  v_clean_note := left(btrim(coalesce(p_note, '')), 500);
  if v_clean_note = '' then
    if p_action = 'submit' then
      v_clean_note := 'Submitted for approval';
    elsif p_action = 'approve' then
      v_clean_note := 'Approved for Campus Intelligence';
    elsif p_action = 'reject' then
      v_clean_note := 'Returned to Draft';
    else
      v_clean_note := 'Archived from active sources';
    end if;
  end if;

  perform set_config('app.doc_transition', 'on', true);

  update public.documents
     set status = v_next_status,
         approved_by = case when v_next_status = 'Approved' then v_actor_id else null end,
         approved_by_name = case when v_next_status = 'Approved' then v_actor_name else null end,
         approved_at = case when v_next_status = 'Approved' then now() else null end
   where id = p_document_id
  returning * into v_updated;

  insert into public.document_events (
    document_id,
    status,
    version,
    note,
    actor_id,
    actor_name
  ) values (
    v_updated.id,
    v_next_status,
    v_updated.version,
    v_clean_note,
    v_actor_id,
    v_actor_name
  );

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
    'document_' || p_action,
    'document',
    v_updated.id,
    jsonb_build_object(
      'title', v_updated.title,
      'version', v_updated.version,
      'from_status', v_doc.status,
      'to_status', v_next_status,
      'note', v_clean_note
    )
  );

  return v_updated;
end;
$$;
revoke execute on function public.transition_document_status(uuid, text, text) from public, anon;
grant execute on function public.transition_document_status(uuid, text, text) to authenticated;

-- Security-invoker pgvector similarity search RPC (enforces caller RLS + Approved status)
create or replace function public.match_document_chunks(
  query_embedding extensions.vector(1536),
  match_count integer default 5,
  similarity_threshold double precision default 0.62
)
returns table (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  document_category text,
  document_version text,
  document_updated_at timestamptz,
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
begin
  if not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;

  v_limit := least(greatest(coalesce(match_count, 5), 1), 15);

  return query
  select
    dc.id as chunk_id,
    d.id as document_id,
    d.title as document_title,
    d.category as document_category,
    d.version as document_version,
    d.updated_at as document_updated_at,
    dc.page_number,
    dc.heading,
    dc.content,
    (1 - (dc.embedding operator(extensions.<=>) query_embedding))::double precision as similarity
  from public.document_chunks dc
  join public.documents d on d.id = dc.document_id
  where d.status = 'Approved'
    and d.index_status = 'ready'
    and (1 - (dc.embedding operator(extensions.<=>) query_embedding)) >= coalesce(similarity_threshold, 0.62)
  order by dc.embedding operator(extensions.<=>) query_embedding asc
  limit v_limit;
end;
$$;
revoke execute on function public.match_document_chunks(extensions.vector(1536), integer, double precision) from public, anon;
grant execute on function public.match_document_chunks(extensions.vector(1536), integer, double precision) to authenticated;

-- Conversation & message ownership triggers
create or replace function public.assistant_conversations_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
begin
  v_actor_id := coalesce((select auth.uid()), new.user_id);
  if v_actor_id is null then
    raise exception 'User is required';
  end if;

  if (select auth.uid()) is not null and not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;

  new.user_id := v_actor_id;
  new.title := left(btrim(new.title), 160);
  return new;
end;
$$;
revoke execute on function public.assistant_conversations_before_insert() from public, anon, authenticated;

create trigger assistant_conversations_before_insert_trigger
  before insert on public.assistant_conversations
  for each row execute function public.assistant_conversations_before_insert();

create or replace function public.assistant_conversations_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if new.id is distinct from old.id
       or new.user_id is distinct from old.user_id
       or new.created_at is distinct from old.created_at then
      raise exception 'Conversation ownership cannot be modified';
    end if;
  end if;

  new.title := left(btrim(new.title), 160);
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.assistant_conversations_before_update() from public, anon, authenticated;

create trigger assistant_conversations_before_update_trigger
  before update on public.assistant_conversations
  for each row execute function public.assistant_conversations_before_update();

create or replace function public.assistant_messages_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_owner_id uuid;
begin
  v_actor_id := coalesce((select auth.uid()), new.user_id);
  if v_actor_id is null then
    raise exception 'User is required';
  end if;

  if (select auth.uid()) is not null and not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;

  select c.user_id
    into v_owner_id
  from public.assistant_conversations c
  where c.id = new.conversation_id;

  if not found or v_owner_id <> v_actor_id then
    raise exception 'Conversation not found' using errcode = '42501';
  end if;

  new.user_id := v_actor_id;
  new.content := btrim(new.content);
  return new;
end;
$$;
revoke execute on function public.assistant_messages_before_insert() from public, anon, authenticated;

create trigger assistant_messages_before_insert_trigger
  before insert on public.assistant_messages
  for each row execute function public.assistant_messages_before_insert();

create or replace function public.assistant_messages_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.assistant_conversations
     set updated_at = now()
   where id = new.conversation_id;
  return new;
end;
$$;
revoke execute on function public.assistant_messages_after_insert() from public, anon, authenticated;

create trigger assistant_messages_after_insert_trigger
  after insert on public.assistant_messages
  for each row execute function public.assistant_messages_after_insert();

create or replace function public.assistant_messages_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if new.id is distinct from old.id
       or new.conversation_id is distinct from old.conversation_id
       or new.user_id is distinct from old.user_id
       or new.role is distinct from old.role
       or new.content is distinct from old.content
       or new.citations is distinct from old.citations
       or new.is_not_found is distinct from old.is_not_found
       or new.created_at is distinct from old.created_at then
      raise exception 'Only feedback may be updated on assistant messages';
    end if;

    if old.role <> 'assistant' then
      raise exception 'Feedback can only be recorded on assistant messages';
    end if;
  end if;

  return new;
end;
$$;
revoke execute on function public.assistant_messages_before_update() from public, anon, authenticated;

create trigger assistant_messages_before_update_trigger
  before update on public.assistant_messages
  for each row execute function public.assistant_messages_before_update();

-- 9. Row Level Security: public.documents (one policy per role per action)
alter table public.documents enable row level security;

create policy "students read approved documents" on public.documents
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and status = 'Approved'
  );

create policy "faculty read approved documents" on public.documents
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and status = 'Approved'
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

create policy "admins delete documents" on public.documents
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

-- 10. Row Level Security: public.document_events
alter table public.document_events enable row level security;

create policy "students read approved document events" on public.document_events
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.documents d
      where d.id = document_id
        and d.status = 'Approved'
    )
  );

create policy "faculty read approved document events" on public.document_events
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.documents d
      where d.id = document_id
        and d.status = 'Approved'
    )
  );

create policy "admins read all document events" on public.document_events
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

-- 11. Row Level Security: public.document_chunks
alter table public.document_chunks enable row level security;

create policy "students read approved document chunks" on public.document_chunks
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.documents d
      where d.id = document_id
        and d.status = 'Approved'
        and d.index_status = 'ready'
    )
  );

create policy "faculty read approved document chunks" on public.document_chunks
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.documents d
      where d.id = document_id
        and d.status = 'Approved'
        and d.index_status = 'ready'
    )
  );

create policy "admins read all document chunks" on public.document_chunks
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins insert document chunks" on public.document_chunks
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins update document chunks" on public.document_chunks
  for update to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "admins delete document chunks" on public.document_chunks
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

-- 12. Row Level Security: public.assistant_conversations
alter table public.assistant_conversations enable row level security;

create policy "students read own conversations" on public.assistant_conversations
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty read own conversations" on public.assistant_conversations
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins read own conversations" on public.assistant_conversations
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

create policy "students insert own conversations" on public.assistant_conversations
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty insert own conversations" on public.assistant_conversations
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins insert own conversations" on public.assistant_conversations
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

create policy "students update own conversations" on public.assistant_conversations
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

create policy "faculty update own conversations" on public.assistant_conversations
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

create policy "admins update own conversations" on public.assistant_conversations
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

create policy "students delete own conversations" on public.assistant_conversations
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty delete own conversations" on public.assistant_conversations
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins delete own conversations" on public.assistant_conversations
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

-- 13. Row Level Security: public.assistant_messages
alter table public.assistant_messages enable row level security;

create policy "students read own messages" on public.assistant_messages
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty read own messages" on public.assistant_messages
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins read own messages" on public.assistant_messages
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

create policy "students insert own messages" on public.assistant_messages
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and user_id = (select auth.uid())
  );

create policy "faculty insert own messages" on public.assistant_messages
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and user_id = (select auth.uid())
  );

create policy "admins insert own messages" on public.assistant_messages
  for insert to authenticated
  with check (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and user_id = (select auth.uid())
  );

create policy "students update own messages" on public.assistant_messages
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

create policy "faculty update own messages" on public.assistant_messages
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

create policy "admins update own messages" on public.assistant_messages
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

-- 14. Private storage bucket: campus-documents (20 MB max, PDF only)
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'campus-documents',
  'campus-documents',
  false,
  20971520,
  array['application/pdf']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Storage RLS policies for campus-documents (one policy per role per action)
create policy "campus_documents students read approved" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'campus-documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.documents d
      where d.storage_path = name
        and d.status = 'Approved'
    )
  );

create policy "campus_documents faculty read approved" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'campus-documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.documents d
      where d.storage_path = name
        and d.status = 'Approved'
    )
  );

create policy "campus_documents admins read all" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'campus-documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "campus_documents admins upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'campus-documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "campus_documents admins update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'campus-documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  )
  with check (
    bucket_id = 'campus-documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );

create policy "campus_documents admins delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'campus-documents'
    and (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
  );
