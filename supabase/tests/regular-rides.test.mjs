// Regular rides: a driver's repeating commute, and riders who take the same
// seat on it every week (for example students going to school).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createDriver, createTestDatabase, expectError, ROUTE } from './support/db.mjs';

let db;
before(async () => {
  db = await createTestDatabase();
});
after(async () => {
  await db?.close();
});

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

// ISO weekday (1 = Monday) of the date `offset` days from today, in Accra
// (Accra time is the same as UTC).
function isoWeekday(offset) {
  const day = new Date(Date.now() + offset * 86400000).getUTCDay();
  return day === 0 ? 7 : day;
}

async function createPlan(db_, driver, { seats = 3, weekdays = ALL_DAYS } = {}) {
  const {
    rows: [plan],
  } = await db_.as(
    'authenticated',
    driver.id,
    `insert into public.ride_plans (driver_id, vehicle_id, origin_name, origin_lat, origin_lng,
       destination_name, destination_lat, destination_lng, departure_time, weekdays,
       seats_offered, price_per_seat_pesewas, starts_on)
     values ($1, $2, $3, $4, $5, $6, $7, $8, '06:30', $9::smallint[], $10, 1200,
       (now() at time zone 'Africa/Accra')::date + 1)
     returning id, weekdays, seats_offered, status`,
    [
      driver.id,
      driver.vehicleId,
      ROUTE.origin_name,
      ROUTE.origin_lat,
      ROUTE.origin_lng,
      ROUTE.destination_name,
      ROUTE.destination_lat,
      ROUTE.destination_lng,
      weekdays,
      seats,
    ],
  );
  return plan;
}

const join = (userId, planId, seats = 1, weekdays = null) =>
  db
    .as(
      'authenticated',
      userId,
      'select * from public.join_ride_plan($1, $2::smallint, $3::smallint[])',
      [planId, seats, weekdays],
    )
    .then((r) => r.rows[0]);

const materialise = (days) =>
  db
    .as('service_role', null, 'select public.materialise_ride_plans($1) as n', [days])
    .then((r) => r.rows[0].n);

const ridesOf = (planId) =>
  db
    .admin('select * from public.rides where plan_id = $1 order by departs_at', [planId])
    .then((r) => r.rows);

test('only approved drivers can make a regular ride', async () => {
  const notDriver = await db.createUser();
  const driver = await createDriver(db);
  await expectError(createPlan(db, { id: notDriver, vehicleId: driver.vehicleId }), '42501');
});

test('weekdays must be 1 to 7 with no repeats', async () => {
  const driver = await createDriver(db);
  await expectError(createPlan(db, driver, { weekdays: [0] }), '23514');
  await expectError(createPlan(db, driver, { weekdays: [1, 1] }), '23514');
  await expectError(createPlan(db, driver, { weekdays: [] }), '23514');
});

test('the daily job makes one ride per day and is safe to run twice', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  // Plan starts tomorrow. Making the plan already made its rides for the
  // 7 days from today (tomorrow and the 5 days after), so the job adds none.
  assert.equal(await materialise(7), 0);
  assert.equal(await materialise(7), 0);
  const rides = await ridesOf(plan.id);
  assert.equal(rides.length, 6);
  for (const ride of rides) {
    assert.equal(ride.status, 'scheduled');
    assert.equal(ride.seats_offered, 3);
    assert.equal(ride.price_per_seat_pesewas, 1200);
    // 06:30 in Accra is 06:30 UTC.
    assert.equal(ride.departs_at.getUTCHours(), 6);
    assert.equal(ride.departs_at.getUTCMinutes(), 30);
  }
});

test('signed-in users cannot run the daily job', async () => {
  const user = await db.createUser();
  await expectError(
    db.as('authenticated', user, 'select public.materialise_ride_plans(7)'),
    '42501',
  );
});

test('a regular rider gets a seat on each new ride, only on their days', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  const rider = await db.createUser();
  const tomorrow = isoWeekday(1);
  const standing = await join(rider, plan.id, 1, [tomorrow]);
  assert.deepEqual(standing.weekdays, [tomorrow]);

  await materialise(3);
  const rides = await ridesOf(plan.id);
  const { rows: bookings } = await db.as(
    'authenticated',
    rider,
    'select b.ride_id, b.standing_booking_id from public.bookings b where b.status = $1',
    ['confirmed'],
  );
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].ride_id, rides[0].id);
  assert.equal(bookings[0].standing_booking_id, standing.id);
  assert.equal(rides[0].seats_booked, 1);
  assert.equal(rides[1].seats_booked, 0);
});

test('joining after rides exist books those rides straight away', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  await materialise(3);
  const rider = await db.createUser();
  await join(rider, plan.id);
  const rides = await ridesOf(plan.id);
  assert.deepEqual(
    rides.map((r) => r.seats_booked),
    [1, 1, 1, 1, 1, 1],
  );
});

test('regular seats cannot add up to more than the plan offers on any day', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver, { seats: 2 });
  await join(await db.createUser(), plan.id, 2, [1, 2]);
  await expectError(join(await db.createUser(), plan.id, 1, [2, 3]), 'SW002');
  // A day nobody has taken still has room.
  await join(await db.createUser(), plan.id, 2, [3]);
});

test('a rider cannot join twice, join their own plan, or pick days the plan does not run', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver, { weekdays: [1, 2, 3, 4, 5] });
  const rider = await db.createUser();
  await join(rider, plan.id, 1, [1]);
  await expectError(join(rider, plan.id, 1, [2]), 'SW003');
  await expectError(join(driver.id, plan.id), 'SW004');
  await expectError(join(await db.createUser(), plan.id, 1, [6]), '22023');
});

test('a paused plan takes no new riders and makes no rides', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  await db.as(
    'authenticated',
    driver.id,
    `update public.ride_plans set status = 'paused' where id = $1`,
    [plan.id],
  );
  await expectError(join(await db.createUser(), plan.id), 'SW001');
  await materialise(7);
  const rides = await ridesOf(plan.id);
  assert.equal(rides.filter((r) => r.status === 'scheduled').length, 0);
});

test('leaving a regular ride cancels the coming seats and frees them', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  await materialise(3);
  const rider = await db.createUser();
  const standing = await join(rider, plan.id);
  const {
    rows: [left],
  } = await db.as('authenticated', rider, 'select * from public.leave_ride_plan($1)', [
    standing.id,
  ]);
  assert.equal(left.status, 'ended');
  const rides = await ridesOf(plan.id);
  assert.deepEqual(
    rides.map((r) => r.seats_booked),
    [0, 0, 0, 0, 0, 0],
  );
  // Someone else cannot end it.
  const standing2 = await join(await db.createUser(), plan.id);
  await expectError(
    db.as('authenticated', rider, 'select public.leave_ride_plan($1)', [standing2.id]),
    'P0002',
  );
});

test('only the rider and the plan driver can see a standing booking', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  const rider = await db.createUser();
  const standing = await join(rider, plan.id);
  const query = 'select id from public.standing_bookings where id = $1';
  assert.equal((await db.as('authenticated', rider, query, [standing.id])).rows.length, 1);
  assert.equal((await db.as('authenticated', driver.id, query, [standing.id])).rows.length, 1);
  assert.equal(
    (await db.as('authenticated', await db.createUser(), query, [standing.id])).rows.length,
    0,
  );
});

test('drivers cannot change the route or price of a plan after making it', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  await expectError(
    db.as(
      'authenticated',
      driver.id,
      'update public.ride_plans set price_per_seat_pesewas = 9000 where id = $1',
      [plan.id],
    ),
    '42501',
  );
});

test('joining fails, and books nothing, if a ride already made is full', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver, { seats: 2 });
  await materialise(3);
  const [firstRide] = await ridesOf(plan.id);
  await db.as(
    'authenticated',
    await db.createUser(),
    'select public.book_seat($1, 2::smallint, null)',
    [firstRide.id],
  );
  const rider = await db.createUser();
  await expectError(join(rider, plan.id), 'SW002');
  const { rows } = await db.admin(
    `select (select count(*) from public.standing_bookings where rider_id = $1)::int as standing,
            (select count(*) from public.bookings where rider_id = $1)::int as bookings`,
    [rider],
  );
  assert.deepEqual(rows[0], { standing: 0, bookings: 0 });
});

test('a driver cannot cut plan seats below what regular riders hold', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver, { seats: 3 });
  await join(await db.createUser(), plan.id, 2);
  await expectError(
    db.as(
      'authenticated',
      driver.id,
      'update public.ride_plans set seats_offered = 1 where id = $1',
      [plan.id],
    ),
    '23514',
  );
});

test('a driver cannot cut car seats below what rides and plans offer', async () => {
  const driver = await createDriver(db, { seats: 4 });
  await createPlan(db, driver, { seats: 4 });
  await expectError(
    db.as(
      'authenticated',
      driver.id,
      'update public.vehicles set passenger_seats = 2 where id = $1',
      [driver.vehicleId],
    ),
    '23514',
  );
});

test('pausing a plan cancels its coming rides and their seats', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  await materialise(3);
  const rider = await db.createUser();
  const standing = await join(rider, plan.id);
  await db.as(
    'authenticated',
    driver.id,
    `update public.ride_plans set status = 'paused' where id = $1`,
    [plan.id],
  );
  const rides = await ridesOf(plan.id);
  assert.deepEqual(
    rides.map((r) => [r.status, r.seats_booked]),
    Array.from({ length: 6 }, () => ['cancelled', 0]),
  );
  // The rider keeps their regular seat for when the plan starts again.
  const { rows } = await db.admin('select status from public.standing_bookings where id = $1', [
    standing.id,
  ]);
  assert.equal(rows[0].status, 'active');
});

test('ending a plan ends every regular seat, and it cannot be restarted', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  const standing = await join(await db.createUser(), plan.id);
  await db.as(
    'authenticated',
    driver.id,
    `update public.ride_plans set status = 'ended' where id = $1`,
    [plan.id],
  );
  const { rows } = await db.admin('select status from public.standing_bookings where id = $1', [
    standing.id,
  ]);
  assert.equal(rows[0].status, 'ended');
  await expectError(
    db.as(
      'authenticated',
      driver.id,
      `update public.ride_plans set status = 'active' where id = $1`,
      [plan.id],
    ),
    '23514',
  );
});

test('exact start and end points are only for the driver and riders with a seat', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(db, driver);
  const stranger = await db.createUser();
  const rider = await db.createUser();

  // Rounded points are open to anyone signed in; exact ones are not.
  const { rows } = await db.as(
    'authenticated',
    stranger,
    'select origin_area_lat, origin_area_lng from public.ride_plans where id = $1',
    [plan.id],
  );
  assert.deepEqual(rows, [{ origin_area_lat: '5.68', origin_area_lng: '-0.17' }]);
  await expectError(
    db.as('authenticated', stranger, 'select origin_lat from public.ride_plans where id = $1', [
      plan.id,
    ]),
    '42501',
  );
  await expectError(
    db.as('authenticated', stranger, 'select * from public.get_plan_points($1)', [plan.id]),
    'P0002',
  );

  await join(rider, plan.id);
  // Riders get exact points from 24 hours before one of their rides
  // (stage 7), so move the first ride close, whatever the time of day.
  await db.admin(
    `update public.rides set departs_at = now() + interval '2 hours'
     where id = (select id from public.rides where plan_id = $1 order by departs_at limit 1)`,
    [plan.id],
  );
  const points = await db.as('authenticated', rider, 'select * from public.get_plan_points($1)', [
    plan.id,
  ]);
  assert.equal(points.rows[0].origin_lat, '5.683700');

  await materialise(3);
  const [ride] = await ridesOf(plan.id);
  // Riders get exact points from 24 hours before a ride (stage 7), so move
  // this one close, whatever time of day the test runs.
  await db.admin(`update public.rides set departs_at = now() + interval '2 hours' where id = $1`, [
    ride.id,
  ]);
  const ridePoints = await db.as(
    'authenticated',
    rider,
    'select * from public.get_ride_points($1)',
    [ride.id],
  );
  assert.equal(ridePoints.rows[0].destination_lng, '-0.217400');
  await expectError(
    db.as('authenticated', stranger, 'select * from public.get_ride_points($1)', [ride.id]),
    'P0002',
  );
  await expectError(
    db.as('authenticated', stranger, 'select origin_lat from public.rides where id = $1', [
      ride.id,
    ]),
    '42501',
  );
});
