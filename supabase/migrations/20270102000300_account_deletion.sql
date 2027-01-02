-- Stage 8: people can delete their SameWay account, in the app or on the
-- web page. Google Play asks for both before an app may go to testers.
--
-- The delete-account function (supabase/functions/delete-account) deletes the
-- person from Supabase Auth. Every SameWay table points back to that row with
-- "on delete cascade", so the profile, cars, rides, regular rides, bookings,
-- parent details, driver request and reports go with it. Seats the person
-- held on other drivers' rides are freed by the existing seats trigger.
--
-- One thing is refused: deleting a driver who still has riders on a coming
-- ride, on a ride under way, or on a regular ride. Those riders would be
-- left waiting at the pickup point. The driver cancels those rides or ends
-- the regular ride first (riders then see it in My trips).
--
-- Safety reports are not lost when someone deletes their account to escape
-- one: open reports that involve them are copied, with their phone number
-- and name, to private.deletion_archive and kept for 180 days.

-- ---------------------------------------------------------------------------
-- 1. How many rides with other riders someone still drives
-- ---------------------------------------------------------------------------
-- Counts rides that have not left yet or left less than 6 hours ago (the
-- trip may be under way, as rides are not marked completed), plus regular
-- rides that are not ended and hold other riders' regular seats.

create function private.coming_rides_with_riders(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select count(*)::integer
    from public.rides r
    where r.driver_id = p_user_id
      and r.status = 'scheduled'
      and r.departs_at > now() - interval '6 hours'
      and exists (
        select 1 from public.bookings b
        where b.ride_id = r.id and b.status = 'confirmed' and b.rider_id <> p_user_id
      )
  ) + (
    select count(*)::integer
    from public.ride_plans p
    where p.driver_id = p_user_id
      and p.status <> 'ended'
      and exists (
        select 1 from public.standing_bookings sb
        where sb.plan_id = p.id and sb.status = 'active' and sb.rider_id <> p_user_id
      )
  );
$$;

-- For the delete-account function, so it can give a clear answer before it
-- tries to delete. Service role only.
create function public.account_deletion_blockers(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select private.coming_rides_with_riders(p_user_id);
$$;

-- ---------------------------------------------------------------------------
-- 2. The database refuses the delete itself, whoever asks
-- ---------------------------------------------------------------------------
-- The check in the function above can be raced (a rider books a second
-- later), so the same rule runs inside the delete. A profile is only ever
-- deleted when its Supabase Auth user is, so this covers the app, the web
-- page and the Supabase dashboard.

create function private.check_profile_may_be_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Lock the person's coming rides so no one books a seat on them while
  -- the delete runs.
  perform 1 from public.rides
  where driver_id = old.id and status = 'scheduled' and departs_at > now() - interval '6 hours'
  for update;
  perform 1 from public.ride_plans
  where driver_id = old.id and status <> 'ended'
  for update;
  if private.coming_rides_with_riders(old.id) > 0 then
    raise exception 'Cancel your rides and end your regular rides with riders first'
      using errcode = 'SW010';
  end if;
  return old;
end;
$$;

create trigger profiles_check_may_be_deleted
before delete on public.profiles
for each row execute function private.check_profile_may_be_deleted();

-- ---------------------------------------------------------------------------
-- 3. Keep open safety reports
-- ---------------------------------------------------------------------------
-- The delete-account function calls archive_account_reports just before it
-- deletes someone. If open reports (not yet marked handled) involve the
-- person, it keeps a copy: their phone number and name, and each report
-- with its ride. "Involve" means they sent it, drove the ride, or had a
-- seat on the ride. The team can then still look into it and recognise the
-- number if the person signs up again. Copies go after 180 days. Nobody
-- but the service role (the team's dashboard) can read this table.

create table private.deletion_archive (
  id uuid primary key default gen_random_uuid(),
  deleted_user_id uuid not null,
  phone text,
  display_name text,
  reports jsonb not null,
  deleted_at timestamptz not null default now()
);

alter table private.deletion_archive enable row level security;
revoke all on table private.deletion_archive from public, anon, authenticated;
grant select, delete on table private.deletion_archive to service_role;

create function public.archive_account_reports(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reports jsonb;
begin
  select jsonb_agg(jsonb_build_object(
      'report_id', rep.id,
      'message', rep.message,
      'reported_at', rep.created_at,
      'role', case
        when rep.reporter_id = p_user_id then 'sent the report'
        when r.driver_id = p_user_id then 'drove the ride'
        else 'had a seat on the ride' end,
      'ride', case when r.id is null then null else jsonb_build_object(
        'departs_at', r.departs_at,
        'from', r.origin_name,
        'to', r.destination_name) end
    ) order by rep.created_at)
  into v_reports
  from public.reports rep
  left join public.rides r on r.id = rep.ride_id
  where rep.handled_at is null
    and (
      rep.reporter_id = p_user_id
      or r.driver_id = p_user_id
      or exists (
        select 1 from public.bookings b where b.ride_id = r.id and b.rider_id = p_user_id
      )
    );

  if v_reports is null then
    return false;
  end if;

  insert into private.deletion_archive (deleted_user_id, phone, display_name, reports)
  select p_user_id, u.phone, p.display_name, v_reports
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = p_user_id;
  return true;
end;
$$;

create function private.purge_deletion_archive()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.deletion_archive where deleted_at < now() - interval '180 days';
$$;

-- Nightly at 03:00, where pg_cron exists (see the post-a-ride migration).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule(
      'sameway-purge-deletion-archive',
      '0 3 * * *',
      'select private.purge_deletion_archive()'
    );
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Rights
-- ---------------------------------------------------------------------------

revoke execute on function private.coming_rides_with_riders(uuid) from public, anon, authenticated;
revoke execute on function public.account_deletion_blockers(uuid) from public, anon, authenticated;
revoke execute on function private.check_profile_may_be_deleted() from public, anon, authenticated;
revoke execute on function public.archive_account_reports(uuid) from public, anon, authenticated;
revoke execute on function private.purge_deletion_archive() from public, anon, authenticated;
grant execute on function public.account_deletion_blockers(uuid) to service_role;
grant execute on function public.archive_account_reports(uuid) to service_role;
