import { supabase } from '@/lib/supabase';
import { formatDeparture } from '@/lib/time';

// Safety: parent approval for riders under 18, reports to the SameWay team
// and the text a rider shares with family before a trip.

export type GuardianStatus = { phone_hint: string; approved: boolean; code_waiting: boolean };

/** Ghana's emergency numbers. 112 reaches police, fire and ambulance. */
export const EMERGENCY_NUMBERS = [
  { label: 'All emergencies', number: '112' },
  { label: 'Police', number: '191' },
  { label: 'Ambulance', number: '193' },
  { label: 'Fire', number: '192' },
] as const;

function check<T>({ data, error }: { data: unknown; error: unknown }): T {
  if (error) throw error;
  return data as T;
}

export async function getGuardianStatus(): Promise<GuardianStatus | null> {
  const rows = check<GuardianStatus[]>(await supabase.rpc('my_guardian_status'));
  return rows[0] ?? null;
}

export class SmsLimitError extends Error {}

/** Texts a 6-digit code to the parent's number (+233 form). */
export async function sendGuardianCode(phone: string): Promise<void> {
  const { error } = await supabase.functions.invoke('guardian', {
    body: { action: 'send-code', phone },
  });
  if (!error) return;
  const status = (error as { context?: { status?: number } }).context?.status;
  if (status === 429) throw new SmsLimitError('Too many codes');
  throw error;
}

/** True if the code was right. */
export async function verifyGuardianCode(code: string): Promise<boolean> {
  return check<boolean>(await supabase.rpc('verify_guardian_code', { p_code: code }));
}

const NOTICE_RETRY_MS = 30_000;

/**
 * Asks SameWay to text the parent of an under-18 about a new booking or a
 * new regular seat. Does nothing for adults. Tries once more after 30
 * seconds if it fails. Never throws: the booking is already made.
 */
export async function notifyGuardian(
  kind: 'booking' | 'regular',
  id: string,
  retryAfterMs: number = NOTICE_RETRY_MS,
): Promise<void> {
  const body =
    kind === 'booking'
      ? { action: 'notify-booking', bookingId: id }
      : { action: 'notify-regular', standingBookingId: id };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error } = await supabase.functions.invoke('guardian', { body });
      if (!error) return;
    } catch {
      // Try again below.
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
  }
}

export async function sendReport(message: string, rideId: string | null): Promise<void> {
  check(await supabase.from('reports').insert({ message: message.trim(), ride_id: rideId }));
}

/** What a rider sends to family or a friend before a trip. */
export function tripShareText(trip: {
  riderName: string | null;
  driverName: string | null;
  origin: string;
  destination: string;
  departsAt: string;
  car: { colour: string; make: string; model: string; plate: string } | null;
}): string {
  const who = trip.riderName ? `${trip.riderName} is` : 'I am';
  const car = trip.car
    ? ` The car is a ${trip.car.colour} ${trip.car.make} ${trip.car.model}, plate ${trip.car.plate}.`
    : '';
  return `${who} riding with SameWay: ${trip.origin} to ${trip.destination}, ${formatDeparture(trip.departsAt)} (Accra time). Driver: ${trip.driverName ?? 'a SameWay driver'}.${car}`;
}
