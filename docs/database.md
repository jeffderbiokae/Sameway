# The database

SameWay keeps its data in a Supabase project, which is a PostgreSQL database
with sign-in and an API in front of it. Every change to the database is a
file in `supabase/migrations/`. Files run in name order, once each, and are
never edited after they reach the real project. To change something, add a
new file.

## Tables

| Table               | One row is                                                                       |
| ------------------- | -------------------------------------------------------------------------------- |
| `profiles`          | A person who signed up: display name and driver approval                         |
| `vehicles`          | A driver's car: make, model, colour, plate, passenger seats                      |
| `ride_plans`        | A driver's regular commute, such as Madina to Accra Central at 06:30 on weekdays |
| `rides`             | One trip on one day, posted once or made from a ride plan                        |
| `standing_bookings` | A rider's regular seat on a ride plan, on some or all of its days                |
| `bookings`          | Seats for one rider on one ride                                                  |
| `driver_requests`   | A person asking to drive, and whether the team approved them                     |

Phone numbers stay in Supabase's own sign-in table (`auth.users`). They are
not copied into `profiles`, so no other user can read them.

Start and end points are stored exactly, but other users only see them
rounded to about 1 km (the `*_area_*` columns), because a commute often
starts at the driver's home. The driver and riders with a seat get the exact
points from `get_ride_points` and `get_plan_points`. The app must name the
columns it reads: `select *` on `rides` or `ride_plans` is refused.

Prices are whole pesewas (1 cedi = 100 pesewas). Times are stored with their
time zone. Regular rides use Accra time (UTC+0, no summer time).

## How regular rides work

Most SameWay users travel at the same time every day, so regular rides are
the main case.

1. An approved driver makes a ride plan: route, departure time, weekdays,
   seats and price.
2. A rider joins the plan with `join_ride_plan`, picking the days they travel.
   On each of those days, regular riders together can never need more seats
   than the plan offers.
3. Once a day, `materialise_ride_plans` turns each plan into real rides for
   the next 7 days and books a seat for every regular rider on their days.
   Running it twice does no harm. It runs every night at 02:00 Accra time
   (pg_cron). A new plan also gets its rides at once, and a plan restarted
   after a pause opens its cancelled rides again with regular riders seated.
4. A rider can still cancel a single day with `cancel_booking`, or stop
   altogether with `leave_ride_plan`.
5. A driver can pause a plan (its coming rides are cancelled, regular riders
   keep their place) or end it (its coming rides are cancelled and every
   regular seat ends). An ended plan cannot be restarted. A driver cannot cut
   seats below what regular riders hold, or cut a car's seats below what its
   rides offer.

If a rider joins a plan and one of the rides already made for their days is
full, the join fails and nothing is booked. A regular rider always has a
seat on every ride made for their days.

One-off rides skip steps 1 to 3: the driver posts a ride and riders book it
with `book_seat`.

## Who can see and change what

Every table has row-level security on. In short:

| Who                         | Can see                                                     | Can change                                                       |
| --------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------- |
| Signed out                  | Nothing                                                     | Nothing                                                          |
| Any signed-in user          | Open rides and ride plans; names of drivers offering rides  | Their own display name                                           |
| Rider                       | Their own bookings; the driver and car of rides they booked | Bookings, only through the booking functions                     |
| Approved driver             | Their own cars, plans, rides, and who booked them           | Their own cars, plans and rides (not route or price once posted) |
| SameWay team (service role) | Everything                                                  | Everything, including driver approval                            |

Riders never see other riders. Only the SameWay team can approve a driver,
with `private.approve_driver` in the SQL editor. See `docs/drivers.md`.

## Booking functions

The app never writes to `bookings` or `standing_bookings` directly. It calls
these functions, which lock the ride while they work so two riders cannot
take the last seat at the same moment:

| Function                 | Who calls it    | What it does                                 |
| ------------------------ | --------------- | -------------------------------------------- |
| `book_seat`              | Rider           | Books 1 to 4 seats on a ride                 |
| `cancel_booking`         | Rider or driver | Cancels one booking                          |
| `cancel_ride`            | Driver          | Cancels a ride and all its bookings          |
| `join_ride_plan`         | Rider           | Takes a regular seat on a ride plan          |
| `leave_ride_plan`        | Rider           | Ends a regular seat and cancels coming rides |
| `materialise_ride_plans` | SameWay server  | Makes the next days' rides from ride plans   |

`book_seat` takes an optional request id. The phone makes a new random id for
each press of "Book" and sends the same id if it has to retry. The rider then
gets one booking, never two, even on a bad connection.

### Error codes

The app shows a plain message for each of these.

| Code    | Meaning                                                    |
| ------- | ---------------------------------------------------------- |
| `SW001` | The ride is not taking bookings (cancelled, ended or left) |
| `SW002` | Not enough seats left                                      |
| `SW003` | You already have a seat on this ride                       |
| `SW004` | You cannot book your own ride                              |
| `42501` | Not signed in, or not allowed                              |
| `22023` | A value is outside what is allowed                         |
| `P0002` | Not found                                                  |

## Tests

`npm run test:db` builds a new empty database, applies every migration and
runs the tests in `supabase/tests/`. They check, among other things, that
signed-out users can do nothing, that riders cannot see each other, that a
ride can never be overbooked, and that two riders booking the last seat at
the same moment end with one booking.

You need PostgreSQL running on your computer to run them. GitHub runs them
on every pull request, so you do not have to.

GitHub runs the tests twice: once like a new Supabase project, which gives
no rights by default, and once like an older project, which gives every right
by default. The migrations remove those default rights, and the tests prove
it.
