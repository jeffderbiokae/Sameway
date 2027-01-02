# Privacy and deleting accounts

The public privacy policy is `site/privacy.html`, published at
https://jeffderbiokae.github.io/Sameway/privacy.html (see
`docs/play-closed-test.md`, part B). Keep it true: when the app starts to
collect something new (for example location in stage 9), change the policy,
change `POLICY_DATE` in `site/build.mjs`, and update the Data safety form in
Play Console.

## Three ways to delete an account

1. **In the app:** Home → Account and privacy → Delete my account. It asks
   once more, then calls the `delete-account` Supabase function.
2. **On the web:** https://jeffderbiokae.github.io/Sameway/delete-account.html.
   The person types their number, gets the normal sign-in SMS code, and
   presses delete. The page never makes a new account
   (`shouldCreateUser: false`) and keeps nothing in the browser.
3. **By email to the team**, for people who cannot get the SMS any more.
   See below.

In all three, Supabase Auth deletes the user. Every SameWay table points to
that user with "on delete cascade", so the profile, cars, rides, regular
rides, bookings, parent details, driver request and reports go too. Seats the
person held on other drivers' rides are freed.

One rule: a driver with riders booked on a coming ride cannot be deleted
(error `SW010`), so those riders are not left waiting. The driver cancels
the rides first; riders then see "cancelled" in My trips. The database
checks this inside the delete itself (`supabase/migrations/20270102000300_account_deletion.sql`),
so it also applies in the Supabase dashboard.

## An email asking to delete an account

1. Call or text the phone number in the email and check the person is the
   account holder. Do not delete on an email alone: anyone can send one.
2. In the Supabase dashboard open **Authentication → Users**, search for the
   number (written like `233241234567`), open the user and press **Delete
   user**.
3. If Supabase says the delete failed, the person still drives a coming ride
   with booked riders. To cancel those rides and end their regular rides,
   open **SQL Editor** and run, with their user id from the Users page:

   ```sql
   select private.approve_driver('<user id>', false);
   ```

   Then delete the user again.

4. Reply to the email to say it is done, within 30 days of the request.

## What is kept elsewhere

- Arkesel keeps a record of each SMS sent (number and text) under its own
  rules.
- Supabase backups (paid plans only) keep deleted data until the backup
  expires, 7 days on the Pro plan.
- Nothing is kept on the phone: signing out, which the app does after a
  delete, clears saved trips and unsent bookings.
