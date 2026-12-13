-- Module 4 fix: grant service_role table privileges on Module 4 tables
-- Needed because 20261220000000_module4_campus_intelligence.sql revoked table privileges from public/anon/authenticated
-- without explicit service_role grants, blocking Edge Function and test script service_role writes.

grant usage on schema public to service_role;
grant usage on schema extensions to service_role;

grant select, insert, update, delete on public.documents to service_role;
grant select, insert, update, delete on public.document_versions to service_role;
grant select, insert, update, delete on public.document_chunks to service_role;
grant select, insert, update, delete on public.chat_sessions to service_role;
grant select, insert, update, delete on public.chat_messages to service_role;
grant select, insert, update, delete on public.message_sources to service_role;
grant select, insert, update, delete on public.answer_feedback to service_role;
grant select, insert, update, delete on public.ai_usage to service_role;
