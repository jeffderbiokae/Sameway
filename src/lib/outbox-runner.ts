import type { OutboxAction } from '@/lib/outbox';
import { bookSeat, cancelBooking } from '@/lib/rider';

/** Sends one waiting action to SameWay. */
export async function runOutboxAction(action: OutboxAction): Promise<void> {
  if (action.kind === 'book') {
    await bookSeat(action.rideId, action.seats, action.requestId);
  } else {
    await cancelBooking(action.bookingId);
  }
}
