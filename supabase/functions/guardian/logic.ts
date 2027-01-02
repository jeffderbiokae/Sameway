// The parts of the guardian function that do not depend on Deno, so the
// normal app tests (npm test) can check them. index.ts wires them together.

export type GuardianRequest =
  { action: 'send-code'; phone: string } | { action: 'notify-booking'; bookingId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads and checks the request body. Null if it is not one we accept. */
export function parseRequest(body: unknown): GuardianRequest | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (b.action === 'send-code' && typeof b.phone === 'string' && /^\+233[25]\d{8}$/.test(b.phone)) {
    return { action: 'send-code', phone: b.phone };
  }
  if (b.action === 'notify-booking' && typeof b.bookingId === 'string' && UUID.test(b.bookingId)) {
    return { action: 'notify-booking', bookingId: b.bookingId };
  }
  return null;
}

/** A 6-digit code from a secure random source. */
export function makeCode(random: (array: Uint32Array) => Uint32Array): string {
  const [n] = random(new Uint32Array(1));
  return String((n ?? 0) % 1_000_000).padStart(6, '0');
}

/** Keeps a name safe and short inside an SMS. */
function cleanName(name: string | null | undefined, fallback: string): string {
  const clean = (name ?? '')
    .replace(/[^\p{L}\p{N} '.-]/gu, '')
    .trim()
    .slice(0, 30);
  return clean || fallback;
}

export function buildCodeMessage(riderName: string | null, code: string): string {
  const name = cleanName(riderName, 'Your child');
  return `SameWay: ${name} asks you, as parent or guardian, to let them book shared rides. If you agree, give them this code: ${code}. If not, ignore this SMS.`;
}

export type BookingNotice = {
  rider_name: string | null;
  driver_name: string | null;
  origin_name: string;
  destination_name: string;
  departs_at: string;
  car: string | null;
};

/** "Mon 4 Jan 06:30" in Accra time (UTC+0). */
export function formatAccraTime(iso: string): string {
  const d = new Date(iso);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
  const month = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ][d.getUTCMonth()];
  return `${day} ${d.getUTCDate()} ${month} ${d.toISOString().slice(11, 16)}`;
}

export function buildBookingMessage(n: BookingNotice): string {
  const rider = cleanName(n.rider_name, 'Your child');
  const driver = cleanName(n.driver_name, 'a SameWay driver');
  const car = n.car ? ` Car: ${n.car}.` : '';
  return `SameWay: ${rider} booked a seat with ${driver}, ${formatAccraTime(n.departs_at)}, ${n.origin_name} to ${n.destination_name}.${car}`;
}
