// Stage 7: age, parent approval, reports and when exact points show.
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

const book = (userId, rideId) =>
  db.as('authenticated', userId, 'select public.book_seat($1, 1::smallint, null)', [rideId]);
const storeCode = (riderId, code, phone = '+233241234567') =>
  db
    .as('service_role', null, 'select public.store_guardian_code($1, $2, $3) as ok', [
      riderId,
      phone,
      code,
    ])
    .then((r) => r.rows[0].ok);
const verify = (riderId, code) =>
  db
    .as('authenticated', riderId, 'select public.verify_guardian_code($1) as ok', [code])
    .then((r) => r.rows[0].ok);

test('a person answers the age question once, and cannot book before', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const user = await db.createUser({ age: null });
  await expectError(book(user, ride.id), 'SW006');

  await db.as('authenticated', user, `select public.set_age_group('adult')`);
  await book(user, ride.id);
  // Changing the answer later is refused.
  await expectError(db.as('authenticated', user, `select public.set_age_group('minor')`), 'SW008');
  await expectError(
    db.as('authenticated', user, `update public.profiles set age_group = 'minor'`),
    '42501',
  );
});

test('an under-18 needs a parent to approve before booking or taking a regular seat', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const child = await db.createUser({ name: 'Kojo', age: 'minor' });
  await expectError(book(child, ride.id), 'SW005');

  assert.equal(await storeCode(child, '123456'), true);
  const status = await db.as('authenticated', child, 'select * from public.my_guardian_status()');
  assert.deepEqual(status.rows, [
    { phone_hint: null, approved: false, code_waiting: true, pending_hint: '+233241****67' },
  ]);

  assert.equal(await verify(child, '000000'), false);
  assert.equal(await verify(child, '123456'), true);
  await book(child, ride.id);
});

test('parent codes: at most 3 an hour, 5 wrong tries, only for under-18s, never readable', async () => {
  const child = await db.createUser({ age: 'minor' });
  assert.equal(await storeCode(child, '111111'), true);
  assert.equal(await storeCode(child, '222222'), true);
  assert.equal(await storeCode(child, '333333'), true);
  assert.equal(await storeCode(child, '444444'), false);

  for (let i = 0; i < 5; i++) assert.equal(await verify(child, '000000'), false);
  await expectError(verify(child, '333333'), 'SW009');

  const adult = await db.createUser();
  await expectError(storeCode(adult, '123456'), '22023');
  // Signed-in users can neither make codes nor read the parents table.
  await expectError(
    db.as(
      'authenticated',
      child,
      `select public.store_guardian_code($1, '+233241234567', '123456')`,
      [child],
    ),
    '42501',
  );
  await expectError(db.as('authenticated', child, 'select * from private.guardians'), '42501');
});

test('a new parent number replaces the old one only once confirmed', async () => {
  const child = await db.createUser({ age: 'minor' });
  await storeCode(child, '123456');
  await verify(child, '123456');
  await storeCode(child, '654321', '+233501234567');
  const status = () =>
    db
      .as('authenticated', child, 'select * from public.my_guardian_status()')
      .then((r) => r.rows[0]);
  // Still approved with the old number while the new code waits.
  assert.deepEqual(await status(), {
    phone_hint: '+233241****67',
    approved: true,
    code_waiting: true,
    pending_hint: '+233501****67',
  });
  await verify(child, '654321');
  assert.equal((await status()).phone_hint, '+233501****67');
});

test('a code whose SMS failed is forgotten and not counted', async () => {
  const child = await db.createUser({ age: 'minor' });
  for (let i = 0; i < 3; i++) {
    assert.equal(await storeCode(child, '111111'), true);
    await db.as('service_role', null, 'select public.release_guardian_code($1)', [child]);
  }
  await expectError(verify(child, '111111'), 'SW009');
  // Released codes do not use up the 3 an hour.
  assert.equal(await storeCode(child, '222222'), true);
});

test('the daily job gives no regular seats to an under-18 who is not approved', async () => {
  const driver = await createDriver(db);
  const child = await db.createUser({ age: 'minor' });
  await storeCode(child, '123456');
  await verify(child, '123456');
  const {
    rows: [plan],
  } = await db.as(
    'authenticated',
    driver.id,
    `insert into public.ride_plans (driver_id, vehicle_id, origin_name, origin_lat, origin_lng,
       destination_name, destination_lat, destination_lng, departure_time, weekdays,
       seats_offered, price_per_seat_pesewas, starts_on)
     values ($1, $2, 'Madina', 5.68, -0.16, 'Circle', 5.57, -0.21, '06:30',
       '{1,2,3,4,5,6,7}', 3, 1200, (now() at time zone 'Africa/Accra')::date + 8)
     returning id`,
    [driver.id, driver.vehicleId],
  );
  await db.as('authenticated', child, 'select public.join_ride_plan($1, 1::smallint, null)', [
    plan.id,
  ]);
  // The team removes the approval (for example the parent asked them to).
  await db.admin(
    'update private.guardians set approved_at = null, phone = null where rider_id = $1',
    [child],
  );
  await db.as('service_role', null, 'select public.materialise_ride_plans(14)');
  const { rows } = await db.admin(
    `select count(*)::int as rides,
            (select count(*)::int from public.bookings where rider_id = $2) as seats
     from public.rides where plan_id = $1`,
    [plan.id, child],
  );
  assert.ok(rows[0].rides > 0);
  assert.equal(rows[0].seats, 0);
});

test('the regular seat notice for a parent goes out once', async () => {
  const driver = await createDriver(db, { name: 'Kwame' });
  const child = await db.createUser({ name: 'Kojo', age: 'minor' });
  await storeCode(child, '123456');
  await verify(child, '123456');
  const {
    rows: [plan],
  } = await db.as(
    'authenticated',
    driver.id,
    `insert into public.ride_plans (driver_id, vehicle_id, origin_name, origin_lat, origin_lng,
       destination_name, destination_lat, destination_lng, departure_time, weekdays,
       seats_offered, price_per_seat_pesewas, starts_on)
     values ($1, $2, 'Madina', 5.68, -0.16, 'Circle', 5.57, -0.21, '06:30',
       '{1,2,3,4,5}', 3, 1200, (now() at time zone 'Africa/Accra')::date + 8)
     returning id`,
    [driver.id, driver.vehicleId],
  );
  const {
    rows: [standing],
  } = await db.as(
    'authenticated',
    child,
    'select id from public.join_ride_plan($1, 1::smallint, null)',
    [plan.id],
  );
  const claim = () =>
    db
      .as('service_role', null, 'select * from public.claim_guardian_regular_notice($1, $2)', [
        child,
        standing.id,
      ])
      .then((r) => r.rows);
  const [row] = await claim();
  assert.equal(row.driver_name, 'Kwame');
  assert.deepEqual(row.weekdays, [1, 2, 3, 4, 5]);
  assert.deepEqual(await claim(), []);
  // After a failed SMS it can be claimed again.
  await db.as('service_role', null, `select public.release_guardian_notice('regular', $1)`, [
    standing.id,
  ]);
  assert.equal((await claim()).length, 1);
});

test('regular ride exact points also wait until 24 hours before', async () => {
  const driver = await createDriver(db);
  const rider = await db.createUser();
  const {
    rows: [plan],
  } = await db.as(
    'authenticated',
    driver.id,
    `insert into public.ride_plans (driver_id, vehicle_id, origin_name, origin_lat, origin_lng,
       destination_name, destination_lat, destination_lng, departure_time, weekdays,
       seats_offered, price_per_seat_pesewas, starts_on)
     values ($1, $2, 'Madina', 5.68, -0.16, 'Circle', 5.57, -0.21, '06:30',
       '{1,2,3,4,5,6,7}', 3, 1200, (now() at time zone 'Africa/Accra')::date + 5)
     returning id`,
    [driver.id, driver.vehicleId],
  );
  await db.as('authenticated', rider, 'select public.join_ride_plan($1, 1::smallint, null)', [
    plan.id,
  ]);
  await expectError(
    db.as('authenticated', rider, 'select * from public.get_plan_points($1)', [plan.id]),
    'SW007',
  );
  const own = await db.as('authenticated', driver.id, 'select * from public.get_plan_points($1)', [
    plan.id,
  ]);
  assert.equal(own.rows.length, 1);
});

test('the booking notice for a parent: only the child’s own booking, and only once', async () => {
  const driver = await createDriver(db, { name: 'Kwame' });
  const ride = await postRide(db, driver);
  const child = await db.createUser({ name: 'Kojo', age: 'minor' });
  await storeCode(child, '123456');
  await verify(child, '123456');
  const {
    rows: [{ id: bookingId }],
  } = await db.as(
    'authenticated',
    child,
    'select id from public.book_seat($1, 1::smallint, null)',
    [ride.id],
  );
  const notice = (riderId) =>
    db
      .as('service_role', null, 'select * from public.claim_guardian_booking_notice($1, $2)', [
        riderId,
        bookingId,
      ])
      .then((r) => r.rows);
  const [row] = await notice(child);
  assert.equal(row.guardian_phone, '+233241234567');
  assert.equal(row.driver_name, 'Kwame');
  assert.equal(row.car, 'Silver Toyota Corolla, GR 1234-21');
  // A second call sends nothing, so SMS cannot be repeated to the parent.
  assert.deepEqual(await notice(child), []);
  assert.deepEqual(await notice(await db.createUser()), []);
  await expectError(
    db.as('authenticated', child, 'select * from public.claim_guardian_booking_notice($1, $2)', [
      child,
      bookingId,
    ]),
    '42501',
  );
});

test('under-18s cannot be approved as drivers', async () => {
  const child = await db.createUser({ age: 'minor' });
  await expectError(db.admin('select private.approve_driver($1, true)', [child]), '22023');
});

test('reports: sent for yourself, about your own rides only, and private', async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  const stranger = await db.createUser();
  const send = (userId, rideId) =>
    db.as(
      'authenticated',
      userId,
      `insert into public.reports (ride_id, message) values ($1, 'Driver was rude') returning id`,
      [rideId],
    );
  await expectError(send(rider, ride.id), '42501');
  await book(rider, ride.id);
  await send(rider, ride.id);
  await send(stranger, null);

  const mine = await db.as('authenticated', rider, 'select message from public.reports');
  assert.deepEqual(mine.rows, [{ message: 'Driver was rude' }]);
  const driverSees = await db.as('authenticated', driver.id, 'select id from public.reports');
  assert.deepEqual(driverSees.rows, []);
  await expectError(db.as('anon', null, 'select id from public.reports'), '42501');
});

test('riders see the exact pickup point only from 24 hours before', async () => {
  const driver = await createDriver(db);
  const far = await postRide(db, driver, { inMinutes: 60 * 48 });
  const near = await postRide(db, driver, { inMinutes: 60 * 3 });
  const rider = await db.createUser();
  await book(rider, far.id);
  await book(rider, near.id);
  const points = (userId, rideId) =>
    db.as('authenticated', userId, 'select * from public.get_ride_points($1)', [rideId]);
  await expectError(points(rider, far.id), 'SW007');
  assert.equal((await points(rider, near.id)).rows.length, 1);
  // The driver always sees their own.
  assert.equal((await points(driver.id, far.id)).rows.length, 1);
  // Someone without a seat learns nothing, not even that the ride is far off.
  await expectError(points(await db.createUser(), far.id), 'P0002');
});
