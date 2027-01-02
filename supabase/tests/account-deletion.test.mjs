// Deleting an account (stage 8). The delete-account function deletes the
// Supabase Auth user; here the tests delete the auth.users row directly,
// which is what Supabase does.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createDriver, createTestDatabase, expectError, postRide } from './support/db.mjs';

let db;
before(async () => {
  db = await createTestDatabase();
});
after(async () => {
  await db?.close();
});

const book = (userId, rideId, seats = 1) =>
  db
    .as('authenticated', userId, 'select * from public.book_seat($1, $2::smallint, null)', [
      rideId,
      seats,
    ])
    .then((r) => r.rows[0]);

const deleteUser = (id) => db.admin('delete from auth.users where id = $1', [id]);
const count = async (sql, params) => Number((await db.admin(sql, params)).rows[0].count);

test('deleting a rider removes their profile and bookings and frees the seats', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver, { seats: 3 });
  const rider = await db.createUser({ name: 'Ama' });
  await book(rider, ride.id, 2);
  await db.as(
    'authenticated',
    rider,
    `insert into public.reports (ride_id, message) values ($1, 'The driver was very late.')`,
    [ride.id],
  );

  await deleteUser(rider);

  assert.equal(await count('select count(*) from public.profiles where id = $1', [rider]), 0);
  assert.equal(await count('select count(*) from public.bookings where rider_id = $1', [rider]), 0);
  assert.equal(
    await count('select count(*) from public.reports where reporter_id = $1', [rider]),
    0,
  );
  const { rows } = await db.admin('select seats_booked from public.rides where id = $1', [ride.id]);
  assert.equal(rows[0].seats_booked, 0);
});

test('deleting a driver with no booked riders removes their car and rides', async () => {
  const driver = await createDriver(db);
  await postRide(db, driver);
  await deleteUser(driver.id);
  assert.equal(
    await count('select count(*) from public.rides where driver_id = $1', [driver.id]),
    0,
  );
  assert.equal(
    await count('select count(*) from public.vehicles where owner_id = $1', [driver.id]),
    0,
  );
});

test('a driver with riders booked on a coming ride cannot be deleted', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  await book(rider, ride.id);

  const { rows } = await db.as(
    'service_role',
    null,
    'select public.account_deletion_blockers($1) as n',
    [driver.id],
  );
  assert.equal(rows[0].n, 1);
  await expectError(deleteUser(driver.id), 'SW010');
  assert.equal(await count('select count(*) from public.profiles where id = $1', [driver.id]), 1);
});

test('once the driver cancels the ride, the account can be deleted', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  await book(rider, ride.id);
  await db.as('authenticated', driver.id, 'select public.cancel_ride($1)', [ride.id]);

  const { rows } = await db.as(
    'service_role',
    null,
    'select public.account_deletion_blockers($1) as n',
    [driver.id],
  );
  assert.equal(rows[0].n, 0);
  await deleteUser(driver.id);
  assert.equal(await count('select count(*) from public.profiles where id = $1', [driver.id]), 0);
});

test('app users cannot call the deletion check', async () => {
  const user = await db.createUser();
  await expectError(
    db.as('authenticated', user, 'select public.account_deletion_blockers($1)', [user]),
    '42501',
  );
});
