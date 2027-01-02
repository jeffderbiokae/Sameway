// Plain messages for errors from the database. The full error never reaches
// the screen, so nothing technical or private is shown.

type DbError = { code?: string; message?: string };

const MESSAGES: Record<string, string> = {
  SW001: 'This ride is not taking bookings any more.',
  SW002: 'Not enough seats left.',
  SW003: 'You already have a seat on this ride.',
  SW004: 'You cannot book your own ride.',
  SW005:
    'A parent or guardian must approve you before you can book. Open Parent approval on the home screen.',
  SW006: 'Tell SameWay your age first. Sign out and in again to answer.',
  SW007: 'The exact pickup point shows from 24 hours before the ride.',
  SW008: 'Your age is already saved. Ask the SameWay team to change it.',
  SW009: 'No code is waiting, or too many wrong codes. Send a new code.',
  SW010: 'Cancel your coming rides and end your regular rides with riders first, so they are told.',
  SW011: 'On my way works from 2 hours before the ride until 3 hours after.',
  '23505': 'That is already saved.',
  '42501': 'You are not allowed to do that.',
  P0002: 'That could not be found. It may have been cancelled.',
  '22023': 'Something in the form is not allowed. Check it and try again.',
};

// Database rule messages that are written for people and safe to show.
const SAFE_CHECK_MESSAGES = [
  /^More seats offered than this car has$/,
  /^Rides or regular rides offer \d+ seats in this car$/,
  /^Regular riders already hold \d+ seats on this ride$/,
  /^An ended regular ride cannot be restarted\. Make a new one\.$/,
];

export function dataErrorMessage(error: unknown): string {
  if (isNetworkError(error)) {
    return 'No connection. Check your mobile data or Wi-Fi and try again.';
  }
  const { code, message } = (error ?? {}) as DbError;
  if (code === '23514' && message && SAFE_CHECK_MESSAGES.some((re) => re.test(message))) {
    return `${message}.`.replace(/\.\.$/, '.');
  }
  if (code === '23514') return 'Something in the form is not allowed. Check it and try again.';
  if (code && MESSAGES[code]) return MESSAGES[code];
  return 'Something went wrong. Please try again.';
}

export function isNetworkError(error: unknown): boolean {
  if (error instanceof TypeError && /network|fetch|abort/i.test(error.message)) return true;
  const message = (error as DbError | null)?.message ?? '';
  return /Network request failed|Failed to fetch|timed out|AbortError/i.test(message);
}
