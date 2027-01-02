import { distanceKm } from '@/lib/rider';
import { supabase } from '@/lib/supabase';

// The live part of a trip (stage 9): the driver presses "On my way", their
// phone shares its position about every 10 seconds, and riders see how far
// away the driver is. Sharing stops at "Everyone picked up", when the ride
// is cancelled, or 3 hours after "On my way". Only the latest position is
// kept, and it is deleted when sharing stops.

export type TripState = 'waiting' | 'on_the_way' | 'done';
export type DriverLocation = {
  state: TripState;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  updated_at: string | null;
};

/** How often the driver's phone sends its position, and riders check. */
export const SHARE_EVERY_MS = 10_000;
/** "On my way" works from this long before the ride leaves. */
export const START_BEFORE_MS = 2 * 3_600_000;

function check<T>({ data, error }: { data: unknown; error: unknown }): T {
  if (error) throw error;
  return data as T;
}

export async function startTrip(rideId: string): Promise<void> {
  check(await supabase.rpc('start_trip', { p_ride_id: rideId }));
}

/** False once sharing has ended, so the phone stops sending. */
export async function shareLocation(
  rideId: string,
  lat: number,
  lng: number,
  accuracy: number | null,
): Promise<boolean> {
  return check<boolean>(
    await supabase.rpc('share_location', {
      p_ride_id: rideId,
      p_lat: lat,
      p_lng: lng,
      p_accuracy_m: accuracy === null ? null : Math.round(accuracy),
    }),
  );
}

export async function finishPickup(rideId: string): Promise<void> {
  check(await supabase.rpc('finish_pickup', { p_ride_id: rideId }));
}

export async function getDriverLocation(rideId: string): Promise<DriverLocation> {
  const rows = check<DriverLocation[]>(
    await supabase.rpc('get_driver_location', { p_ride_id: rideId }),
  );
  const row = rows[0];
  return {
    state: row?.state ?? 'waiting',
    lat: row?.lat == null ? null : Number(row.lat),
    lng: row?.lng == null ? null : Number(row.lng),
    accuracy_m: row?.accuracy_m ?? null,
    updated_at: row?.updated_at ?? null,
  };
}

/** "about 300 m" or "about 1.2 km". */
export function describeDistance(km: number): string {
  if (km < 0.1) return 'less than 100 m';
  if (km < 1) return `about ${Math.round(km * 10) * 100} m`;
  if (km < 10) return `about ${km.toFixed(1)} km`;
  return `about ${Math.round(km)} km`;
}

/** "just now", "1 minute ago", "5 minutes ago". */
export function describeAge(updatedAt: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(updatedAt).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
}

/** After this long without news, the position is shown as old. */
const STALE_MS = 2 * 60_000;

/** The line a rider sees about their driver. */
export function riderTripLine(
  loc: DriverLocation,
  pickup: { lat: number; lng: number } | null,
  now: Date = new Date(),
): string {
  if (loc.state === 'done') return 'Your driver has finished picking up riders.';
  if (loc.state === 'waiting') return 'Your driver has not set off yet.';
  if (loc.lat === null || loc.lng === null || !loc.updated_at) {
    return 'Your driver is on the way. Their position shows here soon.';
  }
  const age = describeAge(loc.updated_at, now);
  const stale = now.getTime() - new Date(loc.updated_at).getTime() > STALE_MS;
  const where = pickup
    ? `${describeDistance(distanceKm(loc.lat, loc.lng, pickup.lat, pickup.lng))} from the pickup point`
    : 'on the way';
  return stale
    ? `Your driver was ${where} ${age}. Their phone may have lost signal.`
    : `Your driver is ${where} (${age}).`;
}

/** True when the driver may press "On my way" for a ride. */
export function canStartTrip(departsAt: string, now: Date = new Date()): boolean {
  const t = new Date(departsAt).getTime();
  return t - now.getTime() <= START_BEFORE_MS && now.getTime() - t <= 3 * 3_600_000;
}
