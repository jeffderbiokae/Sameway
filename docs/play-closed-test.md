# Put SameWay on Google Play for a closed test

This guide takes SameWay from the code on GitHub to a closed test on Google
Play, where up to a few hundred people you invite can install it from the
Play Store.

Google has a rule for new personal developer accounts: before the app can be
public, at least **12 testers** must stay in a closed test for **14 days in
a row**. Then you apply for production access (stage 10). Source: Play
Console Help, "App testing requirements for new personal developer
accounts". Invite 15 to 20 people, because anyone who leaves early resets
their 14 days. Each tester needs an Android phone and a Google (Gmail)
account.

Do the parts in order. Part A can take several days because Google checks
your identity, so start it first. Menu names on these sites can move. If a
name below is not there, search the site's help for it.

What this costs: the Google Play developer account is a one-time US$25.
Expo's free plan is enough for a few builds a month (builds may wait in a
queue for a while).

## A. Make the accounts (start today; Google takes a few days)

1. Google Play developer account:
   1. Open https://play.google.com/console/signup and sign in with the
      Google account you want to own SameWay.
   2. Choose **Yourself** (a personal account). An organisation account
      needs a D-U-N-S number and is not needed for the pilot.
   3. Fill in your details, pay the US$25 fee, and verify your identity
      with the ID document it asks for.
   4. Wait for the email saying your account is verified.
2. Expo account: you already have one from the README ("Make a free Expo
   account"). If not, make one at https://expo.dev/signup.

## B. Publish the privacy policy and the delete account page (15 minutes)

Google Play needs two web links before any test: a privacy policy and a
page where people can delete their account without the app. Both are in
the `site/` folder. GitHub publishes them for free at
https://jeffderbiokae.github.io/Sameway/.

Do this after the stage 8 pull request is merged into main.

1. Turn on GitHub Pages:
   1. Open https://github.com/jeffderbiokae/Sameway/settings/pages.
   2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
2. Add four settings the pages need:
   1. Open https://github.com/jeffderbiokae/Sameway/settings/variables/actions.
   2. Stay on the **Variables** tab (not Secrets). These values are shown
      on the public pages, so they are not secret.
   3. Press **New repository variable** and add each of these:

      | Name                      | Value                                                                                                                          |
      | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
      | `SAMEWAY_PUBLISHABLE_KEY` | The publishable key from your `.env` file (starts with `sb_publishable_`). Never the secret key.                               |
      | `SAMEWAY_CONTACT_EMAIL`   | The email address people can write to about privacy and deletion. Use one you check often.                                     |
      | `SAMEWAY_DEVELOPER_NAME`  | Your name exactly as it will show on Google Play (the developer name from part A).                                             |
      | `SAMEWAY_BACKUP_DAYS`     | How many days Supabase keeps backups. `7` on the Supabase Pro plan. Leave this one out on the free plan: the page then says 7. |

      The Supabase address is made from the `SUPABASE_PROJECT_REF` secret
      you already added in stage 2.

3. Publish:
   1. Open https://github.com/jeffderbiokae/Sameway/actions.
   2. On the left, press **Publish web pages**, then **Run workflow**, then
      the green **Run workflow** button.
   3. Wait for a green tick. A red cross usually means a variable is
      missing or mistyped: open the run and read the red error line.
4. Open both links on your phone and check they load:
   - https://jeffderbiokae.github.io/Sameway/privacy.html
   - https://jeffderbiokae.github.io/Sameway/delete-account.html

Read the privacy policy once. It must be true for SameWay. If something is
wrong, tell Claude what to change.

Also run **Deploy database** and **Deploy Supabase functions** from the
Actions tab after merging, so the delete-account function exists.

## C. Set up EAS on your laptop (20 minutes)

EAS is Expo's build service. It turns the code into an Android app file in
the cloud, so you need no Android tools on your laptop.

1. Open the Sameway folder in VS Code and get the latest code: press the
   **Source Control** icon on the left, then **Sync Changes** (or the
   circular arrows at the bottom left).
2. Open **Terminal → New Terminal** and run these one at a time. Press Enter
   after each.
   1. `npx eas-cli@latest login` and type your Expo username and password.
   2. `npx eas-cli@latest init` and answer **Yes** to create a project. This
      adds your project id to `app.json`.
3. Save that change to GitHub: in **Source Control**, type the message
   `Link the app to EAS`, press **Commit**, then **Sync Changes**. If VS Code
   says you cannot commit to main, tell Claude and it will add the change
   in a pull request instead.
4. Give EAS the two app settings from your `.env` file. EAS does not read
   `.env`, because Git never uploads it. Run these four lines, with your
   own values in place of the ones in angle brackets (leave out the angle
   brackets):

   ```
   npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value <your Supabase URL> --visibility plaintext
   npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value <your publishable key> --visibility plaintext
   npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value <your Supabase URL> --visibility plaintext
   npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value <your publishable key> --visibility plaintext
   ```

   Never put the secret key (`sb_secret_...`) in EAS. The app refuses to
   start with it.

## D. Build the app for Google Play (about 30 minutes, mostly waiting)

1. In the VS Code terminal, run:
   `npx eas-cli@latest build --platform android --profile production`
2. When it asks to make an Android keystore (the app's signing key), answer
   **Yes**. EAS keeps it safe for you. Google Play then signs the app for
   users with its own key.
3. Wait until it prints **Build finished** with a link. You can close VS
   Code; the build carries on at https://expo.dev.
4. Open the link, and press **Download** to save the `.aab` file.

To try the app on an Android phone without Google Play, use
`--profile preview` instead. That build gives an install link for any
Android phone. It is not needed for the closed test.

## E. Set up the app in Play Console (1 to 2 hours, once)

Open https://play.google.com/console.

1. Press **Create app**. App name `SameWay`, default language English,
   **App**, **Free**. Tick the declarations and press **Create app**.
2. On the app's **Dashboard**, work through **Set up your app**. For each
   task, use the answers below.

**Privacy policy:** `https://jeffderbiokae.github.io/Sameway/privacy.html`

**App access:** choose **All or some functionality is restricted**, then
add instructions for Google's reviewers:

- Before this, in Supabase, change the test number's code to 6 new digits
  only you know: **Authentication → Sign In / Providers → Phone → Test
  Phone Numbers and OTPs**, for example `233200000001=` followed by your
  new code. Keep the date in **Test OTPs valid until** at least three
  months away, and move it on before it runs out.
- In Play Console, write: "Start with your phone number. Phone number: 020
  000 0001. Code: (your new code). Then type any name and choose 18 or
  older."

Never give this test number and code to anyone other than Google. Anyone
who has them can sign in to that account.

**Ads:** No, the app has no ads.

**Content rating:** fill in the questionnaire honestly. SameWay has no
violence, sex, gambling or drugs. Answer **Yes** where it asks whether
users can interact or share information (riders and drivers see each
other's names), and **Yes** to sharing location (drivers share their position with their
riders during pickup).

**Target audience:** tick **13 to 15**, **16 to 17** and **18 and over**.
Do not tick anything under 13. Answer that the app is not designed for
children under 13.

**Data safety:** use these answers.

- Does the app collect or share user data? **Yes**.
- Is all data encrypted in transit? **Yes**.
- Can users ask for their data to be deleted? **Yes**. Delete account URL:
  `https://jeffderbiokae.github.io/Sameway/delete-account.html`
- Data types collected (none are **shared**: Supabase and Arkesel work for
  SameWay, and Google counts such service providers as not sharing):

  | Data type                       | What it is in SameWay                              | Required?                     | Purposes                              |
  | ------------------------------- | -------------------------------------------------- | ----------------------------- | ------------------------------------- |
  | Personal info: Name             | The name you choose                                | Required                      | App functionality, Account management |
  | Personal info: Phone number     | Sign-in number; a parent's number for under-18s    | Required                      | App functionality, Account management |
  | Personal info: Other info       | Age group (18 or over, or under 18); car details   | Required (car only drivers)   | App functionality, Fraud prevention   |
  | Messages: Other in-app messages | Reports sent to the SameWay team                   | Optional                      | App functionality, Fraud prevention   |
  | App activity: Other actions     | Rides posted and seats booked                      | Required                      | App functionality                     |
  | Location: Precise location      | Drivers only, from On my way to Everyone picked up | Optional (drivers can refuse) | App functionality                     |

  Every type is **processed ephemerally: No** (it is stored). Location is
  not shared: riders see it because the driver pressed On my way, which
  Google counts as a transfer the user started. SameWay asks only for
  location while the app is open, never in the background, so Play's
  background location form does not apply.

**Government apps, financial features, health, news:** No to each.

3. **Store listing** (Grow users → Store presence → Main store listing):
   - App name: `SameWay`
   - Short description (80 characters at most):
     `Share the ride to work and school in Accra. Book a seat, split the cost.`
   - Full description: see "Store text" at the end of this guide.
   - App icon: `assets/store/play-icon-512.png` from the code folder.
   - Feature graphic: `assets/store/play-feature-graphic.png`.
   - Phone screenshots: at least 2. Ask one of your Android testers to take
     screenshots of the welcome, Find a ride and ride screens, or ask
     Claude to make some.
   - Category: **Maps & Navigation** (or **Travel & Local**). Add your
     contact email.

## F. Start the closed test (30 minutes, then Google reviews it)

1. In Play Console, open **Test and release → Testing → Closed testing**.
   Open the track Google made (often called **Closed testing - Alpha**) or
   press **Create track**.
2. **Countries / regions:** add **Ghana** (and **Sweden**, if you will test
   it yourself).
3. **Testers:** press **Create email list**, name it `SameWay testers`, and
   add the Gmail addresses of 15 to 20 people. Add your own contact email
   for feedback.
4. **Create new release:** upload the `.aab` from part D. Release name is
   filled in. Release notes, for example: `First test of SameWay.`
5. Press **Next**, fix anything in red, then **Save** and **Send for
   review** (on the **Publishing overview** page).
6. Google's review can take a few days. When the track says **Available to
   testers**, copy the **Join on Android** link from the **Testers** tab
   and send it to every tester. Tell them:
   - open the link on their Android phone with the Gmail address you added,
   - press **Become a tester**, then install SameWay from the Play Store,
   - keep the app installed and stay a tester for at least 14 days,
   - use it for real trips if they can, and tell you what goes wrong.

Write down the date 12 or more testers joined. Fourteen days later you can
apply for production access (stage 10).

## G. Later builds

Each new build gets a higher version number by itself (`autoIncrement` in
`eas.json`).

1. Build again as in part D.
2. Upload it: in **Closed testing**, press **Create new release** and
   upload the new `.aab`.

Uploading can also be done from the terminal with
`npx eas-cli@latest submit --platform android --latest`, which needs a
Google service account key saved as `google-service-account.json` in the
Sameway folder (Git ignores that file). That setup takes about 20 minutes:
see "Submitting to Google Play" in Expo's docs. Builds sent this way arrive
in Closed testing as a draft, so you still press **Send for review** in
Play Console.

## Store text

Full description (paste into the store listing):

> SameWay helps people in Accra share rides to work and school.
>
> Drivers who already make a trip offer their empty seats. Riders going the
> same way book a seat and pay the driver the price shown in the app.
>
> - Find a ride between places in Accra, for today or a regular ride on
>   chosen weekdays.
> - See the driver's name, car and price before you book.
> - Works on a weak connection. Bookings made offline are sent when the
>   connection comes back.
> - Riders under 18 need a parent or guardian to approve them, and the
>   parent gets an SMS about each booking.
> - Emergency numbers and a way to report a problem to the SameWay team.
>
> SameWay is being tested with a small group in Accra.
