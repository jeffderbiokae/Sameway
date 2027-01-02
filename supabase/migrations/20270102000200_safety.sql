-- SameWay stage 7: safety basics.
--
--   1. Age: every rider says once whether they are 18 or older. Under-18s
--      need a parent or guardian to approve them before they can book. The
--      parent gets a code by SMS and the rider types it in.
--   2. Reports: anyone can tell the SameWay team about a problem.
--   3. Exact pickup points: riders see them only from 24 hours before the
--      ride leaves, so nobody can book far ahead, see a driver's home and
--      cancel for free.

-- ---------------------------------------------------------------------------
-- 1. Age and parent approval
-- ---------------------------------------------------------------------------

-- Null until the person answers. Drivers of a ride can see it (with the
-- name), so they know when a rider is a child.
alter table public.profiles
  add column age_group text check (age_group in ('adult', 'minor'));

-- The person answers once. Only the SameWay team can change the answer, so
-- an under-18 cannot switch to "adult" to skip parent approval.
create function public.set_age_group(p_age_group text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_age_group is null or p_age_group not in ('adult', 'minor') then
    raise exception 'Age group must be adult or minor' using errcode = '22023';
  end if;
  update public.profiles
  set age_group = p_age_group
  where id = v_uid and age_group is null;
  if not found then
    raise exception 'Your age was already saved. Ask the SameWay team to change it.'
      using errcode = 'SW008';
  end if;
end;
$$;

-- One row per under-18 rider. Kept in the private schema: the app never
-- reads it directly, only through the functions below.
create table private.guardians (
  rider_id uuid primary key references public.profiles (id) on delete cascade,
  -- The approved parent's number (+233 form), once a code was confirmed.
  phone text check (phone ~ '^\+233[25][0-9]{8}$'),
  approved_at timestamptz,
  -- A number waiting for its code. Approval of the old number stays until
  -- the new one is confirmed, so a lost SMS never removes approval.
  pending_phone text check (pending_phone ~ '^\+233[25][0-9]{8}$'),
  -- SHA-256 of the rider id and the code. The code itself is never stored.
  code_hash bytea,
  code_expires_at timestamptz,
  -- When each recent code was sent, to limit how many SMS one person can
  -- make SameWay send.
  codes_sent_at timestamptz[] not null default '{}',
  wrong_tries smallint not null default 0,
  created_at timestamptz not null default now(),
  check ((phone is null) = (approved_at is null))
);

alter table private.guardians enable row level security;
revoke all on table private.guardians from public, anon, authenticated;

create function private.guardian_code_hash(p_rider_id uuid, p_code text)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select sha256(convert_to(p_rider_id::text || ':' || p_code, 'UTF8'));
$$;

-- May this rider book? They must have answered the age question, and an
-- under-18 needs an approved parent.
create function private.rider_may_book(p_rider_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.age_group = 'adult'
       or (p.age_group = 'minor' and exists (
         select 1 from private.guardians g
         where g.rider_id = p.id and g.approved_at is not null
       ))
     from public.profiles p where p.id = p_rider_id),
    false
  );
$$;

-- Called only by the "guardian" Supabase function (service role), which
-- makes the code and sends the SMS. Returns false when too many codes were
-- sent in the last hour, in which case no SMS must be sent.
create function public.store_guardian_code(p_rider_id uuid, p_phone text, p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent timestamptz[];
begin
  if p_code !~ '^[0-9]{6}$' then
    raise exception 'Code must be 6 digits' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.profiles where id = p_rider_id and age_group = 'minor'
  ) then
    raise exception 'Only riders under 18 need a parent to approve' using errcode = '22023';
  end if;

  select coalesce(array_agg(t), '{}') into v_recent
  from private.guardians g, unnest(g.codes_sent_at) as t
  where g.rider_id = p_rider_id and t > now() - interval '1 hour';
  if cardinality(v_recent) >= 3 then
    return false;
  end if;

  insert into private.guardians (rider_id, pending_phone, code_hash, code_expires_at, codes_sent_at)
  values (
    p_rider_id, p_phone, private.guardian_code_hash(p_rider_id, p_code),
    now() + interval '15 minutes', array[now()]
  )
  on conflict (rider_id) do update
    set pending_phone = excluded.pending_phone,
        code_hash = excluded.code_hash,
        code_expires_at = excluded.code_expires_at,
        codes_sent_at = v_recent || now(),
        wrong_tries = 0;
  return true;
end;
$$;

-- The SMS with the code could not be sent: forget the code and do not
-- count it against the hourly limit. Service role only.
create function public.release_guardian_code(p_rider_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.guardians
  set code_hash = null,
      code_expires_at = null,
      pending_phone = null,
      codes_sent_at = codes_sent_at[1:greatest(cardinality(codes_sent_at) - 1, 0)]
  where rider_id = p_rider_id;
$$;

-- The rider types the code their parent received.
create function public.verify_guardian_code(p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_row private.guardians;
begin
  select * into v_row from private.guardians where rider_id = v_uid for update;
  if not found or v_row.code_hash is null or v_row.code_expires_at < now() then
    raise exception 'No code is waiting. Send a new code.' using errcode = 'SW009';
  end if;
  if v_row.wrong_tries >= 5 then
    raise exception 'Too many wrong codes. Send a new code.' using errcode = 'SW009';
  end if;
  if v_row.code_hash <> private.guardian_code_hash(v_uid, coalesce(p_code, '')) then
    update private.guardians set wrong_tries = wrong_tries + 1 where rider_id = v_uid;
    return false;
  end if;
  update private.guardians
  set phone = pending_phone, approved_at = now(), pending_phone = null,
      code_hash = null, code_expires_at = null, wrong_tries = 0
  where rider_id = v_uid;
  return true;
end;
$$;

-- What the rider's own screen shows. Numbers are partly hidden.
create function public.my_guardian_status()
returns table (phone_hint text, approved boolean, code_waiting boolean, pending_hint text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    left(g.phone, 7) || '****' || right(g.phone, 2),
    g.approved_at is not null,
    g.code_hash is not null and g.code_expires_at > now(),
    left(g.pending_phone, 7) || '****' || right(g.pending_phone, 2)
  from private.guardians g
  where g.rider_id = (select auth.uid());
$$;

-- Used by the "guardian" function to text the parent, once per booking and
-- once per regular seat. Each returns nothing unless the row is the
-- caller's own, they are an approved under-18, and no notice went out yet.
-- If the SMS then fails, release_guardian_notice lets it be tried again.
alter table public.bookings add column guardian_notified_at timestamptz;
alter table public.standing_bookings add column guardian_notified_at timestamptz;

create function public.claim_guardian_booking_notice(p_rider_id uuid, p_booking_id uuid)
returns table (
  guardian_phone text,
  rider_name text,
  driver_name text,
  origin_name text,
  destination_name text,
  departs_at timestamptz,
  car text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles where id = p_rider_id and age_group = 'minor'
  ) or not private.rider_may_book(p_rider_id) then
    return;
  end if;
  update public.bookings b
  set guardian_notified_at = now()
  where b.id = p_booking_id
    and b.rider_id = p_rider_id
    and b.status = 'confirmed'
    and b.guardian_notified_at is null;
  if not found then
    return;
  end if;
  return query
  select g.phone, rp.display_name, dp.display_name, r.origin_name, r.destination_name,
         r.departs_at, v.colour || ' ' || v.make || ' ' || v.model || ', ' || v.plate
  from public.bookings b
  join public.rides r on r.id = b.ride_id
  join public.profiles rp on rp.id = b.rider_id
  join public.profiles dp on dp.id = r.driver_id
  join public.vehicles v on v.id = r.vehicle_id
  join private.guardians g on g.rider_id = b.rider_id
  where b.id = p_booking_id;
end;
$$;

create function public.claim_guardian_regular_notice(p_rider_id uuid, p_standing_booking_id uuid)
returns table (
  guardian_phone text,
  rider_name text,
  driver_name text,
  origin_name text,
  destination_name text,
  departure_time time,
  weekdays smallint[],
  car text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles where id = p_rider_id and age_group = 'minor'
  ) or not private.rider_may_book(p_rider_id) then
    return;
  end if;
  update public.standing_bookings s
  set guardian_notified_at = now()
  where s.id = p_standing_booking_id
    and s.rider_id = p_rider_id
    and s.status = 'active'
    and s.guardian_notified_at is null;
  if not found then
    return;
  end if;
  return query
  select g.phone, rp.display_name, dp.display_name, p.origin_name, p.destination_name,
         p.departure_time, s.weekdays,
         v.colour || ' ' || v.make || ' ' || v.model || ', ' || v.plate
  from public.standing_bookings s
  join public.ride_plans p on p.id = s.plan_id
  join public.profiles rp on rp.id = s.rider_id
  join public.profiles dp on dp.id = p.driver_id
  join public.vehicles v on v.id = p.vehicle_id
  join private.guardians g on g.rider_id = s.rider_id
  where s.id = p_standing_booking_id;
end;
$$;

-- Service role only: the SMS failed, so the notice may be claimed again.
create function public.release_guardian_notice(p_kind text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind = 'booking' then
    update public.bookings set guardian_notified_at = null where id = p_id;
  elsif p_kind = 'regular' then
    update public.standing_bookings set guardian_notified_at = null where id = p_id;
  else
    raise exception 'Unknown kind' using errcode = '22023';
  end if;
end;
$$;

-- Every new seat a rider asks for is checked (booking, or taking a regular
-- seat). Seats the daily job gives out from a regular seat are checked in
-- materialise_plan below, which skips riders who may no longer book.
create function private.check_rider_may_book()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_age text;
begin
  -- (Two ifs: the standing_bookings table has no standing_booking_id.)
  if tg_table_name = 'bookings' then
    if new.standing_booking_id is not null then
      return new;
    end if;
  end if;
  select age_group into v_age from public.profiles where id = new.rider_id;
  if v_age is null then
    raise exception 'Tell SameWay your age before booking' using errcode = 'SW006';
  end if;
  if not private.rider_may_book(new.rider_id) then
    raise exception 'A parent or guardian must approve you first' using errcode = 'SW005';
  end if;
  return new;
end;
$$;

create trigger bookings_check_rider
before insert on public.bookings
for each row execute function private.check_rider_may_book();

create trigger standing_bookings_check_rider
before insert on public.standing_bookings
for each row execute function private.check_rider_may_book();

-- Under-18s cannot drive.
create or replace function private.approve_driver(p_user_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_approve and exists (
    select 1 from public.profiles where id = p_user_id and age_group is distinct from 'adult'
  ) then
    raise exception 'Only people who said they are 18 or older can drive'
      using errcode = '22023';
  end if;

  update public.profiles set is_driver_approved = p_approve where id = p_user_id;
  if not found then
    raise exception 'No such user' using errcode = 'P0002';
  end if;

  if not p_approve then
    update public.ride_plans set status = 'ended'
    where driver_id = p_user_id and status <> 'ended';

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
-- 2. Reports
-- ---------------------------------------------------------------------------

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  ride_id uuid references public.rides (id) on delete set null,
  message text not null check (char_length(message) between 5 and 1000),
  -- The team marks a report handled in the dashboard.
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

create index reports_reporter_id_idx on public.reports (reporter_id);

alter table public.reports enable row level security;
revoke all on table public.reports from anon, authenticated;
grant select, insert, update, delete on table public.reports to service_role;
grant select (id, ride_id, message, handled_at, created_at) on public.reports to authenticated;
grant insert (ride_id, message) on public.reports to authenticated;

create policy "Reports: read own"
on public.reports for select
to authenticated
using (reporter_id = (select auth.uid()));

-- A report about a ride must be about one the person drives or rode on.
create policy "Reports: send own"
on public.reports for insert
to authenticated
with check (
  reporter_id = (select auth.uid())
  and (ride_id is null or private.is_ride_driver(ride_id) or private.has_booking_on_ride(ride_id))
);

-- ---------------------------------------------------------------------------
-- 3. Exact points only from 24 hours before
-- ---------------------------------------------------------------------------

create or replace function public.get_ride_points(p_ride_id uuid)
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
  v_ride public.rides;
begin
  select * into v_ride from public.rides r where r.id = p_ride_id;
  if not found then
    raise exception 'Ride not found' using errcode = 'P0002';
  end if;
  if v_ride.driver_id <> v_uid then
    if not exists (
      select 1 from public.bookings b
      where b.ride_id = p_ride_id and b.rider_id = v_uid and b.status = 'confirmed'
    ) then
      raise exception 'Ride not found' using errcode = 'P0002';
    end if;
    if v_ride.departs_at > now() + interval '24 hours' then
      raise exception 'The exact pickup point shows from 24 hours before the ride'
        using errcode = 'SW007';
    end if;
  end if;
  return query
  select v_ride.origin_lat, v_ride.origin_lng, v_ride.destination_lat, v_ride.destination_lng;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Regular seats follow the same rules
-- ---------------------------------------------------------------------------

-- The daily job only gives seats to regular riders who may still book.
create or replace function private.materialise_plan(p_plan_id uuid, p_days integer, p_revive boolean)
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
        -- For example an under-18 whose parent approval is no longer there.
        and private.rider_may_book(rider_id)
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

-- Exact points of a regular ride: for riders, only when one of their seats
-- on it leaves within 24 hours (the same rule as for one ride).
create or replace function public.get_plan_points(p_plan_id uuid)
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
  v_plan public.ride_plans;
begin
  select * into v_plan from public.ride_plans p where p.id = p_plan_id;
  if not found then
    raise exception 'Regular ride not found' using errcode = 'P0002';
  end if;
  if v_plan.driver_id <> v_uid then
    if not exists (
      select 1 from public.standing_bookings s
      where s.plan_id = p_plan_id and s.rider_id = v_uid and s.status = 'active'
    ) then
      raise exception 'Regular ride not found' using errcode = 'P0002';
    end if;
    if not exists (
      select 1 from public.bookings b
      join public.rides r on r.id = b.ride_id
      where r.plan_id = p_plan_id
        and b.rider_id = v_uid
        and b.status = 'confirmed'
        and r.departs_at > now()
        and r.departs_at <= now() + interval '24 hours'
    ) then
      raise exception 'The exact pickup point shows from 24 hours before the ride'
        using errcode = 'SW007';
    end if;
  end if;
  return query
  select v_plan.origin_lat, v_plan.origin_lng, v_plan.destination_lat, v_plan.destination_lng;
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
  public.get_plan_points(uuid),
  public.set_age_group(text),
  public.verify_guardian_code(text),
  public.my_guardian_status()
to authenticated;
grant execute on function
  public.materialise_ride_plans(integer),
  public.store_guardian_code(uuid, text, text),
  public.release_guardian_code(uuid),
  public.claim_guardian_booking_notice(uuid, uuid),
  public.claim_guardian_regular_notice(uuid, uuid),
  public.release_guardian_notice(text, uuid)
to service_role;
