import { supabase } from '@/lib/supabase';

// Deleting a SameWay account (docs/privacy.md). The delete-account function
// deletes the signed-in person and everything linked to them.

/** Thrown when the person still drives a coming ride with booked riders. */
export class RidesStillBookedError extends Error {
  constructor(readonly rides: number) {
    super('Coming rides with booked riders');
  }
}

export async function deleteMyAccount(): Promise<void> {
  const { error } = await supabase.functions.invoke('delete-account', { body: {} });
  if (!error) return;
  const context = (error as { context?: Response }).context;
  if (context?.status === 409) {
    let rides = 1;
    try {
      const body = (await context.json()) as { rides?: number };
      if (typeof body.rides === 'number') rides = body.rides;
    } catch {
      // Keep 1.
    }
    throw new RidesStillBookedError(rides);
  }
  throw error;
}
