import { supabase } from '@/lib/supabase';
import type { Place } from '@/lib/places';
import type { Weekday } from '@/lib/time';

// Everything a driver does: ask to drive, add a car, post rides, and see
// or cancel what they posted. Every call is checked again by the database
// rules, so these functions only save the app from sending bad requests.

export type DriverRequest = { status: 'pending' | 'approved' | 'declined'; usual_route: string };
export type DriverStatus = { approved: boolean; request: DriverRequest | null };

export type Vehicle = {
  id: string;
  make: string;
  model: string;
  colour: string;
  plate: string;
  passenger_seats: number;
};

export type MyRide = {
  id: string;
  plan_id: string | null;
  origin_name: string;
  destination_name: string;
  departs_at: string;
  seats_offered: number;
  seats_booked: number;
  price_per_seat_pesewas: number;
  status: 'scheduled' | 'cancelled' | 'completed';
  trip_started_at: string | null;
  riders_picked_up_at: string | null;
};

export type MyPlan = {
  id: string;
  origin_name: string;
  destination_name: string;
  departure_time: string;
  weekdays: number[];
  seats_offered: number;
  price_per_seat_pesewas: number;
  status: 'active' | 'paused' | 'ended';
};

export type RiderOnRide = {
  id: string;
  ride_id: string;
  seats: number;
  rider: { display_name: string } | null;
};

const VEHICLE_COLUMNS = 'id, make, model, colour, plate, passenger_seats';
const RIDE_COLUMNS =
  'id, plan_id, origin_name, destination_name, departs_at, seats_offered, seats_booked, price_per_seat_pesewas, status, trip_started_at, riders_picked_up_at';
const PLAN_COLUMNS =
  'id, origin_name, destination_name, departure_time, weekdays, seats_offered, price_per_seat_pesewas, status';

function check<T>({ data, error }: { data: unknown; error: unknown }): T {
  if (error) throw error;
  return data as T;
}

export async function getDriverStatus(userId: string): Promise<DriverStatus> {
  const [profile, request] = await Promise.all([
    supabase.from('profiles').select('is_driver_approved').eq('id', userId).single(),
    supabase
      .from('driver_requests')
      .select('status, usual_route')
      .eq('user_id', userId)
      .maybeSingle(),
  ]);
  const p = check<{ is_driver_approved: boolean }>(profile);
  return { approved: p.is_driver_approved, request: check<DriverRequest | null>(request) };
}

export async function sendDriverRequest(userId: string, usualRoute: string): Promise<void> {
  check(
    await supabase
      .from('driver_requests')
      .insert({ user_id: userId, usual_route: usualRoute.trim() }),
  );
}

export async function listMyVehicles(userId: string): Promise<Vehicle[]> {
  return check<Vehicle[]>(
    await supabase
      .from('vehicles')
      .select(VEHICLE_COLUMNS)
      .eq('owner_id', userId)
      .order('created_at'),
  );
}

export type NewVehicle = Omit<Vehicle, 'id'>;

export async function addVehicle(userId: string, car: NewVehicle): Promise<Vehicle> {
  return check<Vehicle>(
    await supabase
      .from('vehicles')
      .insert({ owner_id: userId, ...car })
      .select(VEHICLE_COLUMNS)
      .single(),
  );
}

type RouteAndPrice = {
  vehicleId: string;
  from: Place;
  to: Place;
  seats: number;
  pricePesewas: number;
};

function routeColumns(userId: string, r: RouteAndPrice) {
  return {
    driver_id: userId,
    vehicle_id: r.vehicleId,
    origin_name: r.from.name,
    origin_lat: r.from.lat,
    origin_lng: r.from.lng,
    destination_name: r.to.name,
    destination_lat: r.to.lat,
    destination_lng: r.to.lng,
    seats_offered: r.seats,
    price_per_seat_pesewas: r.pricePesewas,
  };
}

/** Post a ride that happens once. */
export async function postRide(
  userId: string,
  ride: RouteAndPrice & { departsAt: Date },
): Promise<void> {
  check(
    await supabase
      .from('rides')
      .insert({ ...routeColumns(userId, ride), departs_at: ride.departsAt.toISOString() }),
  );
}

/**
 * Post a regular ride. The database makes its rides for the next 7 days
 * straight away, and then every night.
 */
export async function postPlan(
  userId: string,
  plan: RouteAndPrice & { time: string; weekdays: readonly Weekday[]; startsOn: string },
): Promise<void> {
  check(
    await supabase.from('ride_plans').insert({
      ...routeColumns(userId, plan),
      departure_time: plan.time,
      weekdays: [...plan.weekdays].sort(),
      starts_on: plan.startsOn,
    }),
  );
}

/** Rides the driver posted that have not left more than 2 hours ago. */
export async function listMyRides(userId: string, now: Date = new Date()): Promise<MyRide[]> {
  const since = new Date(now.getTime() - 2 * 3_600_000).toISOString();
  return check<MyRide[]>(
    await supabase
      .from('rides')
      .select(RIDE_COLUMNS)
      .eq('driver_id', userId)
      .eq('status', 'scheduled')
      .gte('departs_at', since)
      .order('departs_at')
      .limit(50),
  );
}

export async function listMyPlans(userId: string): Promise<MyPlan[]> {
  return check<MyPlan[]>(
    await supabase
      .from('ride_plans')
      .select(PLAN_COLUMNS)
      .eq('driver_id', userId)
      .neq('status', 'ended')
      .order('departure_time'),
  );
}

/** Riders with a seat on these rides, with the names they chose. */
export async function listRidersOnRides(rideIds: string[]): Promise<RiderOnRide[]> {
  if (rideIds.length === 0) return [];
  return check<RiderOnRide[]>(
    await supabase
      .from('bookings')
      .select('id, ride_id, seats, rider:profiles!bookings_rider_id_fkey(display_name)')
      .in('ride_id', rideIds)
      .eq('status', 'confirmed'),
  );
}

export async function cancelRide(rideId: string): Promise<void> {
  check(await supabase.rpc('cancel_ride', { p_ride_id: rideId }));
}

export async function setPlanStatus(planId: string, status: 'active' | 'paused' | 'ended') {
  check(await supabase.from('ride_plans').update({ status }).eq('id', planId));
}
