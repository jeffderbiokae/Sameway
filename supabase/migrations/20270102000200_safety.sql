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
  -- The parent's number, +233 form.
  phone text not null check (phone ~ '^\+233[25][0-9]{8}$'),
  -- SHA-256 of the rider id and the code. The code itself is never stored.
  code_hash bytea,
  code_expires_at timestamptz,
  -- When each of the last codes was sent, to limit how many SMS one person
  -- can make SameWay send.
  codes_sent_at timestamptz[] not null default '{}',
  wrong_tries smallint not null default 0,
  approved_at timestamptz,
  created_at timestamptz not null default now()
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

  insert into private.guardians (rider_id, phone, code_hash, code_expires_at, codes_sent_at)
  values (
    p_rider_id, p_phone, private.guardian_code_hash(p_rider_id, p_code),
    now() + interval '15 minutes', array[now()]
  )
  on conflict (rider_id) do update
    set phone = excluded.phone,
        code_hash = excluded.code_hash,
        code_expires_at = excluded.code_expires_at,
        codes_sent_at = v_recent || now(),
        wrong_tries = 0,
        -- A new number must be approved again.
        approved_at = case
          when private.guardians.phone = excluded.phone then private.guardians.approved_at
        end;
  return true;
end;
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
  set approved_at = now(), code_hash = null, code_expires_at = null, wrong_tries = 0
  where rider_id = v_uid;
  return true;
end;
$$;

-- What the rider's own screen shows. The number is partly hidden.
create function public.my_guardian_status()
returns table (phone_hint text, approved boolean, code_waiting boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    left(g.phone, 7) || '****' || right(g.phone, 2),
    g.approved_at is not null,
    g.code_hash is not null and g.code_expires_at > now()
  from private.guardians g
  where g.rider_id = (select auth.uid());
$$;

-- Used by the "guardian" function to text the parent about a booking, once
-- per booking. Returns nothing unless the booking is the caller's own, they
-- are an approved under-18, and no notice was sent for it yet.
alter table public.bookings add column guardian_notified_at timestamptz;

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
  update public.bookings b
  set guardian_notified_at = now()
  where b.id = p_booking_id
    and b.rider_id = p_rider_id
    and b.status = 'confirmed'
    and b.guardian_notified_at is null
    and exists (
      select 1 from private.guardians g
      join public.profiles p on p.id = g.rider_id
      where g.rider_id = p_rider_id and g.approved_at is not null and p.age_group = 'minor'
    );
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

-- Every new seat is checked: the rider must have answered the age question,
-- and an under-18 needs an approved parent. Seats given out automatically
-- from a regular seat were checked when the rider took the regular seat.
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
  if v_age = 'minor' and not exists (
    select 1 from private.guardians where rider_id = new.rider_id and approved_at is not null
  ) then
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
  public.claim_guardian_booking_notice(uuid, uuid)
to service_role;
