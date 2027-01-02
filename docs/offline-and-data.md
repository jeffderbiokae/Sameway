# Weak connections and low data

Many SameWay users are on prepaid mobile data, and the signal drops often
on the road. The app is built for that.

## What happens with no connection

- A dark strip at the top says **No connection**.
- **My trips**, **Drive**, a ride's page and a regular ride's page show the
  last copy saved on the phone, with a line saying when it was saved. The
  same goes for a search you ran before.
- **Book** and **Cancel my seat** still work. The request is saved on the
  phone and sent by itself when the connection comes back, or when the app
  is opened again. The strip says how many are waiting. **My trips** lists
  them.
- Each booking keeps the same request id when it is sent again, so a rider
  never gets two bookings, even if the first try did reach SameWay.
- If SameWay refuses a waiting booking when it is finally sent (for
  example, the ride filled up), **My trips** says so.
- Waiting requests older than a day are dropped, because the ride has left.

## Time limits and retries

Every request gives up after 15 seconds instead of spinning. Reads are
tried again twice (after 1 and 3 seconds) when the network drops or
Supabase is briefly unavailable. Writes are never repeated automatically,
except bookings and cancellations through the outbox above, which are safe
to repeat.

The code is in `src/lib/network.ts`, `src/lib/outbox.tsx`,
`src/lib/cache.ts` and `src/lib/use-load.ts`.

## Keeping data use low

- No map tiles, photos or web fonts. Places are picked from a built-in list.
  A map opens only when a rider presses **Show the pickup point on a map**.
- Every query names only the columns the screen shows, and lists are capped
  (50 rides, 30 regular rides).
- No live connection (realtime) is open. Stage 9 opens one only while a
  driver is on the way.
- The sign-in refresh runs only while the app is open.

A search, opening a ride and booking together use a few kilobytes. Expo Go
itself downloads the app code when it starts. The real app from Google Play
(stage 8) has the code built in.

## Privacy on shared phones

Saved copies and waiting requests are kept in the app's private storage and
deleted at sign-out. Waiting requests are only ever sent with the sign-in of
the person who made them.
