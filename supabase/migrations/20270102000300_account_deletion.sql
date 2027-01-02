-- Stage 8: people can delete their SameWay account, in the app or on the
-- web page. Google Play asks for both before an app may go to testers.
--
-- The delete-account function (supabase/functions/delete-account) deletes the
-- person from Supabase Auth. Every SameWay table points back to that row with
-- "on delete cascade", so the profile, cars, rides, regular rides, bookings,
-- parent details, driver request and reports go with it. Seats the person
-- held on other drivers' rides are freed by the existing seats trigger.
--
-- One thing is refused: deleting a driver who still has riders booked on a
-- coming ride. Those riders would be left waiting at the pickup point. The
-- driver cancels those rides first (riders then see "cancelled" in My trips).

-- ---------------------------------------------------------------------------
-- 1. How many coming rides with booked riders someone still drives
-- ---------------------------------------------------------------------------

create function private.coming_rides_with_riders(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.rides r
  where r.driver_id = p_user_id
    and r.status = 'scheduled'
    and r.departs_at > now()
    and exists (
      select 1 from public.bookings b
      where b.ride_id = r.id and b.status = 'confirmed' and b.rider_id <> p_user_id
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
  where driver_id = old.id and status = 'scheduled' and departs_at > now()
  for update;
  if private.coming_rides_with_riders(old.id) > 0 then
    raise exception 'Cancel your coming rides with booked riders first'
      using errcode = 'SW010';
  end if;
  return old;
end;
$$;

create trigger profiles_check_may_be_deleted
before delete on public.profiles
for each row execute function private.check_profile_may_be_deleted();

-- ---------------------------------------------------------------------------
-- 3. Rights
-- ---------------------------------------------------------------------------

revoke execute on function private.coming_rides_with_riders(uuid) from public, anon, authenticated;
revoke execute on function public.account_deletion_blockers(uuid) from public, anon, authenticated;
revoke execute on function private.check_profile_may_be_deleted() from public, anon, authenticated;
grant execute on function public.account_deletion_blockers(uuid) to service_role;
