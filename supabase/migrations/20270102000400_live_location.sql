-- Stage 9: riders see how far away their driver is.
--
-- The driver presses "On my way" when they set off to the pickup point. From
-- then until "Everyone picked up", the driver's phone sends its position
-- about every 10 seconds, while the SameWay screen is open. Riders with a
-- seat on that ride see a line such as "Your driver is about 1.2 km from the
-- pickup point", and can open the position in their map app.
--
-- Only the latest position is kept, one row per ride, in the private
-- schema. It is deleted when everyone is picked up, when the ride is
-- cancelled, and at the latest 3 hours after "On my way". No history of
-- where a driver has been is ever stored.

-- ---------------------------------------------------------------------------
-- 1. Trip state on each ride
-- ---------------------------------------------------------------------------

alter table public.rides
  add column trip_started_at timestamptz,
  add column riders_picked_up_at timestamptz,
  add constraint rides_pickup_after_start
    check (riders_picked_up_at is null or trip_started_at is not null);

-- No column grant: anyone may read open rides, and these would tell them
-- when a driver is on the road. The driver and booked riders get the state
-- from public.get_driver_location() instead.

-- How long a trip may share its position after "On my way".
create function private.trip_sharing_hours()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '3 hours';
$$;

-- ---------------------------------------------------------------------------
-- 2. The latest position, one row per ride
-- ---------------------------------------------------------------------------

create table private.driver_locations (
  ride_id uuid primary key references public.rides (id) on delete cascade,
  -- Ghana lies between about 4.5 and 11.5 north, 3.5 west and 1.5 east.
  lat numeric(8, 6) not null check (lat between 4 and 12),
  lng numeric(9, 6) not null check (lng between -4 and 2),
  accuracy_m integer check (accuracy_m between 0 and 100000),
  updated_at timestamptz not null default now()
);

alter table private.driver_locations enable row level security;
revoke all on table private.driver_locations from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Functions for the driver
-- ---------------------------------------------------------------------------

-- "On my way". Allowed from 2 hours before the ride leaves until 3 hours
-- after, once, on a ride that is still on.
create function public.start_trip(p_ride_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_ride public.rides;
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.driver_id <> v_uid then
    raise exception 'Ride not found' using errcode = 'P0002';
  end if;
  if v_ride.status <> 'scheduled'
    or v_ride.riders_picked_up_at is not null
    or v_ride.departs_at > now() + interval '2 hours'
    or v_ride.departs_at < now() - private.trip_sharing_hours() then
    raise exception 'This ride cannot share its position now' using errcode = 'SW011';
  end if;
  if v_ride.trip_started_at is null then
    update public.rides set trip_started_at = now() where id = p_ride_id;
  end if;
end;
$$;

-- The driver's phone sends its position. Returns false when sharing has
-- ended (everyone picked up, ride cancelled, or 3 hours passed), so the
-- phone stops.
create function public.share_location(
  p_ride_id uuid,
  p_lat numeric,
  p_lng numeric,
  p_accuracy_m integer default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_ride public.rides;
begin
  -- Locked so a position sent at the same moment as "Everyone picked up"
  -- or a cancellation waits for it, and then sees that sharing has ended.
  select * into v_ride from public.rides where id = p_ride_id for share;
  if not found or v_ride.driver_id <> v_uid then
    raise exception 'Ride not found' using errcode = 'P0002';
  end if;
  if v_ride.status <> 'scheduled'
    or v_ride.trip_started_at is null
    or v_ride.riders_picked_up_at is not null
    or v_ride.trip_started_at < now() - private.trip_sharing_hours() then
    delete from private.driver_locations where ride_id = p_ride_id;
    return false;
  end if;

  insert into private.driver_locations (ride_id, lat, lng, accuracy_m, updated_at)
  values (p_ride_id, round(p_lat, 6), round(p_lng, 6), p_accuracy_m, now())
  on conflict (ride_id) do update
    set lat = excluded.lat, lng = excluded.lng,
        accuracy_m = excluded.accuracy_m, updated_at = excluded.updated_at;
  return true;
end;
$$;

-- "Everyone picked up": sharing stops and the position is deleted.
create function public.finish_pickup(p_ride_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_ride public.rides;
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.driver_id <> v_uid then
    raise exception 'Ride not found' using errcode = 'P0002';
  end if;
  if v_ride.trip_started_at is not null and v_ride.riders_picked_up_at is null then
    update public.rides set riders_picked_up_at = now() where id = p_ride_id;
  end if;
  delete from private.driver_locations where ride_id = p_ride_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. What riders see
-- ---------------------------------------------------------------------------
-- state: 'waiting' (driver not on the way yet), 'on_the_way', or 'done'
-- (picked up, cancelled, or sharing time over). The position is only given
-- while on_the_way, to the driver and to riders with a confirmed seat.

create function public.get_driver_location(p_ride_id uuid)
returns table (
  state text,
  lat numeric,
  lng numeric,
  accuracy_m integer,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_ride public.rides;
  v_loc private.driver_locations;
begin
  select * into v_ride from public.rides where id = p_ride_id;
  if not found or not (
    v_ride.driver_id = v_uid
    or exists (
      select 1 from public.bookings b
      where b.ride_id = p_ride_id and b.rider_id = v_uid and b.status = 'confirmed'
    )
  ) then
    raise exception 'Ride not found' using errcode = 'P0002';
  end if;

  if v_ride.status <> 'scheduled'
    or v_ride.riders_picked_up_at is not null
    or (v_ride.trip_started_at is not null
        and v_ride.trip_started_at < now() - private.trip_sharing_hours()) then
    return query select 'done'::text, null::numeric, null::numeric, null::integer, null::timestamptz;
    return;
  end if;
  if v_ride.trip_started_at is null then
    return query select 'waiting'::text, null::numeric, null::numeric, null::integer, null::timestamptz;
    return;
  end if;

  select * into v_loc from private.driver_locations where ride_id = p_ride_id;
  return query select 'on_the_way'::text, v_loc.lat, v_loc.lng, v_loc.accuracy_m, v_loc.updated_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Positions never outlive the trip
-- ---------------------------------------------------------------------------

-- A cancelled ride loses its position at once.
create function private.delete_location_when_ride_ends()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'scheduled' or new.riders_picked_up_at is not null then
    delete from private.driver_locations where ride_id = new.id;
  end if;
  return new;
end;
$$;

create trigger rides_delete_location_when_ride_ends
after update of status, riders_picked_up_at on public.rides
for each row execute function private.delete_location_when_ride_ends();

-- Positions older than the sharing time go, even if nobody pressed
-- "Everyone picked up". Runs every 15 minutes where pg_cron exists.
create function private.purge_old_locations()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.driver_locations l
  using public.rides r
  where r.id = l.ride_id
    and (r.trip_started_at < now() - private.trip_sharing_hours()
         or l.updated_at < now() - private.trip_sharing_hours());
$$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule(
      'sameway-purge-old-locations',
      '*/15 * * * *',
      'select private.purge_old_locations()'
    );
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Rights
-- ---------------------------------------------------------------------------

revoke execute on function private.trip_sharing_hours() from public, anon, authenticated;
revoke execute on function public.start_trip(uuid) from public, anon, authenticated;
revoke execute on function public.share_location(uuid, numeric, numeric, integer) from public, anon, authenticated;
revoke execute on function public.finish_pickup(uuid) from public, anon, authenticated;
revoke execute on function public.get_driver_location(uuid) from public, anon, authenticated;
revoke execute on function private.delete_location_when_ride_ends() from public, anon, authenticated;
revoke execute on function private.purge_old_locations() from public, anon, authenticated;

grant execute on function
  public.start_trip(uuid),
  public.share_location(uuid, numeric, numeric, integer),
  public.finish_pickup(uuid),
  public.get_driver_location(uuid)
to authenticated;
