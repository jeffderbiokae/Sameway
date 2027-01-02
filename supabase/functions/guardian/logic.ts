// The parts of the guardian function that do not depend on Deno, so the
// normal app tests (npm test) can check them. index.ts wires them together.

export type GuardianRequest =
  | { action: 'send-code'; phone: string }
  | { action: 'notify-booking'; bookingId: string }
  | { action: 'notify-regular'; standingBookingId: string };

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
  if (
    b.action === 'notify-regular' &&
    typeof b.standingBookingId === 'string' &&
    UUID.test(b.standingBookingId)
  ) {
    return { action: 'notify-regular', standingBookingId: b.standingBookingId };
  }
  return null;
}

/** A 6-digit code from a secure random source. */
export function makeCode(random: (array: Uint32Array) => Uint32Array): string {
  const [n] = random(new Uint32Array(1));
  return String((n ?? 0) % 1_000_000).padStart(6, '0');
}

/**
 * Keeps text that users typed (names, place names) safe and short inside an
 * SMS: letters, spaces, apostrophes and dashes only, so nobody can slip a phone number with
 * instructions, or a link, into a message that comes from SameWay.
 */
function cleanText(text: string | null | undefined, fallback: string, max = 30): string {
  const clean = (text ?? '')
    .replace(/[^\p{L} '-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
  return clean || fallback;
}

/** Car details keep digits and dashes, for the plate. */
function cleanCar(car: string | null | undefined): string {
  return (car ?? '')
    .replace(/[^\p{L}\p{N} ,-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

export function buildCodeMessage(riderName: string | null | undefined, code: string): string {
  const name = cleanText(riderName, 'Your child');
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

export type RegularNotice = Omit<BookingNotice, 'departs_at'> & {
  departure_time: string;
  weekdays: number[];
};

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = [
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
];

/** "Mon 4 Jan 06:30" in Accra time (UTC+0). */
export function formatAccraTime(iso: string): string {
  const d = new Date(iso);
  const day = DAY_NAMES[(d.getUTCDay() + 6) % 7];
  return `${day} ${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]} ${d.toISOString().slice(11, 16)}`;
}

function route(origin: string, destination: string): string {
  return `${cleanText(origin, 'pickup', 40)} to ${cleanText(destination, 'drop-off', 40)}`;
}

function carLine(car: string | null): string {
  const clean = cleanCar(car);
  return clean ? ` Car: ${clean}.` : '';
}

export function buildBookingMessage(n: BookingNotice): string {
  const rider = cleanText(n.rider_name, 'Your child');
  const driver = cleanText(n.driver_name, 'a SameWay driver');
  return `SameWay: ${rider} booked a seat with ${driver}, ${formatAccraTime(n.departs_at)}, ${route(n.origin_name, n.destination_name)}.${carLine(n.car)}`;
}

export function buildRegularMessage(n: RegularNotice): string {
  const rider = cleanText(n.rider_name, 'Your child');
  const driver = cleanText(n.driver_name, 'a SameWay driver');
  const days = [...n.weekdays]
    .sort((a, b) => a - b)
    .map((d) => DAY_NAMES[d - 1])
    .join(', ');
  return `SameWay: ${rider} took a regular seat with ${driver}, ${days} at ${n.departure_time.slice(0, 5)}, ${route(n.origin_name, n.destination_name)}.${carLine(n.car)}`;
}
