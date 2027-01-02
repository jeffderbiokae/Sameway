// Stage 9: the driver's position, shared with riders between "On my way"
// and "Everyone picked up".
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

const call = (userId, sql, params) => db.as('authenticated', userId, sql, params);
const start = (userId, rideId) => call(userId, 'select public.start_trip($1)', [rideId]);
const share = async (userId, rideId, lat = 5.6, lng = -0.18) =>
  (await call(userId, 'select public.share_location($1, $2, $3, 20) as ok', [rideId, lat, lng]))
    .rows[0].ok;
const where = async (userId, rideId) =>
  (await call(userId, 'select * from public.get_driver_location($1)', [rideId])).rows[0];
const book = (userId, rideId) =>
  call(userId, 'select public.book_seat($1, 1::smallint, null)', [rideId]);
const stored = async (rideId) =>
  Number(
    (await db.admin('select count(*) from private.driver_locations where ride_id = $1', [rideId]))
      .rows[0].count,
  );

async function rideWithRider() {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver, { inMinutes: 30 });
  const rider = await db.createUser();
  await book(rider, ride.id);
  return { driver, ride, rider };
}

test('a rider sees "waiting", then the position once the driver is on the way', async () => {
  const { driver, ride, rider } = await rideWithRider();
  assert.equal((await where(rider, ride.id)).state, 'waiting');
  await start(driver.id, ride.id);
  assert.equal(await share(driver.id, ride.id, 5.612345, -0.187654), true);
  const seen = await where(rider, ride.id);
  assert.equal(seen.state, 'on_the_way');
  assert.equal(Number(seen.lat), 5.612345);
  assert.equal(Number(seen.lng), -0.187654);
  assert.equal(seen.accuracy_m, 20);
});

test('only one position is kept per ride', async () => {
  const { driver, ride } = await rideWithRider();
  await start(driver.id, ride.id);
  await share(driver.id, ride.id, 5.6, -0.18);
  await share(driver.id, ride.id, 5.61, -0.19);
  assert.equal(await stored(ride.id), 1);
});

test('"Everyone picked up" deletes the position and stops sharing', async () => {
  const { driver, ride, rider } = await rideWithRider();
  await start(driver.id, ride.id);
  await share(driver.id, ride.id);
  await call(driver.id, 'select public.finish_pickup($1)', [ride.id]);
  assert.equal(await stored(ride.id), 0);
  const seen = await where(rider, ride.id);
  assert.equal(seen.state, 'done');
  assert.equal(seen.lat, null);
  assert.equal(await share(driver.id, ride.id), false);
  assert.equal(await stored(ride.id), 0);
});

test('cancelling the ride deletes the position', async () => {
  const { driver, ride, rider } = await rideWithRider();
  await start(driver.id, ride.id);
  await share(driver.id, ride.id);
  await call(driver.id, 'select public.cancel_ride($1)', [ride.id]);
  assert.equal(await stored(ride.id), 0);
  await expectError(where(rider, ride.id), 'P0002');
});

test('sharing ends 3 hours after "On my way"', async () => {
  const { driver, ride, rider } = await rideWithRider();
  await start(driver.id, ride.id);
  await share(driver.id, ride.id);
  await db.admin(
    `update public.rides set trip_started_at = now() - interval '3 hours 1 minute' where id = $1`,
    [ride.id],
  );
  assert.equal((await where(rider, ride.id)).state, 'done');
  assert.equal(await share(driver.id, ride.id), false);
  assert.equal(await stored(ride.id), 0);
});

test('the clean-up job deletes old positions', async () => {
  const { driver, ride } = await rideWithRider();
  await start(driver.id, ride.id);
  await share(driver.id, ride.id);
  await db.admin(
    `update public.rides set trip_started_at = now() - interval '4 hours' where id = $1`,
    [ride.id],
  );
  await db.admin('select private.purge_old_locations()');
  assert.equal(await stored(ride.id), 0);
});

test('other people cannot see the position', async () => {
  const { driver, ride } = await rideWithRider();
  await start(driver.id, ride.id);
  await share(driver.id, ride.id);
  const stranger = await db.createUser();
  await expectError(where(stranger, ride.id), 'P0002');
  await expectError(
    db.as('anon', null, 'select * from public.get_driver_location($1)', [ride.id]),
    '42501',
  );
  await expectError(call(stranger, 'select * from private.driver_locations'), '42501');
});

test('a rider who cancelled their seat cannot see the position', async () => {
  const { driver, ride, rider } = await rideWithRider();
  const {
    rows: [booking],
  } = await db.admin('select id from public.bookings where ride_id = $1 and rider_id = $2', [
    ride.id,
    rider,
  ]);
  await call(rider, 'select public.cancel_booking($1)', [booking.id]);
  await start(driver.id, ride.id);
  await share(driver.id, ride.id);
  await expectError(where(rider, ride.id), 'P0002');
});

test('only the driver can start, share or finish', async () => {
  const { ride, rider } = await rideWithRider();
  await expectError(start(rider, ride.id), 'P0002');
  await expectError(share(rider, ride.id), 'P0002');
  await expectError(call(rider, 'select public.finish_pickup($1)', [ride.id]), 'P0002');
});

test('"On my way" is refused more than 2 hours before the ride', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver, { inMinutes: 180 });
  await expectError(start(driver.id, ride.id), 'SW011');
});

test('positions outside Ghana are refused', async () => {
  const { driver, ride } = await rideWithRider();
  await start(driver.id, ride.id);
  await expectError(share(driver.id, ride.id, 51.5, -0.12), '23514');
});

test('sharing before "On my way" does nothing', async () => {
  const { driver, ride } = await rideWithRider();
  assert.equal(await share(driver.id, ride.id), false);
  assert.equal(await stored(ride.id), 0);
});

test('other users cannot read when a driver set off', async () => {
  const { driver, ride } = await rideWithRider();
  await start(driver.id, ride.id);
  const stranger = await db.createUser();
  await expectError(
    call(stranger, 'select trip_started_at from public.rides where id = $1', [ride.id]),
    '42501',
  );
});

test('stopping a driver cancels a ride under way and deletes the position', async () => {
  const { driver, ride, rider } = await rideWithRider();
  await db.admin(
    `update public.rides set departs_at = now() - interval '20 minutes' where id = $1`,
    [ride.id],
  );
  await start(driver.id, ride.id);
  await share(driver.id, ride.id);
  await db.admin('select private.approve_driver($1, false)', [driver.id]);
  assert.equal(await stored(ride.id), 0);
  const { rows } = await db.admin(
    'select r.status as ride, b.status as booking from public.rides r join public.bookings b on b.ride_id = r.id where r.id = $1',
    [ride.id],
  );
  assert.deepEqual(rows[0], { ride: 'cancelled', booking: 'cancelled_by_driver' });
  await expectError(where(rider, ride.id), 'P0002');
});
