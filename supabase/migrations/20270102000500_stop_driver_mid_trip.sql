-- Stage 10: stopping an unsafe driver also stops a ride under way.
--
-- Until now, private.approve_driver(id, false) cancelled only rides that had
-- not left yet. A ride that left a few minutes earlier stayed on, and the
-- driver could keep sharing their position with the riders. Now it also
-- cancels rides that left within the trip-sharing time (3 hours), so the
-- riders' seats are cancelled, the position is deleted (by the trigger in
-- the live location migration) and the riders see it in My trips. The team
-- still calls those riders.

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
      and r.departs_at > now() - private.trip_sharing_hours()
      and b.status = 'confirmed';
    update public.rides set status = 'cancelled'
    where driver_id = p_user_id and status = 'scheduled'
      and departs_at > now() - private.trip_sharing_hours();
  end if;

  insert into public.driver_requests (user_id, usual_route, status)
  values (p_user_id, 'Added by the SameWay team',
          case when p_approve then 'approved' else 'declined' end::public.driver_request_status)
  on conflict (user_id) do update
    set status = excluded.status;
end;
$$;

revoke execute on function private.approve_driver(uuid, boolean) from public, anon, authenticated;
