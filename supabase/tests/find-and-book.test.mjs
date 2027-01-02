// Stage 5: what a rider can see while searching, and after booking.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createDriver, createTestDatabase, postRide } from './support/db.mjs';

let db;
before(async () => {
  db = await createTestDatabase();
});
after(async () => {
  await db?.close();
});

test('the app embeds rows by these foreign key names; they must not change', async () => {
  const { rows } = await db.admin(
    `select conname from pg_constraint where conname = any($1) order by 1`,
    [['bookings_rider_id_fkey', 'ride_plans_driver_id_fkey', 'rides_driver_id_fkey']],
  );
  assert.deepEqual(
    rows.map((r) => r.conname),
    ['bookings_rider_id_fkey', 'ride_plans_driver_id_fkey', 'rides_driver_id_fkey'],
  );
});

test('a searching rider sees the area, the driver name and seats, but not the car', async () => {
  const driver = await createDriver(db, { name: 'Kwame' });
  const ride = await postRide(db, driver);
  const rider = await db.createUser({ name: 'Ama' });

  const { rows } = await db.as(
    'authenticated',
    rider,
    `select r.origin_area_lat, r.seats_offered - r.seats_booked as left_, p.display_name
     from public.rides r join public.profiles p on p.id = r.driver_id
     where r.id = $1 and r.origin_area_lat between 5.65 and 5.71`,
    [ride.id],
  );
  assert.deepEqual(rows, [{ origin_area_lat: '5.68', left_: 3, display_name: 'Kwame' }]);

  const car = () =>
    db.as('authenticated', rider, 'select plate from public.vehicles where id = $1', [
      driver.vehicleId,
    ]);
  assert.deepEqual((await car()).rows, []);

  await db.as(
    'authenticated',
    rider,
    'select public.book_seat($1, 1::smallint, gen_random_uuid())',
    [ride.id],
  );
  assert.deepEqual((await car()).rows, [{ plate: 'GR 1234-21' }]);
});

test('the same request id twice gives one booking', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  const requestId = '7f1d2c8e-0000-4000-8000-000000000001';
  const book = () =>
    db
      .as('authenticated', rider, 'select id from public.book_seat($1, 2::smallint, $2)', [
        ride.id,
        requestId,
      ])
      .then((r) => r.rows[0].id);
  assert.equal(await book(), await book());
  const { rows } = await db.admin('select seats_booked from public.rides where id = $1', [ride.id]);
  assert.equal(rows[0].seats_booked, 2);
});

test('other riders on the same ride stay hidden from each other', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const ama = await db.createUser({ name: 'Ama' });
  const esi = await db.createUser({ name: 'Esi' });
  for (const rider of [ama, esi]) {
    await db.as('authenticated', rider, 'select public.book_seat($1, 1::smallint, null)', [
      ride.id,
    ]);
  }
  const { rows } = await db.as(
    'authenticated',
    ama,
    'select rider_id from public.bookings where ride_id = $1',
    [ride.id],
  );
  assert.deepEqual(rows, [{ rider_id: ama }]);
  const names = await db.as('authenticated', ama, 'select id from public.profiles where id = $1', [
    esi,
  ]);
  assert.deepEqual(names.rows, []);
});
