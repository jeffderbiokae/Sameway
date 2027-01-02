import { randomUUID } from 'expo-crypto';

import { supabase } from '@/lib/supabase';
import type { Place } from '@/lib/places';
import type { Weekday } from '@/lib/time';

// Everything a rider does: find rides, book and cancel seats, and take a
// regular seat on a driver's regular ride. Seats change only through the
// database's booking functions, which lock the ride so two people can never
// take the last seat at once.

type Driver = { display_name: string } | null;

export type FoundRide = {
  id: string;
  plan_id: string | null;
  origin_name: string;
  destination_name: string;
  origin_area_lat: number;
  origin_area_lng: number;
  destination_area_lat: number;
  destination_area_lng: number;
  departs_at: string;
  seats_offered: number;
  seats_booked: number;
  price_per_seat_pesewas: number;
  status: 'scheduled' | 'cancelled' | 'completed';
  /** Set when the driver pressed "On my way" (stage 9). */
  trip_started_at?: string | null;
  /** Set when the driver pressed "Everyone picked up". */
  riders_picked_up_at?: string | null;
  driver_id: string;
  driver: Driver;
};

export type FoundPlan = {
  id: string;
  origin_name: string;
  destination_name: string;
  origin_area_lat: number;
  origin_area_lng: number;
  destination_area_lat: number;
  destination_area_lng: number;
  departure_time: string;
  weekdays: number[];
  seats_offered: number;
  price_per_seat_pesewas: number;
  status: 'active' | 'paused' | 'ended';
  driver_id: string;
  driver: Driver;
};

export type MyBooking = {
  id: string;
  seats: number;
  status: 'confirmed' | 'cancelled_by_rider' | 'cancelled_by_driver';
  standing_booking_id: string | null;
  ride: FoundRide | null;
};

export type MyRegularSeat = {
  id: string;
  seats: number;
  weekdays: number[];
  status: 'active' | 'ended';
  plan: FoundPlan | null;
};

export type Car = { make: string; model: string; colour: string; plate: string };
export type Points = {
  origin_lat: number;
  origin_lng: number;
  destination_lat: number;
  destination_lng: number;
};

const AREA = 'origin_area_lat, origin_area_lng, destination_area_lat, destination_area_lng';
export const RIDE_COLUMNS = `id, plan_id, origin_name, destination_name, ${AREA}, departs_at, seats_offered, seats_booked, price_per_seat_pesewas, status, trip_started_at, riders_picked_up_at, driver_id, driver:profiles!rides_driver_id_fkey(display_name)`;
export const PLAN_COLUMNS = `id, origin_name, destination_name, ${AREA}, departure_time, weekdays, seats_offered, price_per_seat_pesewas, status, driver_id, driver:profiles!ride_plans_driver_id_fkey(display_name)`;

// How far from the chosen places a ride may start and end: about 3 km.
// Areas are rounded to 0.01 degree (about 1.1 km), so this is 3 steps.
export const NEAR_DEGREES = 0.03;

function check<T>({ data, error }: { data: unknown; error: unknown }): T {
  if (error) throw error;
  return data as T;
}

/** Numbers from the database come back as strings; make them numbers. */
function withNumbers<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = { ...row };
  for (const key of Object.keys(out)) {
    if (key.endsWith('_lat') || key.endsWith('_lng')) out[key] = Number(out[key]);
  }
  return out as T;
}

/** Rough distance in km, good enough to sort rides by how close they start. */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const kmPerDegree = 111.32;
  const x = (bLng - aLng) * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180));
  const y = bLat - aLat;
  return Math.sqrt(x * x + y * y) * kmPerDegree;
}

function closeness(row: FoundRide | FoundPlan, from: Place, to: Place) {
  return (
    distanceKm(row.origin_area_lat, row.origin_area_lng, from.lat, from.lng) +
    distanceKm(row.destination_area_lat, row.destination_area_lng, to.lat, to.lng)
  );
}

type Query = {
  gte: (c: string, v: number | string) => Query;
  lte: (c: string, v: number | string) => Query;
};

function near<Q extends Query>(q: Q, from: Place, to: Place): Q {
  return q
    .gte('origin_area_lat', from.lat - NEAR_DEGREES)
    .lte('origin_area_lat', from.lat + NEAR_DEGREES)
    .gte('origin_area_lng', from.lng - NEAR_DEGREES)
    .lte('origin_area_lng', from.lng + NEAR_DEGREES)
    .gte('destination_area_lat', to.lat - NEAR_DEGREES)
    .lte('destination_area_lat', to.lat + NEAR_DEGREES)
    .gte('destination_area_lng', to.lng - NEAR_DEGREES)
    .lte('destination_area_lng', to.lng + NEAR_DEGREES) as Q;
}

/**
 * Rides on one Accra day that start near `from` and end near `to`, soonest
 * first. Rides that already left or are full are left out.
 */
export async function findRides(
  from: Place,
  to: Place,
  day: string,
  userId: string,
  now: Date = new Date(),
): Promise<FoundRide[]> {
  const dayStart = new Date(`${day}T00:00:00Z`);
  const start = new Date(Math.max(dayStart.getTime(), now.getTime())).toISOString();
  const end = new Date(dayStart.getTime() + 86_400_000).toISOString();
  const query = supabase
    .from('rides')
    .select(RIDE_COLUMNS)
    .eq('status', 'scheduled')
    .neq('driver_id', userId)
    .gt('departs_at', start)
    .lt('departs_at', end);
  const rows = check<FoundRide[]>(await near(query, from, to).order('departs_at').limit(50));
  return rows.map(withNumbers).filter((r) => r.seats_booked < r.seats_offered);
}

/** Regular rides between the two places, closest first. */
export async function findPlans(from: Place, to: Place, userId: string): Promise<FoundPlan[]> {
  const query = supabase
    .from('ride_plans')
    .select(PLAN_COLUMNS)
    .eq('status', 'active')
    .neq('driver_id', userId);
  const rows = check<FoundPlan[]>(await near(query, from, to).order('departure_time').limit(30));
  return rows.map(withNumbers).sort((a, b) => closeness(a, from, to) - closeness(b, from, to));
}

export async function getRide(rideId: string): Promise<FoundRide | null> {
  const row = check<FoundRide | null>(
    await supabase.from('rides').select(RIDE_COLUMNS).eq('id', rideId).maybeSingle(),
  );
  return row ? withNumbers(row) : null;
}

export async function getPlan(planId: string): Promise<FoundPlan | null> {
  const row = check<FoundPlan | null>(
    await supabase.from('ride_plans').select(PLAN_COLUMNS).eq('id', planId).maybeSingle(),
  );
  return row ? withNumbers(row) : null;
}

/** A new id for one press of "Book". Sent again unchanged on a retry. */
export function newRequestId(): string {
  return randomUUID();
}

export async function bookSeat(rideId: string, seats: number, requestId: string) {
  return check<{ id: string }>(
    await supabase
      .rpc('book_seat', { p_ride_id: rideId, p_seats: seats, p_client_request_id: requestId })
      .single(),
  );
}

export async function cancelBooking(bookingId: string): Promise<void> {
  check(await supabase.rpc('cancel_booking', { p_booking_id: bookingId }));
}

export async function joinPlan(planId: string, seats: number, weekdays: readonly Weekday[]) {
  return check<{ id: string }>(
    await supabase
      .rpc('join_ride_plan', {
        p_plan_id: planId,
        p_seats: seats,
        p_weekdays: [...weekdays].sort(),
      })
      .single(),
  );
}

export async function leavePlan(standingBookingId: string): Promise<void> {
  check(await supabase.rpc('leave_ride_plan', { p_standing_booking_id: standingBookingId }));
}

/** The rider's seats on rides that have not left more than 2 hours ago. */
export async function listMyBookings(userId: string, now: Date = new Date()): Promise<MyBooking[]> {
  const since = new Date(now.getTime() - 2 * 3_600_000).toISOString();
  const rows = check<MyBooking[]>(
    await supabase
      .from('bookings')
      .select(`id, seats, status, standing_booking_id, ride:rides!inner(${RIDE_COLUMNS})`)
      .eq('rider_id', userId)
      .gte('ride.departs_at', since)
      .order('created_at', { ascending: false })
      .limit(50),
  );
  return rows
    .map((b) => ({ ...b, ride: b.ride ? withNumbers(b.ride) : null }))
    .sort((a, b) => (a.ride?.departs_at ?? '').localeCompare(b.ride?.departs_at ?? ''));
}

export async function listMyRegularSeats(userId: string): Promise<MyRegularSeat[]> {
  const rows = check<MyRegularSeat[]>(
    await supabase
      .from('standing_bookings')
      .select(`id, seats, weekdays, status, plan:ride_plans(${PLAN_COLUMNS})`)
      .eq('rider_id', userId)
      .eq('status', 'active'),
  );
  return rows.map((s) => ({ ...s, plan: s.plan ? withNumbers(s.plan) : null }));
}

/** The exact start and end points. Only works once the rider has a seat. */
export async function getRidePoints(rideId: string): Promise<Points> {
  const row = check<Points>(await supabase.rpc('get_ride_points', { p_ride_id: rideId }).single());
  return withNumbers(row);
}

/** The driver's car. Only visible once the rider has a seat. */
export async function getCar(rideId: string): Promise<Car | null> {
  const { data, error } = await supabase
    .from('rides')
    .select('vehicle:vehicles(make, model, colour, plate)')
    .eq('id', rideId)
    .maybeSingle();
  if (error) throw error;
  return (data as { vehicle: Car | null } | null)?.vehicle ?? null;
}
