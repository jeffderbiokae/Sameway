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

test('a driver with a regular rider cannot be deleted until the regular ride ends', async () => {
  const driver = await createDriver(db);
  const {
    rows: [plan],
  } = await db.as(
    'authenticated',
    driver.id,
    `insert into public.ride_plans (driver_id, vehicle_id, origin_name, origin_lat, origin_lng,
       destination_name, destination_lat, destination_lng, weekdays, departure_time,
       seats_offered, price_per_seat_pesewas, starts_on)
     values ($1, $2, 'Madina', 5.6837, -0.1657, 'Accra Central', 5.5502, -0.2174,
       '{1,2,3,4,5,6,7}', '06:30', 3, 1500, current_date + 30)
     returning id`,
    [driver.id, driver.vehicleId],
  );
  const rider = await db.createUser();
  await db.as('authenticated', rider, 'select public.join_ride_plan($1, 1::smallint)', [plan.id]);
  await expectError(deleteUser(driver.id), 'SW010');
  await db.as(
    'authenticated',
    driver.id,
    `update public.ride_plans set status = 'ended' where id = $1`,
    [plan.id],
  );
  await deleteUser(driver.id);
  assert.equal(await count('select count(*) from public.profiles where id = $1', [driver.id]), 0);
});

test('a ride that left an hour ago with riders still blocks the delete', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  await book(rider, ride.id);
  await db.admin(`update public.rides set departs_at = now() - interval '1 hour' where id = $1`, [
    ride.id,
  ]);
  await expectError(deleteUser(driver.id), 'SW010');
});

test('open reports that involve someone are kept after they are deleted', async () => {
  const driver = await createDriver(db, { name: 'Kwame' });
  const ride = await postRide(db, driver);
  const rider = await db.createUser({ name: 'Ama' });
  await book(rider, ride.id);
  await db.as(
    'authenticated',
    rider,
    `insert into public.reports (ride_id, message) values ($1, 'The driver was rude to me.')`,
    [ride.id],
  );
  await db.admin(`update auth.users set phone = '233241112222' where id = $1`, [driver.id]);
  await db.as('authenticated', driver.id, 'select public.cancel_ride($1)', [ride.id]);

  const { rows } = await db.as(
    'service_role',
    null,
    'select public.archive_account_reports($1) as kept',
    [driver.id],
  );
  assert.equal(rows[0].kept, true);
  await deleteUser(driver.id);

  const {
    rows: [copy],
  } = await db.admin('select * from private.deletion_archive where deleted_user_id = $1', [
    driver.id,
  ]);
  assert.equal(copy.phone, '233241112222');
  assert.equal(copy.display_name, 'Kwame');
  assert.equal(copy.reports[0].message, 'The driver was rude to me.');
  assert.equal(copy.reports[0].role, 'drove the ride');
  assert.equal(copy.reports[0].ride.from, 'Madina');
});

test('nothing is kept for someone with no open reports', async () => {
  const user = await db.createUser();
  const { rows } = await db.as(
    'service_role',
    null,
    'select public.archive_account_reports($1) as kept',
    [user],
  );
  assert.equal(rows[0].kept, false);
});

test('app users cannot read the archive or call the archive function', async () => {
  const user = await db.createUser();
  await expectError(
    db.as('authenticated', user, 'select * from private.deletion_archive'),
    '42501',
  );
  await expectError(
    db.as('authenticated', user, 'select public.archive_account_reports($1)', [user]),
    '42501',
  );
});
