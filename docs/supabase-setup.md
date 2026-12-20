# Set up Supabase (one time)

These steps make SameWay's real database and connect it to GitHub. They
take about 30 minutes. Do them on a computer, in a web browser. The GitHub
phone app cannot set secrets.

You will make the accounts in your own name, so you own the data.

Keep a note open (a password manager is best) to paste four values into as
you go: the database password, the project ref, the access token and the
publishable key.

## 1. Make a Supabase account

1. Open https://supabase.com/dashboard/sign-up.
2. Press **Continue with GitHub** and allow it. This uses the GitHub account
   that holds the SameWay code. (Signing up with email also works.)
3. Turn on two-step sign-in now: profile picture (top right) > **Account
   preferences** > **Security**, and follow the steps with an authenticator
   app. See `docs/security.md` for the other accounts.

## 2. Make the project

1. In the dashboard, press **New project**. If it asks for an organisation
   first, make one called `SameWay` on the **Free** plan.
2. Fill in:
   - **Project name:** `sameway`
   - **Database password:** press **Generate a password**, then copy it into
     your note. You cannot see it again later.
   - **Region:** pick Europe (London if a city is offered). There is no
     region in West Africa, and Europe is the closest with fast links to
     Accra.
   - If there is a setting about exposing new tables to the Data API
     automatically, leave it **off**. SameWay's database files set every
     right by hand.
3. Press **Create new project** and wait about two minutes.

The free plan pauses a project after a week with no use. If that happens,
open the dashboard and press **Restore**.

## 3. Copy the project ref and the publishable key

1. Open the project. Go to **Project Settings** (gear icon) > **General**.
   Copy **Project ID** into your note. This is the project ref, 20 lowercase
   letters.
2. Go to **Project Settings** > **API Keys**. Copy the **Publishable key**
   (it starts with `sb_publishable_`) into your note. Do not copy the secret
   key. Nothing in these steps needs it.

## 4. Make an access token for GitHub

1. Profile picture (top right) > **Account preferences** > **Access Tokens**
   (or open https://supabase.com/dashboard/account/tokens).
2. Press **Generate new token**. Name it `github-deploy`. If it asks for an
   end date, pick the longest offered and put a reminder in your calendar to
   make a new one before then.
3. Copy the token into your note. You cannot see it again.

## 5. Add the three secrets to GitHub

1. Open https://github.com/jeffderbiokae/Sameway/settings/secrets/actions.
2. For each row below, press **New repository secret**, type the name
   exactly, paste the value, and press **Add secret**.

| Name                    | Value                             |
| ----------------------- | --------------------------------- |
| `SUPABASE_PROJECT_REF`  | The project ref from step 3       |
| `SUPABASE_DB_PASSWORD`  | The database password from step 2 |
| `SUPABASE_ACCESS_TOKEN` | The access token from step 4      |

## 6. Send the database to Supabase

Do this after the stage 2 pull request is merged.

1. Open https://github.com/jeffderbiokae/Sameway/actions.
2. On the left, press **Deploy database**.
3. Press **Run workflow** (on the right). Leave the branch as `main` and
   leave **Only show what would change** ticked. Press the green **Run
   workflow** button.
4. Wait for a green tick (about a minute). Open the run and the step **Show
   the changes that would be applied**. It should list three files ending in
   `_tables.sql`, `_security.sql` and `_booking_functions.sql`.
5. Run it again, this time with **Only show what would change** unticked.
   Wait for the green tick.
6. Check it worked: in the Supabase dashboard, open **Table Editor**. You
   should see `bookings`, `profiles`, `ride_plans`, `rides`,
   `standing_bookings` and `vehicles`.

If a run shows a red cross, open it, copy the red error text, and send it to
Claude in the project thread.

## 7. Put the app settings on your computer

This is needed from stage 3 on, when the app starts talking to Supabase.

1. In VS Code, open the SameWay folder.
2. In the file list on the left, right-click `.env.example`, choose **Copy**,
   then right-click empty space and choose **Paste**. Rename the copy to
   `.env`.
3. Open `.env` and replace the two example values with your project URL
   (`https://` + project ref + `.supabase.co`) and your publishable key.
4. Save. Git ignores this file, so it stays on your computer.
