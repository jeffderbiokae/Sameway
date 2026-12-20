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

test('signing up makes an empty profile', async () => {
  const id = randomUUID();
  await db.admin('insert into auth.users (id) values ($1)', [id]);
  const { rows } = await db.as('authenticated', id, 'select * from public.profiles');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, id);
  assert.equal(rows[0].display_name, '');
  assert.equal(rows[0].is_driver_approved, false);
});

test('a user can change their own name', async () => {
  const id = await db.createUser();
  const { rowCount } = await db.as(
    'authenticated',
    id,
    `update public.profiles set display_name = 'Ama' where id = $1`,
    [id],
  );
  assert.equal(rowCount, 1);
});

test('a user cannot approve themselves as a driver', async () => {
  const id = await db.createUser();
  await expectError(
    db.as(
      'authenticated',
      id,
      'update public.profiles set is_driver_approved = true where id = $1',
      [id],
    ),
    '42501',
  );
});

test("a user cannot change someone else's name", async () => {
  const me = await db.createUser();
  const other = await db.createUser({ name: 'Kofi' });
  const { rowCount } = await db.as(
    'authenticated',
    me,
    `update public.profiles set display_name = 'Hacked' where id = $1`,
    [other],
  );
  assert.equal(rowCount, 0);
  const { rows } = await db.admin('select display_name from public.profiles where id = $1', [
    other,
  ]);
  assert.equal(rows[0].display_name, 'Kofi');
});

test('riders cannot see each other', async () => {
  const a = await db.createUser({ name: 'Rider A' });
  const b = await db.createUser({ name: 'Rider B' });
  const { rows } = await db.as('authenticated', a, 'select id from public.profiles where id = $1', [
    b,
  ]);
  assert.equal(rows.length, 0);
});

test('anyone signed in can see a driver who is offering a ride', async () => {
  const driver = await createDriver(db);
  await postRide(db, driver);
  const rider = await db.createUser();
  const { rows } = await db.as(
    'authenticated',
    rider,
    'select display_name from public.profiles where id = $1',
    [driver.id],
  );
  assert.equal(rows.length, 1);
});

test('only approved drivers can add a car', async () => {
  const id = await db.createUser();
  await expectError(
    db.as(
      'authenticated',
      id,
      `insert into public.vehicles (owner_id, make, model, colour, plate, passenger_seats)
       values ($1, 'Toyota', 'Vitz', 'Red', 'GR 1-21', 3)`,
      [id],
    ),
    '42501',
  );
});

test("a driver cannot add a car in someone else's name", async () => {
  const driver = await createDriver(db);
  const other = await db.createUser();
  await expectError(
    db.as(
      'authenticated',
      driver.id,
      `insert into public.vehicles (owner_id, make, model, colour, plate, passenger_seats)
       values ($1, 'Toyota', 'Vitz', 'Red', 'GR 1-21', 3)`,
      [other],
    ),
    '42501',
  );
});

test('car details are checked', async () => {
  const driver = await createDriver(db);
  await expectError(
    db.as(
      'authenticated',
      driver.id,
      `insert into public.vehicles (owner_id, make, model, colour, plate, passenger_seats)
       values ($1, 'Toyota', 'Vitz', 'Red', 'gr 1-21', 3)`,
      [driver.id],
    ),
    '23514',
  );
  await expectError(
    db.as(
      'authenticated',
      driver.id,
      `insert into public.vehicles (owner_id, make, model, colour, plate, passenger_seats)
       values ($1, 'Toyota', 'Vitz', 'Red', 'GR 1-21', 12)`,
      [driver.id],
    ),
    '23514',
  );
});

test("other users cannot see a driver's car until they book it", async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  const before_ = await db.as(
    'authenticated',
    rider,
    'select * from public.vehicles where id = $1',
    [driver.vehicleId],
  );
  assert.equal(before_.rows.length, 0);
  await db.as('authenticated', rider, 'select public.book_seat($1, 1::smallint, null)', [ride.id]);
  const after_ = await db.as(
    'authenticated',
    rider,
    'select * from public.vehicles where id = $1',
    [driver.vehicleId],
  );
  assert.equal(after_.rows.length, 1);
});

test("a driver cannot post a ride using another driver's car", async () => {
  const a = await createDriver(db);
  const b = await createDriver(db);
  await expectError(
    db.as(
      'authenticated',
      a.id,
      `insert into public.rides (driver_id, vehicle_id, origin_name, origin_lat, origin_lng,
         destination_name, destination_lat, destination_lng, departs_at, seats_offered,
         price_per_seat_pesewas)
       values ($1, $2, 'Madina', 5.68, -0.16, 'Osu', 5.55, -0.18, now() + interval '1 hour', 2, 1000)`,
      [a.id, b.vehicleId],
    ),
    '23503',
  );
});

test("deleting an account removes all of that person's data", async () => {
  const driver = await createDriver(db);
  const ride = await postRide(db, driver);
  const rider = await db.createUser();
  await db.as('authenticated', rider, 'select public.book_seat($1, 1::smallint, null)', [ride.id]);

  // The rider leaves: their booking goes and the seat is free again.
  await db.admin('delete from auth.users where id = $1', [rider]);
  const { rows } = await db.admin('select seats_booked from public.rides where id = $1', [ride.id]);
  assert.equal(rows[0].seats_booked, 0);

  // The driver leaves: their car and rides go too.
  await db.admin('delete from auth.users where id = $1', [driver.id]);
  const left = await db.admin(
    `select (select count(*) from public.vehicles where owner_id = $1)::int as cars,
            (select count(*) from public.rides where driver_id = $1)::int as rides,
            (select count(*) from public.profiles where id = $1)::int as profiles`,
    [driver.id],
  );
  assert.deepEqual(left.rows[0], { cars: 0, rides: 0, profiles: 0 });
});
