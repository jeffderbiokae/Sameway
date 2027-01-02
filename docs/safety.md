# Safety

Many SameWay riders are secondary school students, so safety comes first.

## Age and parent approval

After choosing a name, everyone answers once: **Are you 18 or older?** Only
the SameWay team can change the answer later (in the `profiles` table,
column `age_group`), so an under-18 cannot switch to "adult".

Riders under 18:

1. Open **Parent approval** on the home screen and type a parent's or
   guardian's Ghana mobile number.
2. SameWay texts the parent a 6-digit code, saying who asked. If the parent
   agrees, they give the code to the rider.
3. The rider types the code. It works for 15 minutes. At most 3 codes an
   hour, and 5 wrong tries, per rider.
4. Until then, booking and taking a regular seat are refused (the database
   checks it, not just the app).
5. After each booking, the parent gets an SMS with the driver's name, the
   time, the route and the car. When the rider takes a regular seat, the
   parent gets one SMS with the days and time (not one every day). At most
   one SMS per booking or regular seat. If the SMS fails, the app tries once
   more after 30 seconds.
6. A parent number can be changed. The old approval stays until the new
   number's code is confirmed.

Under-18s cannot be approved as drivers.

What this does not do: it cannot prove the number belongs to a parent, or
that a person told the truth about their age. For the pilot, talk to the
schools and parents directly.

To remove a parent's approval (for example if a parent asks), run this in
the SQL editor with the rider's user id. The rider then cannot book, and the
daily job stops giving them regular seats:

```sql
update private.guardians set approved_at = null, phone = null
where rider_id = 'paste-the-user-id-here';
```

## Reports

**Safety and emergency numbers** (home screen) and **Report a problem** (on
a booked ride) send a message to the SameWay team. Only the team can read
reports. A report about a ride can only be sent by its driver or a rider who
booked it.

To read reports: Supabase dashboard > **Table Editor** > `reports`, newest
first. Set `handled_at` when you have dealt with one. To see who sent it,
match `reporter_id` with the `auth.users` table (phone number).

## Emergency numbers

The safety screen calls Ghana's numbers with one tap: 112 (all
emergencies), 191 (police), 193 (ambulance) and 192 (fire).

## Sharing a trip

On a booked ride, **Share trip details** sends the route, time, driver's
name and car to anyone the rider picks (WhatsApp, SMS and so on).

## Exact pickup points

A rider with a seat sees the exact pickup point only from 24 hours before
the ride (for a regular ride: 24 hours before one of their seats on it). Before that they see only the area (about 1 km). This stops
someone from booking far ahead, reading a driver's home point and
cancelling for free.

## Setting up the parent SMS

The `guardian` function uses the same Arkesel secrets as `send-sms` (see
`docs/sms-setup.md`). After merging, run **Deploy database** and then
**Deploy Supabase functions** from the Actions tab. The second one now deploys
both functions.
