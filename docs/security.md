# Security basics

This page lists the rules that keep SameWay's accounts, keys and data safe.
Read it before adding anyone to the project.

## Keys

Supabase gives each project two kinds of key.

| Key                                                         | Where it may go                                                                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Publishable key (`sb_publishable_…`)                        | The phone app and `.env`. Safe to share: it can only do what the database rules allow.                                                                 |
| Secret key (`sb_secret_…`), or the older `service_role` key | Never in the app, never in Git, never in a chat or email. It skips every database rule. Only GitHub secrets and SameWay's own server code may hold it. |

The database password and the Supabase access token are secrets too. They
live only in GitHub's encrypted secrets (see `docs/supabase-setup.md`) and in
a password manager.

## Where secrets live

- `.env` on your own computer holds the app's settings. Git ignores it.
  Copy `.env.example` to start one.
- GitHub repository secrets hold the values the deploy needs.
- Nothing secret is ever written in code, in `app.json` or in a commit.

GitHub scans every pull request and the whole history for committed keys
(the `secrets` check). If it ever finds one, treat that key as stolen: make
a new one in the dashboard and delete the old one. Removing the commit is
not enough.

## Two-step sign-in (2FA)

Turn on two-step sign-in for every account that can change SameWay. Use an
authenticator app (such as Google Authenticator or Microsoft Authenticator on
your iPhone), not SMS. Save the recovery codes in a password manager.

| Account                                | Where to turn it on                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| GitHub                                 | Profile picture > Settings > Password and authentication > Two-factor authentication |
| Supabase                               | Profile picture > Account preferences > Security > Multi-factor authentication       |
| Expo                                   | Profile picture > Account settings > Security > Two-factor authentication            |
| Email account used for the three above | Your email provider's security settings                                              |

The menu names can move as these sites change. If a name above is not
there, search the site's help for "two-factor".

## Database rules

- Every table has row-level security on. A test fails if a table is added
  without it.
- Signed-out users can read nothing and call nothing.
- Users can change only the columns the app needs (for example their own
  display name, never their driver approval).
- Seats are booked only through database functions that lock the ride.
- Functions that run with extra rights fix their `search_path`, so nobody can
  trick them into running other code. A test checks this too.

## Sign-in by SMS

- The app holds only the publishable key. It refuses to start if `.env`
  holds a secret key by mistake.
- Supabase makes and checks the codes. The app never sees a code except the
  one the person types.
- The `send-sms` function refuses any call not signed with the hook secret,
  so only Supabase can make it send SMS.
- It sends only to Ghana mobile numbers. This blocks "SMS pumping", where
  attackers make an app send SMS to costly foreign numbers.
- Its logs never hold the code and hide most of each phone number.
- The Arkesel key and the hook secret live only in Supabase's Edge Function
  secrets and in a password manager.
- Each number can ask for a new code once a minute, and the whole project
  sends at most 30 SMS an hour (Authentication > Rate Limits).
- On the phone, the sign-in is kept in the app's private storage. Signing
  out removes it from that phone.
- Before the pilot: someone could use up the 30 SMS an hour and block real
  sign-ins. If that happens, add a CAPTCHA (Supabase supports hCaptcha and
  Cloudflare Turnstile) and raise the limit. Delete the test phone numbers.

## Backups

The free Supabase plan keeps no backups. Before real riders use the app
(stage 10), either move to a paid plan, which has daily backups, or set up
a nightly copy. This is your decision, noted in the build plan.

## Database changes

Changes go through migration files and the "Deploy database" GitHub action,
never by editing tables by hand in the dashboard. Hand edits are not tested,
not reviewed and are lost the next time the database is rebuilt.
