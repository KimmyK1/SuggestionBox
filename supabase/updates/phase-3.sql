-- Phase 3 (email sign-in). Run once in the SQL editor if schema.sql was applied before phase 3.
-- New projects get this from schema.sql and do not need this file.

-- The auth user id for an email address, or null. Server code (secret key) only: used before sending
-- a sign-in code, to store the language the person uses now so the code email is in that language.
-- Returns only the id; the address itself never leaves auth.users.
create or replace function public.auth_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from auth.users u where lower(u.email) = lower(p_email) limit 1;
$$;

revoke all on function public.auth_user_id_by_email(text) from anon, authenticated, public;
grant execute on function public.auth_user_id_by_email(text) to service_role;
