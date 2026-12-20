-- SameWay stage 2, part 1 of 3: the tables.
--
-- This file creates the tables, their rules about what values are allowed,
-- and the automatic steps (triggers) that keep data consistent.
-- Who may read or change each table is set in part 2 (..._security.sql).
-- Booking a seat goes through the functions in part 3 (..._booking_functions.sql).
--
-- Times: every time is stored with its time zone (timestamptz). Regular rides
-- are planned in Accra local time (Africa/Accra, UTC+0, no summer time).
-- Money: prices are whole pesewas (100 pesewas = 1 cedi), never decimals.

-- Functions that the app must not call directly live in their own schema.
-- The Supabase API only exposes the "public" schema, so nothing here is
-- reachable from the app unless a public function or a policy uses it.
create schema if not exists private;
revoke all on schema private from public;

create type public.plan_status as enum ('active', 'paused', 'ended');
create type public.ride_status as enum ('scheduled', 'cancelled', 'completed');
create type public.booking_status as enum ('confirmed', 'cancelled_by_rider', 'cancelled_by_driver');

-- True when an array of weekdays holds only 1 (Monday) to 7 (Sunday), with no
-- blanks and no repeats.
create function private.is_valid_weekdays(p_days smallint[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_days is not null
    and cardinality(p_days) between 1 and 7
    and array_position(p_days, null) is null
    and p_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
    and cardinality(p_days) = (select count(distinct d) from unnest(p_days) as d);
$$;

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

-- One row per person who signs up. The phone number stays in Supabase's own
-- auth.users table and is never copied here, so other users cannot see it.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  -- Set by the SameWay team after checking a driver's licence. Users can
  -- never change this themselves (see part 2).
  is_driver_approved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function private.set_updated_at();

-- Make a profile row as soon as someone signs up.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Cars
-- ---------------------------------------------------------------------------

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  make text not null check (char_length(make) between 1 and 40),
  model text not null check (char_length(model) between 1 and 40),
  colour text not null check (char_length(colour) between 1 and 30),
  -- Ghana plates look like "GR 1234-21". Capitals, digits, spaces and dashes.
  plate text not null check (plate ~ '^[A-Z0-9][A-Z0-9 -]{1,14}$'),
  -- Seats for riders, not counting the driver.
  passenger_seats smallint not null check (passenger_seats between 1 and 8),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Lets rides and plans check that the car belongs to the driver.
  unique (id, owner_id)
);

create index vehicles_owner_id_idx on public.vehicles (owner_id);

create trigger vehicles_set_updated_at
before update on public.vehicles
for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Regular rides (a driver's repeating commute, for example
-- "Madina to Accra Central, Monday to Friday, 06:30")
-- ---------------------------------------------------------------------------

create table public.ride_plans (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles (id) on delete cascade,
  vehicle_id uuid not null,
  origin_name text not null check (char_length(origin_name) between 2 and 100),
  origin_lat numeric(8, 6) not null check (origin_lat between -90 and 90),
  origin_lng numeric(9, 6) not null check (origin_lng between -180 and 180),
  destination_name text not null check (char_length(destination_name) between 2 and 100),
  destination_lat numeric(8, 6) not null check (destination_lat between -90 and 90),
  destination_lng numeric(9, 6) not null check (destination_lng between -180 and 180),
  -- Rounded to about 1 km. Anyone signed in can read these; the exact points
  -- above are only for the driver and their booked riders (see part 2).
  origin_area_lat numeric(5, 2) generated always as (round(origin_lat, 2)) stored,
  origin_area_lng numeric(5, 2) generated always as (round(origin_lng, 2)) stored,
  destination_area_lat numeric(5, 2) generated always as (round(destination_lat, 2)) stored,
  destination_area_lng numeric(5, 2) generated always as (round(destination_lng, 2)) stored,
  -- Accra local time.
  departure_time time not null,
  -- 1 = Monday ... 7 = Sunday.
  weekdays smallint[] not null check (private.is_valid_weekdays(weekdays)),
  seats_offered smallint not null check (seats_offered between 1 and 8),
  price_per_seat_pesewas integer not null check (price_per_seat_pesewas between 0 and 100000),
  starts_on date not null default ((now() at time zone 'Africa/Accra')::date),
  ends_on date check (ends_on is null or ends_on >= starts_on),
  status public.plan_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The car must belong to the driver.
  foreign key (vehicle_id, driver_id) references public.vehicles (id, owner_id)
);

create index ride_plans_driver_id_idx on public.ride_plans (driver_id);
create index ride_plans_active_idx on public.ride_plans (departure_time) where status = 'active';

create trigger ride_plans_set_updated_at
before update on public.ride_plans
for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Rides (one trip on one day). A ride is either posted once by a driver, or
-- made automatically from a regular ride plan (see part 3).
-- ---------------------------------------------------------------------------

create table public.rides (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles (id) on delete cascade,
  vehicle_id uuid not null,
  plan_id uuid references public.ride_plans (id) on delete set null,
  origin_name text not null check (char_length(origin_name) between 2 and 100),
  origin_lat numeric(8, 6) not null check (origin_lat between -90 and 90),
  origin_lng numeric(9, 6) not null check (origin_lng between -180 and 180),
  destination_name text not null check (char_length(destination_name) between 2 and 100),
  destination_lat numeric(8, 6) not null check (destination_lat between -90 and 90),
  destination_lng numeric(9, 6) not null check (destination_lng between -180 and 180),
  -- Rounded to about 1 km. Anyone signed in can read these; the exact points
  -- above are only for the driver and their booked riders (see part 2).
  origin_area_lat numeric(5, 2) generated always as (round(origin_lat, 2)) stored,
  origin_area_lng numeric(5, 2) generated always as (round(origin_lng, 2)) stored,
  destination_area_lat numeric(5, 2) generated always as (round(destination_lat, 2)) stored,
  destination_area_lng numeric(5, 2) generated always as (round(destination_lng, 2)) stored,
  departs_at timestamptz not null,
  seats_offered smallint not null check (seats_offered between 1 and 8),
  -- Kept up to date by a trigger on bookings. Nobody writes it directly.
  seats_booked smallint not null default 0,
  price_per_seat_pesewas integer not null check (price_per_seat_pesewas between 0 and 100000),
  status public.ride_status not null default 'scheduled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (vehicle_id, driver_id) references public.vehicles (id, owner_id),
  -- The database itself refuses to sell more seats than the car has.
  constraint rides_seats_within_offer check (seats_booked between 0 and seats_offered),
  -- A plan makes at most one ride per departure time. This makes the daily
  -- job that creates rides safe to run twice.
  constraint rides_one_per_plan_departure unique (plan_id, departs_at)
);

create index rides_open_departs_at_idx on public.rides (departs_at) where status = 'scheduled';
create index rides_driver_id_idx on public.rides (driver_id);

create trigger rides_set_updated_at
before update on public.rides
for each row execute function private.set_updated_at();

-- Seats offered on a plan or ride cannot be more than the car has.
create function private.check_seats_fit_vehicle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seats smallint;
begin
  select passenger_seats into v_seats from public.vehicles where id = new.vehicle_id;
  -- The message does not say the car's seat count: this trigger runs before
  -- the check that the car is the driver's own.
  if new.seats_offered > v_seats then
    raise exception 'More seats offered than this car has'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger ride_plans_seats_fit_vehicle
before insert or update of seats_offered, vehicle_id on public.ride_plans
for each row execute function private.check_seats_fit_vehicle();

create trigger rides_seats_fit_vehicle
before insert or update of seats_offered, vehicle_id on public.rides
for each row execute function private.check_seats_fit_vehicle();

-- A car's seats cannot be cut below what its open rides and plans offer.
create function private.check_vehicle_seats_cover_offers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_needed smallint;
begin
  select greatest(
    (select max(seats_offered) from public.rides
     where vehicle_id = new.id and status = 'scheduled' and departs_at > now()),
    (select max(seats_offered) from public.ride_plans
     where vehicle_id = new.id and status <> 'ended')
  ) into v_needed;
  if new.passenger_seats < v_needed then
    raise exception 'Rides or regular rides offer % seats in this car', v_needed
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger vehicles_seats_cover_offers
before update of passenger_seats on public.vehicles
for each row execute function private.check_vehicle_seats_cover_offers();

-- ---------------------------------------------------------------------------
-- Standing bookings (a rider's regular seat on a ride plan, for example a
-- student who rides with the same driver to school every weekday)
-- ---------------------------------------------------------------------------

create table public.standing_bookings (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.ride_plans (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  seats smallint not null check (seats between 1 and 4),
  -- The days this rider travels. Always some or all of the plan's days.
  weekdays smallint[] not null check (private.is_valid_weekdays(weekdays)),
  status public.plan_status not null default 'active'
    check (status in ('active', 'ended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A rider has at most one open standing booking per plan.
create unique index standing_bookings_one_open_per_rider
  on public.standing_bookings (plan_id, rider_id)
  where status = 'active';
create index standing_bookings_rider_id_idx on public.standing_bookings (rider_id);

create trigger standing_bookings_set_updated_at
before update on public.standing_bookings
for each row execute function private.set_updated_at();

-- Rules for changing a regular ride, checked whenever a driver edits one:
--   - an ended plan stays ended;
--   - seats cannot drop below what regular riders already hold on any day.
create function private.check_plan_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_needed integer;
begin
  if old.status = 'ended' and new.status <> 'ended' then
    raise exception 'An ended regular ride cannot be restarted. Make a new one.'
      using errcode = 'check_violation';
  end if;

  select max(day_total) into v_needed
  from (
    select sum(s.seats) as day_total
    from public.standing_bookings s
    cross join lateral unnest(s.weekdays) as d
    where s.plan_id = new.id and s.status = 'active'
    group by d
  ) as totals;
  if new.seats_offered < v_needed then
    raise exception 'Regular riders already hold % seats on this ride', v_needed
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger ride_plans_check_changes
before update on public.ride_plans
for each row execute function private.check_plan_changes();

-- When a driver pauses or ends a regular ride, its rides that have not left
-- yet are cancelled, so no rider waits for a car that is not coming. Ending
-- it also ends every rider's regular seat.
create function private.apply_plan_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = old.status then
    return null;
  end if;

  if new.status in ('paused', 'ended') then
    update public.bookings b
    set status = 'cancelled_by_driver', cancelled_at = now()
    from public.rides r
    where b.ride_id = r.id
      and r.plan_id = new.id
      and r.status = 'scheduled'
      and r.departs_at > now()
      and b.status = 'confirmed';

    update public.rides
    set status = 'cancelled'
    where plan_id = new.id and status = 'scheduled' and departs_at > now();
  end if;

  if new.status = 'ended' then
    update public.standing_bookings
    set status = 'ended'
    where plan_id = new.id and status = 'active';
  end if;

  return null;
end;
$$;

create trigger ride_plans_apply_status_change
after update of status on public.ride_plans
for each row execute function private.apply_plan_status_change();

-- ---------------------------------------------------------------------------
-- Bookings (seats on one ride)
-- ---------------------------------------------------------------------------

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  -- Set when the booking was made from a standing booking.
  standing_booking_id uuid references public.standing_bookings (id) on delete set null,
  seats smallint not null check (seats between 1 and 4),
  status public.booking_status not null default 'confirmed',
  -- A random id the phone makes for each "Book" press. If the phone sends the
  -- same request twice on a weak connection, the rider still gets one booking.
  client_request_id uuid,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  constraint bookings_cancelled_at_matches_status
    check ((status = 'confirmed') = (cancelled_at is null)),
  constraint bookings_one_per_client_request unique (rider_id, client_request_id)
);

-- A rider has at most one confirmed booking per ride.
create unique index bookings_one_confirmed_per_rider
  on public.bookings (ride_id, rider_id)
  where status = 'confirmed';
create index bookings_rider_id_idx on public.bookings (rider_id);
create index bookings_standing_booking_id_idx on public.bookings (standing_booking_id);

-- Keep rides.seats_booked equal to the seats in confirmed bookings. Because
-- of the rides_seats_within_offer rule, a booking that would overfill a car
-- fails here even if some future code forgets to check.
create function private.sync_seats_booked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.status = 'confirmed' then
    update public.rides set seats_booked = seats_booked - old.seats where id = old.ride_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.status = 'confirmed' then
    update public.rides set seats_booked = seats_booked + new.seats where id = new.ride_id;
  end if;
  return null;
end;
$$;

create trigger bookings_sync_seats_booked
after insert or delete or update of status, seats, ride_id on public.bookings
for each row execute function private.sync_seats_booked();
