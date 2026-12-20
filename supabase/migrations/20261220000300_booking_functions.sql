-- SameWay stage 2, part 3 of 3: booking functions.
--
-- The app books and cancels seats only through these functions, never by
-- writing to the bookings table. Each function:
--   - checks who is signed in (auth.uid()) and refuses everyone else;
--   - locks the ride row first, so two riders pressing "Book" for the last
--     seat at the same moment are handled one after the other;
--   - is safe to call twice (a repeated call returns the same result
--     instead of making a second booking).
--
-- Errors the app can show to people use these codes:
--   SW001  The ride or regular ride is not taking bookings (cancelled,
--          ended, or already left).
--   SW002  Not enough seats left.
--   SW003  You already have a seat on this ride or regular ride.
--   SW004  You cannot book your own ride.
--   42501  Not signed in.
--   22023  A value is outside what is allowed (for example 9 seats).
--   P0002  Not found (also used when the row exists but is not yours, so
--          nobody can learn which bookings exist).

-- ---------------------------------------------------------------------------
-- Internal helper: insert one confirmed booking. Callers have already locked
-- the ride and checked who is asking. Not callable from the app.
-- ---------------------------------------------------------------------------

create function private.add_booking(
  p_ride_id uuid,
  p_rider_id uuid,
  p_seats smallint,
  p_standing_booking_id uuid,
  p_client_request_id uuid
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  insert into public.bookings (ride_id, rider_id, seats, standing_booking_id, client_request_id)
  values (p_ride_id, p_rider_id, p_seats, p_standing_booking_id, p_client_request_id)
  returning * into v_booking;
  return v_booking;
end;
$$;

create function private.require_user()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'You need to be signed in' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create function private.check_seat_count(p_seats smallint)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_seats is null or p_seats not between 1 and 4 then
    raise exception 'You can book 1 to 4 seats' using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- book_seat: book seats on one ride.
-- ---------------------------------------------------------------------------

create function public.book_seat(
  p_ride_id uuid,
  p_seats smallint default 1,
  p_client_request_id uuid default null
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_ride public.rides;
  v_booking public.bookings;
begin
  perform private.check_seat_count(p_seats);

  -- Lock the ride. Anyone else booking this ride waits here until we finish.
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then
    raise exception 'Ride not found' using errcode = 'P0002';
  end if;

  -- Same request sent again (for example after a dropped connection):
  -- return the booking made the first time.
  if p_client_request_id is not null then
    select * into v_booking
    from public.bookings
    where rider_id = v_uid and client_request_id = p_client_request_id;
    if found then
      if v_booking.ride_id <> p_ride_id then
        raise exception 'This request id was already used for another ride' using errcode = '22023';
      end if;
      return v_booking;
    end if;
  end if;

  if v_ride.driver_id = v_uid then
    raise exception 'You cannot book a seat on your own ride' using errcode = 'SW004';
  end if;
  if v_ride.status <> 'scheduled' or v_ride.departs_at <= now() then
    raise exception 'This ride is no longer taking bookings' using errcode = 'SW001';
  end if;
  if exists (
    select 1 from public.bookings
    where ride_id = p_ride_id and rider_id = v_uid and status = 'confirmed'
  ) then
    raise exception 'You already have a seat on this ride' using errcode = 'SW003';
  end if;
  if v_ride.seats_booked + p_seats > v_ride.seats_offered then
    raise exception 'Not enough seats left' using errcode = 'SW002';
  end if;

  return private.add_booking(p_ride_id, v_uid, p_seats, null, p_client_request_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- cancel_booking: the rider or the driver cancels one booking.
-- ---------------------------------------------------------------------------

create function public.cancel_booking(p_booking_id uuid)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_ride_id uuid;
  v_ride public.rides;
  v_booking public.bookings;
  v_new_status public.booking_status;
begin
  select ride_id into v_ride_id from public.bookings where id = p_booking_id;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  -- Lock the ride first (same order as book_seat), then read the booking.
  select * into v_ride from public.rides where id = v_ride_id for update;
  select * into v_booking from public.bookings where id = p_booking_id for update;

  if v_booking.rider_id = v_uid then
    v_new_status := 'cancelled_by_rider';
  elsif v_ride.driver_id = v_uid then
    v_new_status := 'cancelled_by_driver';
  else
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  -- Already cancelled: nothing to do.
  if v_booking.status <> 'confirmed' then
    return v_booking;
  end if;

  if v_ride.departs_at <= now() then
    raise exception 'This ride has already left' using errcode = 'SW001';
  end if;

  update public.bookings
  set status = v_new_status, cancelled_at = now()
  where id = p_booking_id
  returning * into v_booking;
  return v_booking;
end;
$$;

-- ---------------------------------------------------------------------------
-- cancel_ride: the driver cancels a ride and every seat booked on it.
-- ---------------------------------------------------------------------------

create function public.cancel_ride(p_ride_id uuid)
returns public.rides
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

  if v_ride.status = 'cancelled' then
    return v_ride;
  end if;
  if v_ride.status <> 'scheduled' or v_ride.departs_at <= now() then
    raise exception 'This ride has already left' using errcode = 'SW001';
  end if;

  update public.bookings
  set status = 'cancelled_by_driver', cancelled_at = now()
  where ride_id = p_ride_id and status = 'confirmed';

  update public.rides
  set status = 'cancelled'
  where id = p_ride_id
  returning * into v_ride;
  return v_ride;
end;
$$;

-- ---------------------------------------------------------------------------
-- Regular rides and locking
--
-- join_ride_plan, leave_ride_plan, materialise_ride_plans and a driver's
-- own changes to a plan all lock the plan row first. So for any one plan
-- they run one after the other, and none of them can miss what another has
-- just done.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- join_ride_plan: a rider takes a regular seat on a driver's regular ride,
-- on some or all of its days. The rider also gets a seat on every ride
-- already made for those days. If any of those rides is full, nothing is
-- booked and the call fails, so a regular rider always has every seat they
-- were promised.
-- ---------------------------------------------------------------------------

create function public.join_ride_plan(
  p_plan_id uuid,
  p_seats smallint default 1,
  p_weekdays smallint[] default null
)
returns public.standing_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_plan public.ride_plans;
  v_days smallint[];
  v_standing public.standing_bookings;
  v_ride public.rides;
begin
  perform private.check_seat_count(p_seats);

  select * into v_plan from public.ride_plans where id = p_plan_id for update;
  if not found then
    raise exception 'Regular ride not found' using errcode = 'P0002';
  end if;
  if v_plan.status <> 'active'
    or (v_plan.ends_on is not null and v_plan.ends_on < (now() at time zone 'Africa/Accra')::date)
  then
    raise exception 'This regular ride is not taking new riders' using errcode = 'SW001';
  end if;
  if v_plan.driver_id = v_uid then
    raise exception 'You cannot book your own ride' using errcode = 'SW004';
  end if;

  -- Sort the days and drop repeats. No days given means every day the plan runs.
  select array_agg(distinct d order by d) into v_days
  from unnest(coalesce(p_weekdays, v_plan.weekdays)) as d;
  if not private.is_valid_weekdays(v_days) or not v_days <@ v_plan.weekdays then
    raise exception 'Pick days this ride runs on' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.standing_bookings
    where plan_id = p_plan_id and rider_id = v_uid and status = 'active'
  ) then
    raise exception 'You already ride on this regular ride' using errcode = 'SW003';
  end if;

  -- On each chosen day, regular riders together must fit in the car.
  if exists (
    select 1
    from unnest(v_days) as d
    where p_seats + (
      select coalesce(sum(s.seats), 0)
      from public.standing_bookings s
      where s.plan_id = p_plan_id and s.status = 'active' and d = any (s.weekdays)
    ) > v_plan.seats_offered
  ) then
    raise exception 'Not enough regular seats left on one of those days' using errcode = 'SW002';
  end if;

  insert into public.standing_bookings (plan_id, rider_id, seats, weekdays)
  values (p_plan_id, v_uid, p_seats, v_days)
  returning * into v_standing;

  for v_ride in
    select * from public.rides
    where plan_id = p_plan_id
      and status = 'scheduled'
      and departs_at > now()
      and extract(isodow from departs_at at time zone 'Africa/Accra')::smallint = any (v_days)
    order by departs_at, id
    for update
  loop
    -- A one-off booking on this ride already: keep it.
    continue when exists (
      select 1 from public.bookings
      where ride_id = v_ride.id and rider_id = v_uid and status = 'confirmed'
    );
    if v_ride.seats_booked + p_seats > v_ride.seats_offered then
      -- Undoes the standing booking and any seats booked above.
      raise exception 'Not enough seats left on the ride of %',
        to_char(v_ride.departs_at at time zone 'Africa/Accra', 'Dy DD Mon')
        using errcode = 'SW002';
    end if;
    perform private.add_booking(v_ride.id, v_uid, p_seats, v_standing.id, null);
  end loop;

  return v_standing;
end;
$$;

-- ---------------------------------------------------------------------------
-- leave_ride_plan: a rider stops their regular seat. Their seats on rides
-- that have not left yet are cancelled too.
-- ---------------------------------------------------------------------------

create function public.leave_ride_plan(p_standing_booking_id uuid)
returns public.standing_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_plan_id uuid;
  v_standing public.standing_bookings;
begin
  select plan_id into v_plan_id
  from public.standing_bookings
  where id = p_standing_booking_id and rider_id = v_uid;
  if not found then
    raise exception 'Regular booking not found' using errcode = 'P0002';
  end if;

  perform 1 from public.ride_plans where id = v_plan_id for update;
  select * into v_standing
  from public.standing_bookings
  where id = p_standing_booking_id
  for update;

  if v_standing.status = 'ended' then
    return v_standing;
  end if;

  update public.bookings b
  set status = 'cancelled_by_rider', cancelled_at = now()
  from public.rides r
  where b.ride_id = r.id
    and b.standing_booking_id = p_standing_booking_id
    and b.status = 'confirmed'
    and r.departs_at > now();

  update public.standing_bookings
  set status = 'ended'
  where id = p_standing_booking_id
  returning * into v_standing;
  return v_standing;
end;
$$;

-- ---------------------------------------------------------------------------
-- materialise_ride_plans: turn regular ride plans into real rides for the
-- next p_days days, and give each regular rider their seat. Meant to run
-- once a day on a schedule (set up in a later stage). Safe to run more than
-- once: a ride that already exists is skipped.
-- Only SameWay's server (service_role) may call it.
-- ---------------------------------------------------------------------------

create function public.materialise_ride_plans(p_days integer default 7)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_plan_id uuid;
  v_plan public.ride_plans;
  v_car_seats smallint;
  v_day date;
  v_departs timestamptz;
  v_ride_id uuid;
  v_standing public.standing_bookings;
  v_created integer := 0;
begin
  if p_days is null or p_days not between 1 and 31 then
    raise exception 'p_days must be 1 to 31' using errcode = '22023';
  end if;

  for v_plan_id in
    select id from public.ride_plans where status = 'active' order by id
  loop
    -- Lock the plan and read it again: it may have changed since the list
    -- above was made.
    select * into v_plan from public.ride_plans where id = v_plan_id for update;
    continue when v_plan.status <> 'active';

    select passenger_seats into v_car_seats from public.vehicles where id = v_plan.vehicle_id;

    for v_day in
      select day::date
      from generate_series(v_today, v_today + (p_days - 1), interval '1 day') as day
      where day::date >= v_plan.starts_on
        and (v_plan.ends_on is null or day::date <= v_plan.ends_on)
        and extract(isodow from day)::smallint = any (v_plan.weekdays)
      order by day
    loop
      v_departs := (v_day + v_plan.departure_time) at time zone 'Africa/Accra';
      continue when v_departs <= now();

      v_ride_id := null;
      insert into public.rides (
        driver_id, vehicle_id, plan_id,
        origin_name, origin_lat, origin_lng,
        destination_name, destination_lat, destination_lng,
        departs_at, seats_offered, price_per_seat_pesewas
      )
      values (
        v_plan.driver_id, v_plan.vehicle_id, v_plan.id,
        v_plan.origin_name, v_plan.origin_lat, v_plan.origin_lng,
        v_plan.destination_name, v_plan.destination_lat, v_plan.destination_lng,
        v_departs, least(v_plan.seats_offered, v_car_seats), v_plan.price_per_seat_pesewas
      )
      on conflict on constraint rides_one_per_plan_departure do nothing
      returning id into v_ride_id;

      continue when v_ride_id is null;
      v_created := v_created + 1;

      -- Regular riders for this weekday, first come first served. Their
      -- seats fit because join_ride_plan and the plan rules check it.
      for v_standing in
        select * from public.standing_bookings
        where plan_id = v_plan.id
          and status = 'active'
          and extract(isodow from v_day)::smallint = any (weekdays)
        order by created_at, id
      loop
        if exists (
          select 1 from public.rides
          where id = v_ride_id and seats_booked + v_standing.seats <= seats_offered
        ) then
          perform private.add_booking(v_ride_id, v_standing.rider_id, v_standing.seats, v_standing.id, null);
        end if;
      end loop;
    end loop;
  end loop;

  return v_created;
end;
$$;

-- ---------------------------------------------------------------------------
-- Exact start and end points. Other users see only rounded points (about
-- 1 km). The driver and riders with a seat get the exact ones from these.
-- Anyone else gets "not found".
-- ---------------------------------------------------------------------------

create function public.get_ride_points(p_ride_id uuid)
returns table (
  origin_lat numeric,
  origin_lng numeric,
  destination_lat numeric,
  destination_lng numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  return query
  select r.origin_lat, r.origin_lng, r.destination_lat, r.destination_lng
  from public.rides r
  where r.id = p_ride_id
    and (
      r.driver_id = v_uid
      or exists (
        select 1 from public.bookings b
        where b.ride_id = r.id and b.rider_id = v_uid and b.status = 'confirmed'
      )
    );
  if not found then
    raise exception 'Ride not found' using errcode = 'P0002';
  end if;
end;
$$;

create function public.get_plan_points(p_plan_id uuid)
returns table (
  origin_lat numeric,
  origin_lng numeric,
  destination_lat numeric,
  destination_lng numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  return query
  select p.origin_lat, p.origin_lng, p.destination_lat, p.destination_lng
  from public.ride_plans p
  where p.id = p_plan_id
    and (
      p.driver_id = v_uid
      or exists (
        select 1 from public.standing_bookings s
        where s.plan_id = p.id and s.rider_id = v_uid and s.status = 'active'
      )
    );
  if not found then
    raise exception 'Regular ride not found' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema public, private from public, anon, authenticated;

grant execute on function private.is_valid_weekdays(smallint[]) to authenticated, service_role;
grant execute on function
  private.is_approved_driver(),
  private.is_ride_driver(uuid),
  private.has_booking_on_ride(uuid),
  private.is_plan_driver(uuid),
  private.has_standing_booking_on_plan(uuid),
  private.can_see_profile(uuid),
  private.can_see_vehicle(uuid)
to authenticated;

grant execute on function
  public.book_seat(uuid, smallint, uuid),
  public.cancel_booking(uuid),
  public.cancel_ride(uuid),
  public.join_ride_plan(uuid, smallint, smallint[]),
  public.leave_ride_plan(uuid),
  public.get_ride_points(uuid),
  public.get_plan_points(uuid)
to authenticated;

grant execute on function public.materialise_ride_plans(integer) to service_role;
