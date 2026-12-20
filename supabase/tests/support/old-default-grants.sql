-- Older Supabase projects give anon and authenticated every right on every
-- new table and function in the public schema. The tests run once with this
-- file and once without it, to prove the migrations are safe either way.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
