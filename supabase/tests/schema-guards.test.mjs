// Checks that apply to the whole database, so that a future table or
// function cannot be added without security by mistake.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestDatabase, expectError } from './support/db.mjs';

let db;
before(async () => {
  db = await createTestDatabase();
});
after(async () => {
  await db?.close();
});

test('every table in the public schema has row-level security on', async () => {
  const { rows } = await db.admin(`
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity`);
  assert.deepEqual(rows, []);
});

test('signed-out users (anon) have no rights on any table', async () => {
  const { rows } = await db.admin(`
    select table_name, privilege_type
    from information_schema.role_table_grants
    where grantee in ('anon', 'PUBLIC') and table_schema in ('public', 'private')`);
  assert.deepEqual(rows, []);
  const { rows: columnGrants } = await db.admin(`
    select table_name, column_name
    from information_schema.column_privileges
    where grantee in ('anon', 'PUBLIC') and table_schema in ('public', 'private')`);
  assert.deepEqual(columnGrants, []);
});

test('signed-out users (anon) cannot call any function', async () => {
  const { rows } = await db.admin(`
    select p.oid::regprocedure::text as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and (has_function_privilege('anon', p.oid, 'execute'))`);
  assert.deepEqual(rows, []);
});

test('signed-in users can call only the booking functions in public', async () => {
  const { rows } = await db.admin(`
    select p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
    order by 1`);
  assert.deepEqual(
    rows.map((r) => r.proname),
    [
      'book_seat',
      'cancel_booking',
      'cancel_ride',
      'finish_pickup',
      'get_driver_location',
      'get_plan_points',
      'get_ride_points',
      'join_ride_plan',
      'leave_ride_plan',
      'my_guardian_status',
      'set_age_group',
      'share_location',
      'start_trip',
      'verify_guardian_code',
    ],
  );
});

test('every security definer function pins its search_path', async () => {
  const { rows } = await db.admin(`
    select p.oid::regprocedure::text as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prosecdef
      and not exists (
        select 1 from unnest(coalesce(p.proconfig, '{}')) as c where c like 'search_path=%'
      )`);
  assert.deepEqual(rows, []);
});

test('anon gets an error reading or booking', async () => {
  await expectError(db.as('anon', null, 'select * from public.rides'), '42501');
  await expectError(db.as('anon', null, 'select * from public.profiles'), '42501');
  await expectError(
    db.as('anon', null, `select public.book_seat(gen_random_uuid(), 1::smallint, null)`),
    '42501',
  );
});
