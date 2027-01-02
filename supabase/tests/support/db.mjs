// Test helpers: make a fresh, empty database, apply the migrations, and run
// queries as a particular user, the same way the Supabase API would.
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../migrations');

// Where the test PostgreSQL server is. Override with DATABASE_URL.
const ADMIN_URL =
  process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';

// Set OLD_DEFAULT_GRANTS=1 to copy older Supabase projects, which grant
// everything on new tables by default.
const OLD_DEFAULT_GRANTS = process.env.OLD_DEFAULT_GRANTS === '1';

const ROLES = new Set(['anon', 'authenticated', 'service_role']);

async function readSql(file) {
  return readFile(file, 'utf8');
}

/**
 * Create a new database with the Supabase stand-in and all migrations.
 * Returns helpers bound to it. Call close() when done.
 */
export async function createTestDatabase() {
  const dbName = `sameway_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    // Roles are shared by the whole server, and test files run at the same
    // time, so only one may create them at once. Advisory locks only cover
    // one database, so this runs in the admin database every file shares.
    await admin.query('select pg_advisory_lock(7310)');
    await admin.query(await readSql(path.join(here, 'roles.sql')));
    await admin.query('select pg_advisory_unlock(7310)');
    await admin.query(`create database ${dbName}`);
  } finally {
    await admin.end();
  }

  const url = new URL(ADMIN_URL);
  url.pathname = `/${dbName}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 10 });

  await pool.query(await readSql(path.join(here, 'supabase-stub.sql')));
  if (OLD_DEFAULT_GRANTS) {
    await pool.query(await readSql(path.join(here, 'old-default-grants.sql')));
  }
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    try {
      await pool.query(await readSql(path.join(migrationsDir, file)));
    } catch (error) {
      error.message = `Migration ${file} failed: ${error.message}`;
      throw error;
    }
  }

  /** Run SQL as the database owner (like running a migration). */
  const admin_ = (sql, params) => pool.query(sql, params);

  /**
   * Start a transaction acting as `role` (and as user `userId` if given).
   * Returns the client; the caller must commit/rollback and release it.
   */
  async function begin(role, userId) {
    if (!ROLES.has(role)) throw new Error(`Unknown role ${role}`);
    const client = await pool.connect();
    await client.query('begin');
    await client.query(`set local role ${role}`);
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify(userId ? { sub: userId, role } : { role }),
    ]);
    return client;
  }

  /** Run one statement as `role` / `userId`, in its own transaction. */
  async function as(role, userId, sql, params) {
    const client = await begin(role, userId);
    try {
      const result = await client.query(sql, params);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  /** Make a signed-up user. Returns their id. */
  async function createUser({ name = '', driver = false, age = 'adult' } = {}) {
    const id = randomUUID();
    await pool.query('insert into auth.users (id) values ($1)', [id]);
    // age: 'adult', 'minor' or null (not answered yet). The column only
    // exists from the stage 7 migration on.
    const hasAge = await pool.query(
      `select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'profiles' and column_name = 'age_group'`,
    );
    await pool.query(
      'update public.profiles set display_name = $2, is_driver_approved = $3 where id = $1',
      [id, name, driver],
    );
    if (hasAge.rows.length) {
      await pool.query('update public.profiles set age_group = $2 where id = $1', [id, age]);
    }
    return id;
  }

  async function close() {
    await pool.end();
    const cleanup = new pg.Client({ connectionString: ADMIN_URL });
    await cleanup.connect();
    await cleanup.query(`drop database if exists ${dbName} with (force)`);
    await cleanup.end();
  }

  return { admin: admin_, as, begin, createUser, close, pool };
}

/** A user with an approved driver profile, a car, and helpers to post rides. */
export async function createDriver(db, { seats = 3, name = 'Driver' } = {}) {
  const id = await db.createUser({ name, driver: true });
  const {
    rows: [vehicle],
  } = await db.as(
    'authenticated',
    id,
    `insert into public.vehicles (owner_id, make, model, colour, plate, passenger_seats)
     values ($1, 'Toyota', 'Corolla', 'Silver', 'GR 1234-21', $2) returning *`,
    [id, seats],
  );
  return { id, vehicleId: vehicle.id };
}

export const ROUTE = {
  origin_name: 'Madina',
  origin_lat: 5.6837,
  origin_lng: -0.1657,
  destination_name: 'Accra Central',
  destination_lat: 5.5502,
  destination_lng: -0.2174,
};

/** Post a one-off ride as the driver. `inMinutes` from now. */
export async function postRide(db, driver, { inMinutes = 120, seats = 3, price = 1500 } = {}) {
  const {
    rows: [ride],
  } = await db.as(
    'authenticated',
    driver.id,
    `insert into public.rides (driver_id, vehicle_id, origin_name, origin_lat, origin_lng,
       destination_name, destination_lat, destination_lng, departs_at, seats_offered,
       price_per_seat_pesewas)
     values ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(mins => $9), $10, $11)
     returning id, departs_at, seats_offered, seats_booked`,
    [
      driver.id,
      driver.vehicleId,
      ROUTE.origin_name,
      ROUTE.origin_lat,
      ROUTE.origin_lng,
      ROUTE.destination_name,
      ROUTE.destination_lat,
      ROUTE.destination_lng,
      inMinutes,
      seats,
      price,
    ],
  );
  return ride;
}

/** Expect a promise to fail with a given SQLSTATE code. */
export async function expectError(promise, code) {
  try {
    await promise;
  } catch (error) {
    if (error.code !== code) {
      throw new Error(`Expected error ${code} but got ${error.code}: ${error.message}`);
    }
    return error;
  }
  throw new Error(`Expected error ${code} but the query succeeded`);
}
