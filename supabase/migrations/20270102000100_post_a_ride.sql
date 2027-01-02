-- SameWay stage 4: drivers post rides.
--
-- This file adds three things:
--   1. Driver requests: a signed-in user asks to become a driver. The
--      SameWay team checks the person and approves them in the dashboard.
--   2. A regular ride gets its rides for the next 7 days as soon as it is
--      made (or restarted after a pause), so riders can book it straight away.
--   3. A daily schedule that makes the next days' rides from every regular
--      ride (pg_cron, built into Supabase).

-- ---------------------------------------------------------------------------
-- 1. Driver requests
-- ---------------------------------------------------------------------------

create type public.driver_request_status as enum ('pending', 'approved', 'declined');

-- One row per person who asked to drive. The team reads these in the
-- dashboard, calls the person, checks their licence and car in person, then
-- runs private.approve_driver(). No licence number or ID photo is stored.
create table public.driver_requests (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- Where they usually drive, so the team can plan the pilot routes.
  usual_route text not null check (char_length(usual_route) between 2 and 200),
  status public.driver_request_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger driver_requests_set_updated_at
before update on public.driver_requests
for each row execute function private.set_updated_at();

alter table public.driver_requests enable row level security;
revoke all on table public.driver_requests from anon, authenticated;
grant select, insert, update, delete on table public.driver_requests to service_role;

-- A user sees and sends only their own request. They cannot set its status.
grant select on public.driver_requests to authenticated;
grant insert (user_id, usual_route) on public.driver_requests to authenticated;
-- They may fix the route text while the request waits.
grant update (usual_route) on public.driver_requests to authenticated;

create policy "Driver requests: read own"
on public.driver_requests for select
to authenticated
using (user_id = (select auth.uid()));

create policy "Driver requests: send own"
on public.driver_requests for insert
to authenticated
with check (user_id = (select auth.uid()));

create policy "Driver requests: edit own while pending"
on public.driver_requests for update
to authenticated
using (user_id = (select auth.uid()) and status = 'pending')
with check (user_id = (select auth.uid()) and status = 'pending');

-- The team approves or declines a driver with one call in the SQL editor:
--   select private.approve_driver('<user id>', true);   -- approve
--   select private.approve_driver('<user id>', false);  -- decline or remove
-- Removing approval ends the person's regular rides and cancels every ride
-- of theirs that has not left yet, so riders are never sent to them again.
create function private.approve_driver(p_user_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set is_driver_approved = p_approve where id = p_user_id;
  if not found then
    raise exception 'No such user' using errcode = 'P0002';
  end if;

  if not p_approve then
    -- Ending a plan cancels its coming rides and ends every regular seat
    -- (see private.apply_plan_status_change).
    update public.ride_plans set status = 'ended'
    where driver_id = p_user_id and status <> 'ended';

    -- One-off rides that have not left yet are cancelled too.
    update public.bookings b
    set status = 'cancelled_by_driver', cancelled_at = now()
    from public.rides r
    where b.ride_id = r.id
      and r.driver_id = p_user_id
      and r.status = 'scheduled'
      and r.departs_at > now()
      and b.status = 'confirmed';
    update public.rides set status = 'cancelled'
    where driver_id = p_user_id and status = 'scheduled' and departs_at > now();
  end if;

  insert into public.driver_requests (user_id, usual_route, status)
  values (p_user_id, 'Added by the SameWay team',
          case when p_approve then 'approved' else 'declined' end::public.driver_request_status)
  on conflict (user_id) do update
    set status = excluded.status;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Make rides for one regular ride
--
-- Pausing a plan cancels its coming rides. Restarting it should open those
-- again, but not the single days the driver cancelled on purpose. This flag
-- says which rides the pause cancelled.
-- ---------------------------------------------------------------------------

alter table public.rides add column cancelled_by_pause boolean not null default false;

create or replace function private.apply_plan_status_change()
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
    set status = 'cancelled', cancelled_by_pause = (new.status = 'paused')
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

-- ---------------------------------------------------------------------------
--
-- The loop that used to sit inside materialise_ride_plans now works on one
-- plan at a time, so the same code runs for the daily job and for a plan
-- that was just made.
-- ---------------------------------------------------------------------------

-- p_revive: the plan was just restarted after a pause. Rides that the pause
-- cancelled are opened again instead of being skipped.
create function private.materialise_plan(p_plan_id uuid, p_days integer, p_revive boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Africa/Accra')::date;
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

  -- Lock the plan so joins, leaves and the driver's changes wait for us.
  select * into v_plan from public.ride_plans where id = p_plan_id for update;
  if not found or v_plan.status <> 'active' then
    return 0;
  end if;
  -- A driver whose approval was taken away gets no new rides.
  if not exists (
    select 1 from public.profiles where id = v_plan.driver_id and is_driver_approved
  ) then
    return 0;
  end if;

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

    if v_ride_id is null and p_revive then
      -- Pausing cancelled every booking on this ride, so it opens again empty.
      -- Seats follow the plan as it is now: the driver may have changed it
      -- during the pause.
      update public.rides
      set status = 'scheduled',
          cancelled_by_pause = false,
          seats_offered = least(v_plan.seats_offered, v_car_seats)
      where plan_id = v_plan.id
        and departs_at = v_departs
        and status = 'cancelled'
        and cancelled_by_pause
      returning id into v_ride_id;
    end if;

    continue when v_ride_id is null;
    v_created := v_created + 1;

    -- Regular riders for this weekday, first come first served.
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

  return v_created;
end;
$$;

create or replace function public.materialise_ride_plans(p_days integer default 7)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan_id uuid;
  v_created integer := 0;
begin
  if p_days is null or p_days not between 1 and 31 then
    raise exception 'p_days must be 1 to 31' using errcode = '22023';
  end if;
  for v_plan_id in
    select id from public.ride_plans where status = 'active' order by id
  loop
    v_created := v_created + private.materialise_plan(v_plan_id, p_days, false);
  end loop;
  return v_created;
end;
$$;

-- A new regular ride, or one restarted after a pause, gets its rides now.
-- Regular riders who kept their place during the pause get their seats back.
create function private.materialise_new_plan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'active' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform private.materialise_plan(new.id, 7, false);
  elsif old.status = 'paused' then
    perform private.materialise_plan(new.id, 7, true);
  end if;
  return null;
end;
$$;

create trigger ride_plans_materialise_new
after insert or update of status on public.ride_plans
for each row execute function private.materialise_new_plan();

-- ---------------------------------------------------------------------------
-- 3. Daily schedule
--
-- Every day at 02:00 Accra time (also 02:00 UTC), make the rides for the
-- next 7 days. pg_cron is part of Supabase. The test database does not have
-- it, so the schedule is only set where the extension exists.
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule(
      'sameway-materialise-ride-plans',
      '0 2 * * *',
      'select public.materialise_ride_plans(7)'
    );
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema public, private from public, anon, authenticated;

-- Restore what earlier files allowed; the revoke above covers every function.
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
