# Live driver position

Riders often wait at the roadside without knowing if the driver is close.
From stage 9, a driver can share their position with the riders of one
ride while driving to the pickup point.

## What the driver does

1. On the Drive screen, a coming ride shows **On my way** from 2 hours
   before it leaves (until 3 hours after).
2. The trip screen explains what is shared, before the phone asks for
   location. Then the driver presses **On my way**.
3. The phone asks once to use location "while using the app". SameWay never
   asks for background location.
4. While the trip screen is open, the phone sends its latest position
   every 10 seconds, also when the car stands still. If sending keeps
   failing (no data), the screen says so and keeps trying.
5. **Everyone picked up** stops sharing. Sharing also stops when the ride is
   cancelled, and 3 hours after On my way.

If the driver refuses location, or turns location off, riders still see
"Your driver is on the way", without a distance. The trip screen has an
Open settings button, and tries again when the driver comes back.

On the Drive screen, On my way stays on a ride until 3 hours after it
leaves, so the trip can always be opened again to press Everyone picked up.

## What riders see

On a booked ride, from 2 hours before it leaves, the ride screen shows one
line: "Your driver has not set off yet", then "Your driver is about 1.2 km
from the pickup point (just now)". If the last position is more than 2
minutes old, it says so, because the driver's phone may have lost signal.
**Show the driver on a map** opens the map app at the driver's position.
It uses data only when pressed.

The app checks every 10 seconds while the ride screen is open. Each check
is a few hundred bytes, about 100 KB for a 30-minute wait.

## What is stored

- `rides.trip_started_at` and `rides.riders_picked_up_at`: when the driver
  pressed each button. App users cannot read these columns directly (open
  rides are visible to everyone); the driver and booked riders get the
  state from `get_driver_location`.
- `private.driver_locations`: one row per ride, holding only the latest
  position. No history. It is deleted at Everyone picked up, when the ride
  is cancelled, and by a job every 15 minutes for trips older than 3 hours.
- Only the driver and riders with a confirmed seat on that ride can read it
  (`public.get_driver_location`). Positions outside Ghana are refused.

## Why checks instead of Supabase Realtime

The build plan said Supabase Realtime. Stage 9 uses a small request every
10 seconds instead. On weak mobile signal a request that fails is simply
tried again at the next check, while a Realtime connection has to be kept
open and rebuilt. The database rules for who may see a position are also
simpler to test. If many riders use it at once, this can move to Realtime
later without changing the screens.

## Error codes

- `SW011`: On my way is not possible now (too early, too late, ride
  cancelled, or everyone already picked up).
