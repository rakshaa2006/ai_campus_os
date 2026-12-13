-- Allow signed-in users (`authenticated`) to resolve `public` and run SELECT/UPDATE
-- on `public.profiles`. Row Level Security policies still enforce row ownership,
-- and `profiles_protect_columns` still blocks non-admins from changing role, status, email, or id.
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
