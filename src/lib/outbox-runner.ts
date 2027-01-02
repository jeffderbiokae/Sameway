import type { OutboxAction } from '@/lib/outbox';
import { bookSeat, cancelBooking } from '@/lib/rider';
import { notifyGuardian } from '@/lib/safety';

/** Sends one waiting action to SameWay. */
export async function runOutboxAction(action: OutboxAction): Promise<void> {
  if (action.kind === 'book') {
    const made = await bookSeat(action.rideId, action.seats, action.requestId);
    // Parents of under-18s get their SMS for bookings sent later too. For
    // adults the function does nothing.
    void notifyGuardian('booking', made.id);
  } else {
    await cancelBooking(action.bookingId);
  }
}
