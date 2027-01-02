// Stage 4: asking to drive, and regular rides getting their rides at once.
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

async function createPlan(driver, { weekdays = [1, 2, 3, 4, 5, 6, 7], startsIn = 1 } = {}) {
  const {
    rows: [plan],
  } = await db.as(
    'authenticated',
    driver.id,
    `insert into public.ride_plans (driver_id, vehicle_id, origin_name, origin_lat, origin_lng,
       destination_name, destination_lat, destination_lng, departure_time, weekdays,
       seats_offered, price_per_seat_pesewas, starts_on)
     values ($1, $2, $3, $4, $5, $6, $7, $8, '06:30', $9::smallint[], 3, 1200,
       (now() at time zone 'Africa/Accra')::date + $10::int)
     returning id`,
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
      startsIn,
    ],
  );
  return plan;
}

const setStatus = (driver, planId, status) =>
  db.as('authenticated', driver.id, 'update public.ride_plans set status = $2 where id = $1', [
    planId,
    status,
  ]);

const ridesOf = (planId) =>
  db
    .admin('select status, seats_booked from public.rides where plan_id = $1 order by departs_at', [
      planId,
    ])
    .then((r) => r.rows);

test('a user can ask to drive, once, and cannot approve themselves', async () => {
  const user = await db.createUser({ name: 'Kofi' });
  await db.as(
    'authenticated',
    user,
    `insert into public.driver_requests (user_id, usual_route) values ($1, 'Madina to Circle')`,
    [user],
  );
  const { rows } = await db.as(
    'authenticated',
    user,
    'select usual_route, status from public.driver_requests',
  );
  assert.deepEqual(rows, [{ usual_route: 'Madina to Circle', status: 'pending' }]);

  // A second request fails (one per person).
  await expectError(
    db.as(
      'authenticated',
      user,
      `insert into public.driver_requests (user_id, usual_route) values ($1, 'Again')`,
      [user],
    ),
    '23505',
  );
  // Setting the status, or approving in the profile, is refused.
  await expectError(
    db.as('authenticated', user, `update public.driver_requests set status = 'approved'`),
    '42501',
  );
  await expectError(
    db.as('authenticated', user, 'update public.profiles set is_driver_approved = true'),
    '42501',
  );
  await expectError(
    db.as('authenticated', user, 'select private.approve_driver($1, true)', [user]),
    '42501',
  );
});

test('nobody can send a request for someone else or read other requests', async () => {
  const user = await db.createUser();
  const other = await db.createUser();
  await expectError(
    db.as(
      'authenticated',
      user,
      `insert into public.driver_requests (user_id, usual_route) values ($1, 'Kasoa')`,
      [other],
    ),
    '42501',
  );
  await db.as(
    'authenticated',
    other,
    `insert into public.driver_requests (user_id, usual_route) values ($1, 'Kasoa')`,
    [other],
  );
  const { rows } = await db.as('authenticated', user, 'select * from public.driver_requests');
  assert.deepEqual(rows, []);
  await expectError(db.as('anon', null, 'select * from public.driver_requests'), '42501');
});

test('the team approves a driver, who can then add a car', async () => {
  const user = await db.createUser();
  await db.as(
    'authenticated',
    user,
    `insert into public.driver_requests (user_id, usual_route) values ($1, 'Tema to Osu')`,
    [user],
  );
  const addCar = () =>
    db.as(
      'authenticated',
      user,
      `insert into public.vehicles (owner_id, make, model, colour, plate, passenger_seats)
       values ($1, 'Toyota', 'Vitz', 'Blue', 'GT 555-22', 3)`,
      [user],
    );
  await expectError(addCar(), '42501');

  await db.admin('select private.approve_driver($1, true)', [user]);
  const { rows } = await db.admin(
    `select p.is_driver_approved, r.status
     from public.profiles p join public.driver_requests r on r.user_id = p.id
     where p.id = $1`,
    [user],
  );
  assert.deepEqual(rows, [{ is_driver_approved: true, status: 'approved' }]);
  await addCar();

  // Once decided, the person cannot edit the request.
  const edit = await db.as(
    'authenticated',
    user,
    `update public.driver_requests set usual_route = 'Changed' returning user_id`,
  );
  assert.equal(edit.rows.length, 0);
});

test('a new regular ride has bookable rides straight away', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(driver);
  const rides = await ridesOf(plan.id);
  // Starts tomorrow, so the 7 days from today give 6 rides.
  assert.equal(rides.length, 6);
  assert.ok(rides.every((r) => r.status === 'scheduled'));
});

test('a plan that starts later makes no rides yet', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(driver, { startsIn: 20 });
  assert.equal((await ridesOf(plan.id)).length, 0);
});

test('restarting a paused plan opens its rides again with regular riders seated', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(driver);
  const rider = await db.createUser();
  await db.as('authenticated', rider, 'select public.join_ride_plan($1, 1::smallint, null)', [
    plan.id,
  ]);

  await setStatus(driver, plan.id, 'paused');
  assert.ok((await ridesOf(plan.id)).every((r) => r.status === 'cancelled'));

  await setStatus(driver, plan.id, 'active');
  const rides = await ridesOf(plan.id);
  assert.equal(rides.length, 6);
  assert.ok(rides.every((r) => r.status === 'scheduled' && r.seats_booked === 1));
  const { rows } = await db.admin(
    `select count(*)::int as n from public.bookings where rider_id = $1 and status = 'confirmed'`,
    [rider],
  );
  assert.equal(rows[0].n, 6);
});

test('the daily job does not reopen rides a driver cancelled one by one', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(driver);
  const {
    rows: [first],
  } = await db.admin('select id from public.rides where plan_id = $1 order by departs_at limit 1', [
    plan.id,
  ]);
  await db.as('authenticated', driver.id, 'select public.cancel_ride($1)', [first.id]);
  await db.as('service_role', null, 'select public.materialise_ride_plans(7)');
  const rides = await ridesOf(plan.id);
  assert.equal(rides[0].status, 'cancelled');
});

test('restarting a plan keeps single days the driver cancelled, and uses the new seat count', async () => {
  const driver = await createDriver(db, { seats: 4 });
  const plan = await createPlan(driver);
  const {
    rows: [first],
  } = await db.admin('select id from public.rides where plan_id = $1 order by departs_at limit 1', [
    plan.id,
  ]);
  await db.as('authenticated', driver.id, 'select public.cancel_ride($1)', [first.id]);
  await setStatus(driver, plan.id, 'paused');
  await db.as(
    'authenticated',
    driver.id,
    'update public.ride_plans set seats_offered = 4 where id = $1',
    [plan.id],
  );
  await setStatus(driver, plan.id, 'active');
  const { rows } = await db.admin(
    'select status, seats_offered from public.rides where plan_id = $1 order by departs_at',
    [plan.id],
  );
  assert.equal(rows[0].status, 'cancelled');
  assert.ok(rows.slice(1).every((r) => r.status === 'scheduled' && r.seats_offered === 4));
});

test('removing a driver ends their plans, cancels coming rides and stops new ones', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(driver);
  const rider = await db.createUser();
  await db.as('authenticated', rider, 'select public.join_ride_plan($1, 1::smallint, null)', [
    plan.id,
  ]);
  await db.admin('select private.approve_driver($1, false)', [driver.id]);

  const { rows: plans } = await db.admin('select status from public.ride_plans where id = $1', [
    plan.id,
  ]);
  assert.equal(plans[0].status, 'ended');
  const { rows: open } = await db.admin(
    `select count(*)::int as n from public.rides where driver_id = $1 and status = 'scheduled'`,
    [driver.id],
  );
  assert.equal(open[0].n, 0);
  const { rows: seats } = await db.admin(
    `select count(*)::int as n from public.bookings where rider_id = $1 and status = 'confirmed'`,
    [rider],
  );
  assert.equal(seats[0].n, 0);
  // They cannot post new plans either.
  await expectError(createPlan(driver), '42501');
});

test('the daily job skips plans of drivers who are no longer approved', async () => {
  const driver = await createDriver(db);
  const plan = await createPlan(driver, { startsIn: 7 });
  await db.admin('update public.profiles set is_driver_approved = false where id = $1', [
    driver.id,
  ]);
  await db.as('service_role', null, 'select public.materialise_ride_plans(14)');
  assert.equal((await ridesOf(plan.id)).length, 0);
});
