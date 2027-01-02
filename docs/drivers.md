# Drivers

Anyone who signs up can ask to drive. Nobody can post rides until the
SameWay team approves them. This keeps riders, many of them students, safe.

## What the driver does in the app

1. On the home screen, press **Drive with SameWay**.
2. Type where they usually drive, for example "Madina to Circle, weekdays",
   and press **Ask to drive**.
3. The screen says **Request sent** until the team decides.

## How you approve a driver

Call the person first. Check their driving licence and the car in person.
SameWay does not store licence numbers or ID photos.

1. Open https://supabase.com/dashboard and pick the **Sameway** project.
2. In the left menu, press **SQL Editor**, then **New query**.
3. Paste this and press **Run**. It lists everyone who asked, newest first,
   with their phone number:

   ```sql
   select r.user_id, p.display_name, u.phone, r.usual_route, r.status, r.created_at
   from public.driver_requests r
   join public.profiles p on p.id = r.user_id
   join auth.users u on u.id = r.user_id
   order by r.created_at desc;
   ```

4. Copy the `user_id` of the person you checked. Replace the id below with
   it, then press **Run**:

   ```sql
   select private.approve_driver('paste-the-user-id-here', true);
   ```

   To decline someone, or to remove an approved driver, run the same line
   with `false` instead of `true`. This also ends their regular rides and
   cancels every ride of theirs that has not left yet or left in the last 3
   hours (a trip under way), so no rider is sent to them again and their
   live position stops. Tell their riders yourself: the app does not send an SMS
   for this yet.

The driver sees their driving screen the next time they open **Drive**.

## Posting rides

Once approved, a driver adds a car (make, model, colour, plate, seats), then
presses **Post a ride**:

- **Regular** (the default): the same trip on chosen weekdays, for example
  Madina to Circle, Monday to Friday at 06:30. The app makes the rides for
  the next 7 days straight away. Every night at 02:00 Accra time, Supabase
  adds the next day, and gives every regular rider their seat.
- **Just once**: one trip on one day, up to 14 days ahead.

Places are picked from a list of well-known points (junctions, markets,
school gates) in `src/lib/places.ts`. The points are close but were not
checked on the ground. Check each one on a map before the pilot, and add
places your drivers use.

Drivers can pause a regular ride (its coming rides are cancelled, riders
keep their place and get their seats back when it starts again), end it
(cannot be undone), or cancel one ride. A single day cancelled on purpose
stays cancelled when a paused ride starts again.

## The nightly job

The schedule is set by the stage 4 migration with pg_cron, which Supabase
includes. To see that it runs: dashboard > **Integrations** > **Cron** >
**Jobs**, job `sameway-materialise-ride-plans`. Each run shows under
**History**.
