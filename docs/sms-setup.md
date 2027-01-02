# Set up sign-in by SMS (one time)

SameWay signs people in with their phone number. Supabase makes a 6-digit
code, and a small SameWay function (`supabase/functions/send-sms`) hands it
to Arkesel, a Ghana SMS company, which sends it by SMS.

Do part A first. It lets you try sign-in on your own phone today, with no
SMS and no cost. Parts B to E turn on real SMS.

Do every step on a computer, in a web browser. Menu names on these sites can
move. If a name below is not there, search the site's help for it.

## A. Turn on phone sign-in, with a test number (10 minutes, free)

1. Open the Supabase dashboard (https://supabase.com/dashboard) and open the
   SameWay project.
2. On the left, press **Authentication**, then **Sign In / Providers**.
3. Press **Phone** and switch on **Enable Phone provider**.
4. Set **SMS OTP Expiry** to `300` (5 minutes) and **SMS OTP Length** to `6`.
5. If it asks for an **SMS provider**, choose **Twilio** and type
   `placeholder` in each Twilio box. SameWay never uses Twilio: from part E
   on, the SameWay function sends every SMS instead.
6. Find **Test Phone Numbers and OTPs**. Type one line:
   `233200000001=123456`
   This means: the number 020 000 0001 always gets the code 123456, and no
   SMS is sent. Set **Test OTPs valid until** to a date about one month away.
7. Press **Save**.

Try it:

1. Start the app on your phone (see "Try the app on your phone" in the
   README).
2. Press **Start with your phone number**, type `020 000 0001`, press
   **Send code**.
3. Type `123456`. The app asks for your name, then shows "Hello" and your
   name.

Before real riders use the app, change the test code from `123456` to 6
digits only you know. Google's reviewers need the number and code to look
at the app (see `docs/play-closed-test.md`, part E). Anyone who knows them
can sign in to that test account.

## B. Make an Arkesel account (20 minutes, then a wait for approval)

1. Open https://arkesel.com and press **Sign up**. Use your own name and
   email. Confirm the email.
2. Turn on two-step sign-in in your Arkesel account settings if it is
   offered.
3. Buy the smallest pack of SMS credits (GHS 20 buys about 650 SMS). Each
   sign-in code uses one SMS.
4. Ask for a **Sender ID** named `SameWay`. This is the name people see as
   the sender of the SMS. Arkesel checks every Sender ID before it can be
   used, which can take a few days. Until it is approved, real SMS will
   not send.
5. Open **SMS API** on the left. Make a new **sub-key** named `supabase`
   and copy it into your password manager. It is a secret: never put it in
   the app, in `.env`, in Git or in a chat.

## C. Send the function to Supabase (5 minutes)

Do this after the stage 3 pull request is merged.

1. Open https://github.com/jeffderbiokae/Sameway/actions.
2. On the left, press **Deploy Supabase functions** (called **Deploy SMS
   function** before stage 7 and **Deploy SMS functions** in stage 7). From
   stage 7 it also sends the `guardian` function, which texts parents of
   riders under 18, and from stage 8 the `delete-account` function.
3. Press **Run workflow**, leave the branch as `main`, and press the green
   **Run workflow** button.
4. Wait for a green tick (about a minute). If you see a red cross, open the
   run, copy the red error text and send it to Claude.

## D. Give the function its settings (5 minutes)

1. In the Supabase dashboard, press **Edge Functions** on the left, then
   **Secrets**.
2. Add these, one at a time (name on the left, value on the right):

| Name                | Value                                                          |
| ------------------- | -------------------------------------------------------------- |
| `ARKESEL_API_KEY`   | The Arkesel sub-key from part B                                |
| `ARKESEL_SENDER_ID` | `SameWay` (the approved Sender ID)                             |
| `ARKESEL_SANDBOX`   | `true` for now. Arkesel then sends nothing and charges nothing |

3. Press **Save**.

## E. Point Supabase at the function (5 minutes)

1. In the Supabase dashboard, press **Authentication**, then **Auth Hooks**.
2. Press **Add hook** and choose **Send SMS hook**.
3. For the type, choose **HTTPS**.
4. For the URL, type `https://` + your project ref + `.supabase.co/functions/v1/send-sms`.
   The project ref is the 20 letters in your `.env` web address.
5. Press **Generate secret**. Copy the secret (it starts with `v1,whsec_`).
6. Press **Create**.
7. Go back to **Edge Functions** > **Secrets** and add one more:
   `SEND_SMS_HOOK_SECRET` with the secret from step 5. Press **Save**.

Try it with sandbox on:

1. In the app, sign in with your own Ghana number (not the test number).
2. No SMS comes, because sandbox is on. Open your Arkesel dashboard and its
   SMS history. You should see a message to your number that starts
   "Your SameWay code is".

Turn on real SMS once the Sender ID is approved:

1. In **Edge Functions** > **Secrets**, change `ARKESEL_SANDBOX` to `false`.
2. Sign in again with your own number. The SMS should arrive within a
   minute.

If the app says "We could not send the SMS", open **Edge Functions** >
**send-sms** > **Logs** in Supabase and send the latest red line to Claude.
The logs never show the code, and they hide most of each phone number.

## Limits that keep the SMS bill small

- The function only sends to Ghana mobile numbers. A request for any other
  country is refused, so nobody can use SameWay to send costly SMS abroad.
- Each number can ask for a new code once a minute.
- Supabase allows 30 SMS an hour for the whole project. You see this under
  **Authentication** > **Rate Limits**. At GHS 0.03 per SMS that caps the
  cost at about GHS 22 a day even if someone tries to abuse it. Raise it
  when more people use the app.
