-- Fix column shadowing in public.documents RLS policies:
-- Inside `exists (select 1 from public.document_versions dv where dv.document_id = id ...)`,
-- unqualified `id` resolved to `dv.id` instead of `public.documents.id`.
-- Drop and recreate the three affected policies using qualified `public.documents.id`.

drop policy if exists "students read approved documents" on public.documents;
create policy "students read approved documents" on public.documents
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.document_versions dv
      where dv.document_id = public.documents.id
        and dv.status = 'approved'
    )
  );

drop policy if exists "faculty read approved documents" on public.documents;
create policy "faculty read approved documents" on public.documents
  for select to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'faculty'
    and exists (
      select 1
      from public.document_versions dv
      where dv.document_id = public.documents.id
        and dv.status = 'approved'
    )
  );

drop policy if exists "admins delete unapproved documents" on public.documents;
create policy "admins delete unapproved documents" on public.documents
  for delete to authenticated
  using (
    (select public.is_active_user())
    and (select public.current_user_role()) = 'admin'
    and not exists (
      select 1
      from public.document_versions dv
      where dv.document_id = public.documents.id
        and dv.status in ('approved', 'processing')
    )
  );
