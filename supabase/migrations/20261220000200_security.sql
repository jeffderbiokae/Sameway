-- SameWay stage 2, part 2 of 3: who may read and change what.
--
-- Two layers protect every table:
--   1. Grants say which kinds of action a role may try at all
--      (for example "signed-in users may update only display_name").
--   2. Row-level security policies say which rows that action may touch
--      (for example "only your own profile").
--
-- Roles: "anon" is anyone using the app's public key without signing in.
-- "authenticated" is a signed-in user. "service_role" is SameWay's own
-- server code and the Supabase dashboard; it skips row-level security and
-- its key must never be put in the app.
--
-- Rule of thumb in this file: start from nothing, then allow only what the
-- app needs. Older Supabase projects grant everything by default, so each
-- table first has all access removed.

-- ---------------------------------------------------------------------------
-- Start from nothing
-- ---------------------------------------------------------------------------

revoke all on table
  public.profiles, public.vehicles, public.ride_plans, public.rides,
  public.standing_bookings, public.bookings
from public, anon, authenticated;

grant select, insert, update, delete on table
  public.profiles, public.vehicles, public.ride_plans, public.rides,
  public.standing_bookings, public.bookings
to service_role;

alter table public.profiles enable row level security;
alter table public.vehicles enable row level security;
alter table public.ride_plans enable row level security;
alter table public.rides enable row level security;
alter table public.standing_bookings enable row level security;
alter table public.bookings enable row level security;

-- No function in either schema may be called by anyone until allowed below.
revoke execute on all functions in schema public, private from public, anon, authenticated;

-- Signed-in users need the private schema only so that the policy helper
-- functions below can run. The API does not expose this schema.
grant usage on schema private to authenticated, service_role;
grant execute on function private.is_valid_weekdays(smallint[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Helper functions for policies
--
-- These run with the table owner's rights ("security definer") so that a
-- policy on one table can look at another table without that table's own
-- policies looping back. Each one answers a yes/no question about the
-- signed-in user only, so it cannot be used to read other people's data.
-- ---------------------------------------------------------------------------

create function private.is_approved_driver()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select is_driver_approved from public.profiles where id = (select auth.uid())),
    false
  );
$$;

-- Is the signed-in user the driver of this ride?
create function private.is_ride_driver(p_ride_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rides
    where id = p_ride_id and driver_id = (select auth.uid())
  );
$$;

-- Has the signed-in user ever booked this ride (including cancelled)?
create function private.has_booking_on_ride(p_ride_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bookings
    where ride_id = p_ride_id and rider_id = (select auth.uid())
  );
$$;

create function private.is_plan_driver(p_plan_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.ride_plans
    where id = p_plan_id and driver_id = (select auth.uid())
  );
$$;

create function private.has_standing_booking_on_plan(p_plan_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.standing_bookings
    where plan_id = p_plan_id and rider_id = (select auth.uid())
  );
$$;

-- A profile (name only) is visible to:
--   - its owner;
--   - everyone, if the person is offering rides right now (riders need to
--     see who the driver is before booking);
--   - the other side of a confirmed booking or an active standing booking
--     (the driver sees their riders' names, riders see their driver's).
-- Riders who just search are never visible to other riders.
create function private.can_see_profile(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select (select auth.uid()) as id)
  select
    p_profile_id = (select id from me)
    or exists (
      select 1 from public.ride_plans p
      where p.driver_id = p_profile_id and p.status = 'active'
    )
    or exists (
      select 1 from public.rides r
      where r.driver_id = p_profile_id and r.status = 'scheduled' and r.departs_at > now()
    )
    or exists (
      select 1
      from public.bookings b
      join public.rides r on r.id = b.ride_id
      where b.status = 'confirmed'
        and (
          (r.driver_id = (select id from me) and b.rider_id = p_profile_id)
          or (b.rider_id = (select id from me) and r.driver_id = p_profile_id)
        )
    )
    or exists (
      select 1
      from public.standing_bookings s
      join public.ride_plans p on p.id = s.plan_id
      where s.status = 'active'
        and p.status <> 'ended'
        and (
          (p.driver_id = (select id from me) and s.rider_id = p_profile_id)
          or (s.rider_id = (select id from me) and p.driver_id = p_profile_id)
        )
    );
$$;

-- A car (make, model, colour, plate) is visible to riders who have a
-- confirmed seat in it (the owner is allowed in the policy itself), so they can find the right car at pickup.
create function private.can_see_vehicle(p_vehicle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select (select auth.uid()) as id)
  select
    exists (
      select 1
      from public.bookings b
      join public.rides r on r.id = b.ride_id
      where r.vehicle_id = p_vehicle_id
        and r.status = 'scheduled'
        and b.status = 'confirmed'
        and b.rider_id = (select id from me)
    )
    or exists (
      select 1
      from public.standing_bookings s
      join public.ride_plans p on p.id = s.plan_id
      where p.vehicle_id = p_vehicle_id
        and p.status = 'active'
        and s.status = 'active'
        and s.rider_id = (select id from me)
    );
$$;

grant execute on function
  private.is_approved_driver(),
  private.is_ride_driver(uuid),
  private.has_booking_on_ride(uuid),
  private.is_plan_driver(uuid),
  private.has_standing_booking_on_plan(uuid),
  private.can_see_profile(uuid),
  private.can_see_vehicle(uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------

-- Rows are made by the sign-up trigger, and removed when the account is
-- deleted, so users never insert or delete profiles themselves.
grant select on public.profiles to authenticated;
-- Only the name. is_driver_approved is left out on purpose.
grant update (display_name) on public.profiles to authenticated;

create policy "Profiles: read own or connected"
on public.profiles for select
to authenticated
using (private.can_see_profile(id));

create policy "Profiles: update own"
on public.profiles for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- vehicles
-- ---------------------------------------------------------------------------

grant select, delete on public.vehicles to authenticated;
grant insert (owner_id, make, model, colour, plate, passenger_seats) on public.vehicles to authenticated;
grant update (make, model, colour, plate, passenger_seats) on public.vehicles to authenticated;

-- owner_id is checked here as well as in the helper so that a driver can read
-- back a car in the same statement that adds it.
create policy "Vehicles: read own or booked"
on public.vehicles for select
to authenticated
using (owner_id = (select auth.uid()) or private.can_see_vehicle(id));

create policy "Vehicles: approved drivers add their own"
on public.vehicles for insert
to authenticated
with check (owner_id = (select auth.uid()) and private.is_approved_driver());

create policy "Vehicles: update own"
on public.vehicles for update
to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

-- A car that has rides or plans cannot be deleted (the database blocks it).
create policy "Vehicles: delete own"
on public.vehicles for delete
to authenticated
using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- ride_plans
-- ---------------------------------------------------------------------------

-- Every column except the exact start and end points. Those are often a
-- driver's home and workplace, so other users get them rounded to about 1 km
-- (the *_area_* columns). The driver and their riders get the exact points
-- from public.get_plan_points(). This means the app must list the columns
-- it wants; "select *" is refused.
grant select (
  id, driver_id, vehicle_id,
  origin_name, origin_area_lat, origin_area_lng,
  destination_name, destination_area_lat, destination_area_lng,
  departure_time, weekdays, seats_offered, price_per_seat_pesewas,
  starts_on, ends_on, status, created_at, updated_at
) on public.ride_plans to authenticated;
grant insert (
  driver_id, vehicle_id,
  origin_name, origin_lat, origin_lng,
  destination_name, destination_lat, destination_lng,
  departure_time, weekdays, seats_offered, price_per_seat_pesewas,
  starts_on, ends_on
) on public.ride_plans to authenticated;
-- Route, time, price and dates are fixed once riders may have joined. To
-- change them, a driver ends the plan and makes a new one. Pausing or ending
-- a plan cancels its coming rides (see part 1).
grant update (status, seats_offered) on public.ride_plans to authenticated;

create policy "Ride plans: read active, own or joined"
on public.ride_plans for select
to authenticated
using (
  status = 'active'
  or driver_id = (select auth.uid())
  or private.has_standing_booking_on_plan(id)
);

create policy "Ride plans: approved drivers add their own"
on public.ride_plans for insert
to authenticated
with check (driver_id = (select auth.uid()) and private.is_approved_driver());

create policy "Ride plans: update own"
on public.ride_plans for update
to authenticated
using (driver_id = (select auth.uid()))
with check (driver_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- rides
-- ---------------------------------------------------------------------------

-- Same as ride_plans: exact points only through public.get_ride_points().
grant select (
  id, driver_id, vehicle_id,
  origin_name, origin_area_lat, origin_area_lng,
  destination_name, destination_area_lat, destination_area_lng,
  plan_id, departs_at, seats_offered, seats_booked, price_per_seat_pesewas,
  status, created_at, updated_at
) on public.rides to authenticated;
grant insert (
  driver_id, vehicle_id,
  origin_name, origin_lat, origin_lng,
  destination_name, destination_lat, destination_lng,
  departs_at, seats_offered, price_per_seat_pesewas
) on public.rides to authenticated;
-- Drivers may change the number of seats (never below seats already
-- booked). Cancelling goes through public.cancel_ride().
grant update (seats_offered) on public.rides to authenticated;

create policy "Rides: read open, own or booked"
on public.rides for select
to authenticated
using (
  (status = 'scheduled' and departs_at > now())
  or driver_id = (select auth.uid())
  or private.has_booking_on_ride(id)
);

create policy "Rides: approved drivers post their own future rides"
on public.rides for insert
to authenticated
with check (
  driver_id = (select auth.uid())
  and private.is_approved_driver()
  and departs_at > now()
  and departs_at < now() + interval '60 days'
);

create policy "Rides: update own open rides"
on public.rides for update
to authenticated
using (driver_id = (select auth.uid()) and status = 'scheduled')
with check (driver_id = (select auth.uid()) and status = 'scheduled');

-- ---------------------------------------------------------------------------
-- standing_bookings and bookings
--
-- Read only. Every change goes through the functions in part 3, which lock
-- the ride so two riders cannot take the last seat at the same moment.
-- ---------------------------------------------------------------------------

grant select on public.standing_bookings to authenticated;

create policy "Standing bookings: rider or plan driver can read"
on public.standing_bookings for select
to authenticated
using (rider_id = (select auth.uid()) or private.is_plan_driver(plan_id));

grant select on public.bookings to authenticated;

create policy "Bookings: rider or ride driver can read"
on public.bookings for select
to authenticated
using (rider_id = (select auth.uid()) or private.is_ride_driver(ride_id));
