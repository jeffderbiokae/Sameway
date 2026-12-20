import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createDriver, createTestDatabase, expectError, postRide } from './support/db.mjs';

let db;
before(async () => {
  db = await createTestDatabase();
});
after(async () => {
  await db?.close();
});

const book = (userId, rideId, seats = 1, requestId = null) =>
  db
    .as('authenticated', userId, 'select * from public.book_seat($1, $2::smallint, $3)', [
      rideId,
      seats,
      requestId,
    ])
    .then((r) => r.rows[0]);

const seatsBooked = async (rideId) =>
  (await db.admin('select seats_booked from public.rides where id = $1', [rideId])).rows[0]
    .seats_booked;

test('a rider books a seat and the seat count goes up', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver, { seats: 3 });
  const rider = await db.createUser();
  const booking = await book(rider, ride.id, 2);
  assert.equal(booking.status, 'confirmed');
  assert.equal(booking.seats, 2);
  assert.equal(await seatsBooked(ride.id), 2);
});

test('riders cannot write to the bookings table directly', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  await expectError(
    db.as(
      'authenticated',
      rider,
      `insert into public.bookings (ride_id, rider_id, seats) values ($1, $2, 1)`,
      [ride.id, rider],
    ),
    '42501',
  );
});

test('the same request sent twice makes only one booking', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  const requestId = randomUUID();
  const first = await book(rider, ride.id, 1, requestId);
  const second = await book(rider, ride.id, 1, requestId);
  assert.equal(first.id, second.id);
  assert.equal(await seatsBooked(ride.id), 1);
});

test('a rider cannot book the same ride twice', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  await book(rider, ride.id);
  await expectError(book(rider, ride.id), 'SW003');
});

test('a ride cannot be overbooked', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver, { seats: 2 });
  await book(await db.createUser(), ride.id, 2);
  await expectError(book(await db.createUser(), ride.id, 1), 'SW002');
  assert.equal(await seatsBooked(ride.id), 2);
});

test('two riders pressing Book for the last seat at once: only one gets it', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver, { seats: 1 });
  const a = await db.createUser();
  const b = await db.createUser();

  const clientA = await db.begin('authenticated', a);
  const clientB = await db.begin('authenticated', b);
  try {
    await clientA.query('select public.book_seat($1, 1::smallint, null)', [ride.id]);
    // B now waits for A's lock on the ride.
    const bResult = clientB.query('select public.book_seat($1, 1::smallint, null)', [ride.id]).then(
      () => null,
      (error) => error,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    await clientA.query('commit');
    const bError = await bResult;
    assert.ok(bError, 'second rider should have been refused');
    assert.equal(bError.code, 'SW002');
  } finally {
    await clientB.query('rollback').catch(() => {});
    clientA.release();
    clientB.release();
  }
  assert.equal(await seatsBooked(ride.id), 1);
});

test('a driver cannot book their own ride', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  await expectError(book(driver.id, ride.id), 'SW004');
});

test('a ride that has left cannot be booked', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  await db.admin(
    `update public.rides set departs_at = now() - interval '5 minutes' where id = $1`,
    [ride.id],
  );
  await expectError(book(await db.createUser(), ride.id), 'SW001');
});

test('seat numbers outside 1 to 4 are refused', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  await expectError(book(rider, ride.id, 0), '22023');
  await expectError(book(rider, ride.id, 5), '22023');
});

test('drivers cannot post rides in the past or set seats booked', async () => {
  const driver = await createDriver(db);
  await expectError(postRide(db, driver, { inMinutes: -10 }), '42501');
  const ride = await postRide(db, driver);
  await expectError(
    db.as('authenticated', driver.id, 'update public.rides set seats_booked = 0 where id = $1', [
      ride.id,
    ]),
    '42501',
  );
});

test('drivers cannot offer more seats than the car has, or fewer than booked', async () => {
  const driver = await createDriver(db, { seats: 3 });
  await expectError(postRide(db, driver, { seats: 4 }), '23514');
  const ride = await postRide(db, driver, { seats: 3 });
  await book(await db.createUser(), ride.id, 2);
  await expectError(
    db.as('authenticated', driver.id, 'update public.rides set seats_offered = 1 where id = $1', [
      ride.id,
    ]),
    '23514',
  );
});

test('only the rider and the driver can see a booking', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  const stranger = await db.createUser();
  const booking = await book(rider, ride.id);
  const query = 'select id from public.bookings where id = $1';
  assert.equal((await db.as('authenticated', rider, query, [booking.id])).rows.length, 1);
  assert.equal((await db.as('authenticated', driver.id, query, [booking.id])).rows.length, 1);
  assert.equal((await db.as('authenticated', stranger, query, [booking.id])).rows.length, 0);
});

test("after booking, rider and driver can see each other's names", async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser({ name: 'Esi' });
  await book(rider, ride.id);
  const { rows } = await db.as(
    'authenticated',
    driver.id,
    'select display_name from public.profiles where id = $1',
    [rider],
  );
  assert.deepEqual(rows, [{ display_name: 'Esi' }]);
});

test('a rider cancels and the seat is free again; cancelling twice is fine', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  const booking = await book(rider, ride.id);
  const cancel = () =>
    db
      .as('authenticated', rider, 'select * from public.cancel_booking($1)', [booking.id])
      .then((r) => r.rows[0]);
  assert.equal((await cancel()).status, 'cancelled_by_rider');
  assert.equal((await cancel()).status, 'cancelled_by_rider');
  assert.equal(await seatsBooked(ride.id), 0);
  // And can book again.
  await book(rider, ride.id);
  assert.equal(await seatsBooked(ride.id), 1);
});

test("a stranger cannot cancel someone else's booking", async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const booking = await book(await db.createUser(), ride.id);
  await expectError(
    db.as('authenticated', await db.createUser(), 'select public.cancel_booking($1)', [booking.id]),
    'P0002',
  );
});

test('a driver cancels a ride and every booking on it', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  const booking = await book(rider, ride.id);
  const {
    rows: [cancelled],
  } = await db.as('authenticated', driver.id, 'select * from public.cancel_ride($1)', [ride.id]);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.seats_booked, 0);
  const { rows } = await db.as(
    'authenticated',
    rider,
    'select status from public.bookings where id = $1',
    [booking.id],
  );
  assert.equal(rows[0].status, 'cancelled_by_driver');
  // Another driver cannot cancel it.
  const other = await createDriver(db);
  const ride2 = await postRide(db, driver);
  await expectError(
    db.as('authenticated', other.id, 'select public.cancel_ride($1)', [ride2.id]),
    'P0002',
  );
});
