# Launch the SameWay pilot

This is the last stage: from the closed test (`docs/play-closed-test.md`) to
real riders and drivers on one or two routes in Accra. Most steps here are
for Jeff and the team, not code. Tick them off in order.

## A. Before launch: must be done

### Money and accounts

- [ ] **Supabase Pro plan, for backups.** The free plan has no backups, and
      it pauses a project after 1 week without activity, which would stop
      the app. Pro costs from US$25 a month, keeps daily backups for 7 days
      and never pauses (supabase.com/pricing, checked January 2027). In
      the Supabase dashboard: **Organization settings → Billing → Change
      plan → Pro**. Then set the Actions variable `SAMEWAY_BACKUP_DAYS` to
      `7` and run **Publish web pages**, so the privacy policy says so.
- [ ] **Arkesel:** the sender ID `SameWay` is approved, the account has
      credit for at least a month of codes, and the `ARKESEL_SANDBOX`
      secret is removed or `false` (`docs/sms-setup.md`).
- [ ] **Google Play:** the closed test ran with at least 12 testers for 14
      days in a row, and production access is approved (part C below).

### Law and safety

- [ ] **Register with Ghana's Data Protection Commission.** Section 27 of
      the Data Protection Act, 2012 (Act 843) says a data controller must
      register before processing personal data, and section 53 forbids
      processing without it. SameWay stores names, phone numbers and the
      ages of minors, so it is a data controller. Register online through
      https://dpc.gov.gh/registration. The fee depends on the size of the
      organisation.
- [ ] **Check that drivers may charge riders.** Drivers share costs with
      riders for a fee. Ask a Ghana lawyer, or the DVLA, whether this
      counts as commercial transport, and whether private car insurance
      still covers riders. Until you know, keep prices near the real
      cost of the trip.
- [ ] **Check every driver in person** before approving them (see
      `docs/drivers.md`):
  - their driving licence, with a photo of it kept;
  - the car's registration, insurance certificate and roadworthy
    certificate;
  - that the car matches what they typed in the app (make, colour, plate);
  - a phone call to a reference.

  Keep these records in a private spreadsheet, not in the app.

- [ ] **Someone answers the team email every day** (the
      `SAMEWAY_CONTACT_EMAIL` address), and one phone number is ready for
      safety calls.

### App

- [ ] **Check the places list.** `src/lib/places.ts` holds the 21 places
      riders choose from. Their coordinates were typed from memory and have
      not been checked. Open each one in Google Maps and tell Claude which
      are wrong, and which places to add for the pilot routes.
- [ ] **Change the test code** in Supabase from `123456` (see
      `docs/sms-setup.md`, part A). Only Google's reviewers get the new
      one.
- [ ] **All database changes are deployed:** run **Deploy database** and
      **Deploy Supabase functions** from the Actions tab after the last
      merge.

## B. Before launch: good to do

- [ ] Turn on two-step sign-in (2FA) on the GitHub, Supabase, Expo, Google
      and Arkesel accounts.
- [ ] In Supabase **Authentication → Rate limits**, keep SMS sends low
      (for example 30 an hour), so nobody can run up the SMS bill.
- [ ] Print a one-page guide for riders and drivers at the pilot schools
      and workplaces: how to book, where to wait, and how to pay.

## C. Apply for production access on Google Play

After 14 days with 12 or more testers:

1. Open Play Console → your app → **Dashboard**, and press **Apply for
   production**.
2. Answer the three parts about your closed test. Google asks for real
   details: how you found testers, what they did in the app, what
   feedback they gave, and what you changed. Keep notes during the test
   so you can answer. Do not invent answers.
3. Google's review usually takes about 7 days. When it is approved, the
   **Production** page opens.

## D. Release to riders

1. Build the app as in `docs/play-closed-test.md` part D.
2. In Play Console open **Test and release → Production → Create new
   release**. Upload the `.aab`.
3. **Countries / regions:** only **Ghana**.
4. Start with a **staged rollout** of 20%, then raise it to 100% after a
   few days without problems.
5. Press **Send for review**. Later builds go the same way.

## E. Running the pilot

Every day:

- **New driver requests:** approve or decline them (`docs/drivers.md`).
- **Reports:** read new ones in Supabase **Table Editor → reports**,
  act on them, and set `handled_at` (`docs/safety.md`). Call the
  person if it is about safety.
- **Emails:** answer questions and deletion requests (`docs/privacy.md`).

Every week:

- Arkesel balance and how many SMS were sent.
- Supabase **Reports** page: database size and requests, well inside the
  Pro limits.
- Ask three riders and two drivers what went wrong, and tell Claude what
  to fix.

## F. When something goes wrong

- **A driver is unsafe:** stop them at once. In the Supabase SQL Editor
  run `select private.approve_driver('<user id>', false);`. This ends
  their regular rides, and cancels their coming rides and any ride they
  started in the last 3 hours, which also stops their live position.
  Riders see it in My trips. Then call those riders, above all any who
  may be in the car now.
- **A new build has a bad bug:** in Play Console, **Production → Halt
  rollout**. Fix it, then release a new build.
- **Data was lost or damaged:** in Supabase **Database → Backups**,
  restore the last good daily backup (Pro plan only). This takes the
  whole database back to that day.
- **SMS codes stop arriving:** check the Arkesel balance first, then the
  `send-sms` function logs in Supabase (**Edge Functions → send-sms →
  Logs**).
