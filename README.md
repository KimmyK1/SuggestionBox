# Hear Me Out (Bromma)

A mobile web app where young people in Bromma (Stockholm) suggest ideas for their area and youth centres, vote on each other's ideas, and answer questions from the municipality, youth centres, politicians and the youth council (ungdomsrådet). Every month the 5 most-voted ideas go to the youth council, and its answer is shown on the idea for everyone to see.

Status: phase 1 of 13 (setup). The youth screens come in phase 2.

## Run it locally

Requirements: Node.js 20 or newer, npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000. In development the start page opens the design token test page at `/dev/tokens` (it returns 404 in production builds).

Checks used after every phase:

```bash
npm run typecheck
npm run lint
npm run build
npm test
```

`npm test` runs the unit tests (Vitest) for the server rules: the local hold rules and the validation of new ideas.

Phase 1 runs without any environment variables. Database code throws a clear error only when it is called without them.

## Environment variables

Put them in `.env.local` (never commit it) and in the Vercel project settings. Placeholders only, never real keys in this file.

| Variable | Needed from | Where to get it |
|---|---|---|
| `SUPABASE_URL` | phase 2 | Supabase dashboard, Project Settings, API: Project URL |
| `SUPABASE_PUBLISHABLE_KEY` | phase 2 | Same page: publishable key (or the legacy `anon` key as `SUPABASE_ANON_KEY`) |
| `SUPABASE_SECRET_KEY` | phase 2 | Same page: secret key (or the legacy `service_role` key as `SUPABASE_SERVICE_ROLE_KEY`). Server only. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | phase 9 (app emails only; sign-in codes use the SMTP settings in the Supabase dashboard) | Brevo, SMTP and API, SMTP tab. Host `smtp-relay.brevo.com`, port `587`, user = the SMTP login shown there, pass = a new SMTP key made only for the app (not the one in Supabase) |
| `EMAIL_MODE` | phase 9 | `send` to really send app emails. Anything else, or not set, is a dry run that only logs. Leave it unset locally |
| `EMAIL_FROM`, `EMAIL_FROM_NAME` | phase 9 | A sender address verified in Brevo |
| `APP_URL` | phase 9 | The public address of the app, for example `https://example.vercel.app` |
| `CRON_SECRET` | phase 9 | Any random string of at least 16 characters (32 or more is better). Also stored in Supabase Vault as `hmo_cron_secret`. |
| `TOKEN_SIGNING_SECRET` | phase 10 | A random string of at least 32 characters, used to sign the answer links in invite emails. Changing it makes links already sent stop working |

Example `.env.local`:

```
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_PUBLISHABLE_KEY=your-publishable-key
SUPABASE_SECRET_KEY=your-secret-key
```

The secret key is only read in server code (`src/server/db`). The browser never talks to the database directly.

## Set up Supabase

1. Create a project at supabase.com. Region: **eu-north-1 (Stockholm)**. Plan: Free.
2. Open the SQL editor and run `supabase/schema.sql`.
3. For development and demos, run `supabase/seed.sql`. It adds the example content from the design. Every seed row is marked and the app labels it "Exempelinnehåll" in development builds. Do not run it in production.
4. Copy the URL and keys into `.env.local` (see above).
5. Turn on the scheduled jobs (see "Scheduled jobs" below).

### Statistics (phase 11)

If you applied `schema.sql` before phase 11, run `supabase/updates/phase-11.sql` once in the SQL editor, after `phase-10.sql`. It adds two indexes and the function behind the moderator page Statistik, which checks that the account is an active moderator or admin. It is safe to run again. New projects already have it. No new keys and no new scheduled job. To check it, run `supabase/checks/phase-11.sql`: it makes test accounts, ideas, votes, polls and events in the year 2031 (so your real data is never counted), shows one PASS or FAIL row per check and then undoes everything.

**Statistik (`/moderator/statistik`).** For moderators and admins. The last 12 weeks (one bar per week) or the last 12 months (one bar per month), counted in Stockholm time: ideas posted, votes, people who voted, poll answers, ideas that happened (Klar), events held; ideas over time, votes over time, participation (people who voted, per week), ideas by category and by status, the most voted ideas, poll results and Ja and Nej per event. Every chart has "Visa siffror" with the same numbers as a table. Charts are plain SVG.

**Small numbers.** Every count from 1 to 4 is shown as "färre än 5" (`stats.minCount` in `src/config/app.ts`). When numbers in a group add up to a total that is also shown and only one of them is hidden, one more is hidden so the first cannot be worked out by subtraction. Polls with fewer than 5 answers show no split. The hiding happens on the server, so the page never gets the exact small numbers. Example content from `seed.sql` is never counted.

In development, `/dev/moderator?flik=statistik` (and `&period=manader`) shows the page with sample data.

### Events and invites (phase 10)

If you applied `schema.sql` before phase 10, run `supabase/updates/phase-10.sql` once in the SQL editor, after `phase-9.sql`. It adds the event functions for the moderator page Events, Klar with an outcome text, answering events in the app and by email link, the invite emails and the change and cancel emails. It is safe to run again: if you ran an earlier version of it, run it again. New projects already have it. To check it, run `supabase/checks/phase-10.sql`: one PASS or FAIL row per check, then everything is undone.

**Events (`/moderator/events`).** Nytt event from an Antagen or Planerad idea, or on its own. Creating one from an Antagen idea sets the idea to Planerad. Redigera and Ställ in work until the event starts; cancelling the idea's only event puts it back to Antagen. After the event has started, Markera som Klar asks for the outcome text. The page shows Ja, Nej and Inget svar as counts, never names. Idéer has a Skapa event button on Antagen and Planerad ideas.

**Invites.** An event made from an idea queues one invite email per follower of the idea who turned on Notiser, gave consent and kept "Inbjudningar till event" on. Standalone events send none. Invites go out with the next sender run, within the daily cap, and only in dry run unless `EMAIL_MODE=send`. The buttons in the email open `/mejl/svar`, which shows the event and one button to confirm; each link works once and only until the event starts.

**Changes and cancellations.** When a moderator changes the start, the end or the place of an event, or cancels it, the people who answered Ja and have event emails on get one short email (in their language, same outbox, daily cap and dry run as every email). Changing only the title or the description sends nothing. A change email waits 10 minutes (`events.changeDelayMinutes`) so several quick edits give one email; a cancellation goes with the next sender run and replaces a change email that is still waiting. When sending, the person must still answer Ja and the event must not have started.

**In the app.** Ja and Nej on an event card save at once (sign-in needed) and can be changed until the event starts. Lägg till i kalendern downloads an .ics file from `/events/<id>/kalender`.

Set up, in this order:

1. **`.env.local`** (and later Vercel): `TOKEN_SIGNING_SECRET=<a random string of at least 32 characters>`. Without it the sender refuses to send invites (a dry run still works).
2. **Supabase, SQL editor:** run `supabase/updates/phase-10.sql`, then `supabase/checks/phase-10.sql`.

In development, `/dev/moderator?flik=events` shows the Events page with sample data and `/dev/emails` shows the invite email, the change and cancel emails and the answer page.

### Emails, password reset and statuses (phase 9)

If you applied `schema.sql` before phase 9, run `supabase/updates/phase-9.sql` once in the SQL editor, after `phase-8.sql`. It adds the email outbox rules (one waiting digest per person, a daily cap, retries), the status and youth council reply functions for Idéer, sending Månadens topp 5, the notification settings, the unsubscribe link and the admin reset of two-step verification. Every moderator function checks the account and writes the moderation log in the same transaction. It is safe to run again. New projects already have it. To check it, run `supabase/checks/phase-9.sql`: one PASS or FAIL row per check, then everything is undone.

**What the app emails.** One email kind: a status digest. When an idea someone follows changes status (Under granskning, Skickad till ungdomsrådet, Antagen, Inte just nu), it is added to that person's waiting digest. The digest goes out at 17:00 Stockholm time, at most one a day per person (20 hours apart), lists at most 10 ideas, and carries only titles, statuses and links. Nobody gets anything unless they turned on Notiser (off by default) and gave consent. The youth council reply sends no email. Every email has a link to Notiser and an unsubscribe link (also the one-click unsubscribe button in mail programs). At most 200 app emails go out per 24 hours (`email.dailyCap`), leaving at least 100 of Brevo's 300 a day for sign-in codes, invites and resets.

**Dry run.** Emails are only sent when `EMAIL_MODE=send`. Without it, the sender only logs what it would send (masked addresses) and changes nothing. In development, `/dev/emails` shows the digest in Swedish and English, the Notiser sheet and the unsubscribe page, and has a "Kör på prov" button for the dry run.

Set up, in this order:

1. **Brevo:** SMTP and API, SMTP tab, **Generate a new SMTP key**, name it `hear-me-out-app`. Keep the key that Supabase uses as it is. Check that the sender address you will use is verified (Senders, Domains and Dedicated IPs, Senders).
2. **`.env.local`** (and later Vercel): `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USER=<SMTP login from the SMTP tab>`, `SMTP_PASS=<the new key>`, `EMAIL_FROM=<verified sender>`, `EMAIL_FROM_NAME=Hear Me Out`, `APP_URL=http://localhost:3000` (the Vercel address in Vercel), `CRON_SECRET=<a long random string>`. Leave `EMAIL_MODE` out locally. Set `EMAIL_MODE=send` in Vercel only when you want real emails.
3. **Supabase, SQL editor:** run `supabase/updates/phase-9.sql`, then `supabase/checks/phase-9.sql`.
4. **Supabase, Database, Extensions:** turn on **pg_net**.
5. **Supabase, SQL editor:** save the two secrets in Vault, with your own values (the app address must be the public one; Supabase cannot reach localhost):
   ```sql
   select vault.create_secret('https://<your app>', 'hmo_app_url');
   select vault.create_secret('<the same value as CRON_SECRET in Vercel>', 'hmo_cron_secret');
   ```
   To change one later: `select vault.update_secret((select id from vault.secrets where name = 'hmo_app_url'), 'https://<new address>');`
6. **Supabase, SQL editor:** run `supabase/cron.sql` again. It adds the job `hmo-outbox`, which calls the app every 5 minutes, only while an email is due.
7. **Supabase, Authentication, URL Configuration, Redirect URLs:** add `http://localhost:3000/moderator/nytt-losenord` and `https://<your app>/moderator/nytt-losenord`.
8. **Supabase, Authentication, Emails, Templates, Reset password:** replace the template. The link opens a page with a button, so a link checker cannot use it up. A moderator who has two-step verification must enter the code from the authenticator app before choosing a new password.

   Subject:
   ```
   {{ if eq (or .Data.locale "sv") "en" }}Choose a new password for Hear Me Out{{ else }}Välj ett nytt lösenord till Hear Me Out{{ end }}
   ```
   Body (message):
   ```html
   {{ if eq (or .Data.locale "sv") "en" }}
   <h2>New password</h2>
   <p>Someone asked to reset the password for your moderator account in Hear Me Out. Open the link to choose a new password. You will also need the code from your authenticator app.</p>
   <p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">Choose a new password</a></p>
   <p>The link works once and only for a short time. If you did not ask for this, you can ignore this email: your password stays the same.</p>
   {{ else }}
   <h2>Nytt lösenord</h2>
   <p>Någon har bett om att återställa lösenordet till ditt moderatorkonto i Hear Me Out. Öppna länken för att välja ett nytt lösenord. Du behöver också koden från din autentiseringsapp.</p>
   <p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">Välj ett nytt lösenord</a></p>
   <p>Länken fungerar en gång och bara en kort stund. Har du inte bett om det kan du strunta i det här mejlet: ditt lösenord är kvar som förut.</p>
   {{ end }}
   ```
   `{{ .Data.locale }}` is the language the moderator used on the sign-in page. Reset emails go through Brevo like sign-in codes and are limited to 3 per address and 10 per network per hour (`email.resetsPerEmailPerHour`, `resetsPerIpPerHour`). Only active staff with a confirmed address get one; the page shows the same message either way.

**Lost phone.** An admin presses **Nollställ tvåstegsverifiering** next to the person on `/moderator/admin`. The person is signed out everywhere and sets up the authenticator app again with a new QR code at the next sign-in. An admin cannot reset their own. If the only admin loses their phone: in Supabase, Authentication, Users, open the user and remove the MFA factor there.

**Statuses (Idéer, `/moderator/ideer`).** Ändra status offers Ny, Under granskning, Skickad till ungdomsrådet, Antagen and Inte just nu (with a required reason, shown to everyone). Klar needs an outcome text and is offered for Antagen, Planerad and Klar ideas. Planerad is not in the list: it comes from creating an event (see phase 10). **Månadens topp 5** (`/moderator/topp5`) lists closed months waiting to be sent; Skicka till ungdomsrådet sets the ideas still Under granskning to Skickad till ungdomsrådet, once per month.

### Questions, polls and info posts (phase 8)

If you applied `schema.sql` before phase 8, run `supabase/updates/phase-8.sql` once in the SQL editor, after `phase-7.sql`. It adds English scale labels and length checks to posts, the functions for creating, publishing, closing and deleting posts (each one checks the account and writes the moderation log in the same transaction), the function that saves a poll answer, and a change to `public_poll_results` so an open poll's counts are only shown to someone who answered it. It is safe to run again. New projects already have it. No new scheduled job.

To check it, run `supabase/checks/phase-8.sql` in the SQL editor. It makes test accounts and posts, answers, edits, closes and deletes, shows one PASS or FAIL row per check and then undoes everything.

The app needs `phase-8.sql` before it is used with this code: the Frågor tab reads the new columns.

Moderators find the page under Frågor och inlägg (`/moderator/fragor`). Deadlines are typed in Stockholm time. A poll closes by itself at its deadline; no job is needed.

### Merging duplicate ideas (phase 7)

If you applied `schema.sql` before phase 7, run `supabase/updates/phase-7.sql` once in the SQL editor, after `phase-6.sql`. It adds the similarity search (pg_trgm with the synonym list from `src/config/app.ts`), the merge, dismiss and undo functions (each one checks the account and writes the moderation log in the same transaction), the lookup that sends a merged idea's link to the idea it was merged into, and the changes to voting and Mina idéer that count a merged family's voters once. It is safe to run again. New projects already have it. No new scheduled job.

To check it, run `supabase/checks/phase-7.sql` in the SQL editor. It makes test accounts and ideas, merges, dismisses and undoes, shows one PASS or FAIL row per check and then undoes everything.

The app needs `phase-7.sql` before it is used with this code: Mina idéer and links to ideas read the new columns and functions.

### Moderator area (phase 6)

If you applied `schema.sql` before phase 6, run `supabase/updates/phase-6.sql` once in the SQL editor, then run `supabase/cron.sql` again (it adds the moderation log job). It adds staff names, the report function, the moderator functions (each one checks the account and writes the moderation log in the same transaction) and the staff list for the admin page. It is safe to run again. New projects already have it.

To check it, run `supabase/checks/phase-6.sql` in the SQL editor. It makes test accounts and ideas, runs every moderator function (also as a youth account and as a deactivated moderator), shows one PASS or FAIL row per check and then undoes everything.

Dashboard settings for moderators (once):

1. **Authentication, Sign In / Providers, Email:** the Email provider is already on (phase 3), and it also allows password sign-in. Set **Minimum password length** to `12` (`moderator.passwordMin`) if the setting is there.
2. **Authentication, Multi-Factor** (or **Sign In / Providers, Multi-Factor**): **TOTP (App Authenticator)** on. It is on by default and free.
3. **Authentication, URL Configuration, Redirect URLs:** add `http://localhost:3000/moderator/valkommen` and, once deployed, `https://<your app>/moderator/valkommen`. The invite link only works for addresses on this list.
4. **Authentication, Emails, Templates, Invite user:** replace the template. The link takes the person to the welcome page, where they press Fortsätt, choose a password and set up two-step verification. The token is only used when they press Fortsätt, so a link checker in an email program cannot use it up.

   Subject:
   ```
   {{ if eq (or .Data.locale "sv") "en" }}You are invited to moderate Hear Me Out{{ else }}Du är inbjuden som moderator i Hear Me Out{{ end }}
   ```
   Body (message):
   ```html
   {{ if eq (or .Data.locale "sv") "en" }}
   <h2>Welcome to Hear Me Out</h2>
   <p>You are invited to the moderator area. Open the link, choose a password and set up two-step verification with an authenticator app on your phone.</p>
   <p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite">Accept the invitation</a></p>
   <p>The link works once and only for a short time. If it has stopped working, ask the person who invited you for a new invitation. If you did not expect this email, you can ignore it.</p>
   {{ else }}
   <h2>Välkommen till Hear Me Out</h2>
   <p>Du är inbjuden till moderatorytan. Öppna länken, välj ett lösenord och ställ in tvåstegsverifiering med en autentiseringsapp i mobilen.</p>
   <p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite">Ta emot inbjudan</a></p>
   <p>Länken fungerar en gång och bara en kort stund. Har den slutat fungera, be den som bjöd in dig om en ny inbjudan. Om du inte väntade dig det här mejlet kan du strunta i det.</p>
   {{ end }}
   ```
   `{{ .Data.locale }}` is the admin's language when the invite was sent. Supabase uses the **Email OTP Expiration** setting (600 seconds since phase 3, shared with the youth sign-in codes) for invite links too, so an invite link stops working after 10 minutes. If the link expired before it was used, press **Skicka ny inbjudan** next to the person on `/moderator/admin` (shown for moderators who have not used their link). The new email uses the person's language from the first invite, and the old link stops working. Once a link has been used, the person signs in on `/moderator/login` and sets up two-step verification there.
5. Invitations go through Brevo like the sign-in codes and count against the same limits.

**How moderator sign-in works:** `/moderator/login` asks for email and password, then a 6-digit code from an authenticator app (Supabase Auth MFA). The first time, the page shows a QR code to set up the app. A moderator session ends 12 hours after the password sign-in (`moderator.sessionHours`). Youth and staff use the same sign-in cookies, so signing in as a moderator in a browser signs out a youth account there, and the other way round.

**Forgot password and lost phone (phase 9):** see "Emails, password reset and statuses (phase 9)" above.

### Voting and the monthly cycle (phase 5)

If you applied `schema.sql` before phase 5, run `supabase/updates/phase-5.sql` once in the SQL editor. It adds the functions that save and take back a vote, ranks the cycle at any moment, prepares the top 5 when a cycle closes, and lets signed-out visitors read the (empty) list of their own votes. It is safe to run again. New projects already have it. Then turn on the scheduled job (below).

To check the ranking and the cycle without waiting a month, run `supabase/checks/phase-5.sql` in the SQL editor. It votes with test accounts in the year 2030, closes test cycles, shows one PASS or FAIL row per check and then undoes everything.

### Posting ideas (phase 4)

If you applied `schema.sql` before phase 4, run `supabase/updates/phase-4.sql` once in the SQL editor. It adds the posting log for the limits (3 ideas per day, 10 per week), the functions that post an idea and delete your own idea while it is Ny, and more columns in the Mina idéer view. It is safe to run again. New projects already have it.

### Sign-in with a 6-digit code (phase 3)

Do these steps once in the Supabase dashboard before testing sign-in. Sign-in codes are sent through Brevo (custom SMTP, step 4), set up in phase 3: Supabase does not let you edit the email templates while it uses its own built-in sender. Menu names are from the dashboard in December 2026; if a name has moved, search the dashboard for the setting in bold.

1. **SQL editor:** if you applied `schema.sql` before phase 3, run `supabase/updates/phase-3.sql` once (adds the function that looks up an account's id by email, so the code email can be in the right language). New projects already have it.
2. **Authentication, Sign In / Providers, Email:**
   - **Enable Email provider:** on.
   - **Confirm email:** on (the code is the confirmation).
   - **Secure email change:** on.
   - **Email OTP Expiration:** `600` seconds (10 minutes, `limits.codeValidMinutes`).
   - **Email OTP Length:** `6` (`limits.codeLength`). Some projects default to 8, so check it.
   - Save.
3. **Authentication, Sign In / Providers, User Signups:** **Allow new users to sign up** on. Leave **anonymous sign-ins** off.
4. **Custom SMTP through Brevo** (free plan):
   - In Brevo: verify a sender address (Senders, Domains and Dedicated IPs, Senders), then create an **SMTP key** (SMTP and API, SMTP tab). The SMTP key is not your Brevo password and not an API key.
   - In Supabase, **Authentication, Emails, SMTP Settings**: enable custom SMTP. Host `smtp-relay.brevo.com`, port `587`, username = the SMTP login shown on Brevo's SMTP tab, password = the SMTP key, sender email = the verified sender, sender name `Hear Me Out`. Save.
   - The key lives only in the Supabase dashboard. The app never sees it.
5. **Authentication, Emails, Templates.** Two templates send a code. Replace both. New people get **Confirm signup**, people who already have an account get **Magic link or OTP**. Use the same subject and body in both:

   Subject:
   ```
   {{ if eq (or .Data.locale "sv") "en" }}Your Hear Me Out code: {{ .Token }}{{ else }}Din kod till Hear Me Out: {{ .Token }}{{ end }}
   ```
   Body (message):
   ```html
   {{ if eq (or .Data.locale "sv") "en" }}
   <h2>Your sign-in code</h2>
   <p>Enter this code in Hear Me Out to sign in:</p>
   <p style="font-size:28px;font-weight:800;letter-spacing:6px;font-family:monospace">{{ .Token }}</p>
   <p>The code works for 10 minutes. If you did not ask for it, you can ignore this email.</p>
   {{ else }}
   <h2>Din inloggningskod</h2>
   <p>Skriv in den här koden i Hear Me Out för att logga in:</p>
   <p style="font-size:28px;font-weight:800;letter-spacing:6px;font-family:monospace">{{ .Token }}</p>
   <p>Koden gäller i 10 minuter. Har du inte bett om den kan du strunta i det här mejlet.</p>
   {{ end }}
   ```
   There is no link in the email on purpose (brief 5.6: links often open in another browser). `{{ .Data.locale }}` is the language stored on the account; the app sets it to the language the person uses when they ask for a code.
6. **Authentication, Rate Limits:** leave the defaults. With custom SMTP, Supabase's limit for auth emails starts at **30 per hour for the whole project**; raise it there if many people sign in at once (for example a launch at the youth centre), but stay well under Brevo's 300 per day. The app has its own limits too (5 codes per email and 20 per network per hour, `limits` in `src/config/app.ts`).
7. **Authentication, URL Configuration:** **Site URL** `http://localhost:3000` for now (the deployed address later). It is not used by the code email, but Supabase requires it.

**Email limits for sign-in codes:**
- Codes go out through Brevo, so any address can sign in (Supabase's built-in sender, which only reached the project's team members at 2 emails per hour, is no longer used).
- Brevo's free plan allows **300 emails per day in total**, shared with the app emails added in phase 9 (see External services).
- Supabase's own hourly cap for auth emails (step 6) applies on top. When either limit is reached, the app shows "Vi kunde inte skicka koden just nu. Försök igen om en stund." and the server log names the error code.

**How sign-in works:** the app asks Supabase to email a code, checks the code on the server, and keeps the session in cookies. `src/proxy.ts` refreshes the session on each request and ends it 90 days after sign-in (`limits.sessionDays`). A person who enters the code but leaves the consent screen is signed out, and if they never gave consent their account (which holds only the email) is deleted at once.

### Create the first admin

Run `phase-6.sql` first. One account is either a youth account or a staff account, never both, so use an address that has never signed in to the youth app (for example a work address, or your address with `+admin` before the @ if your email service supports it).

1. In the Supabase dashboard, open **Authentication, Users, Add user, Create new user**. Enter the address and a password of at least 12 characters, and tick **Auto Confirm User**.
2. Run this in the SQL editor (replace the address and the name). It only changes an account that was never used in the youth app:

```sql
update public.profiles
set role = 'admin', display_name = 'Ditt namn', active = true
where id = (select id from auth.users where lower(email) = lower('admin@example.org'))
  and age_confirmed_at is null
  and privacy_consent_at is null;

-- Should show one row with role admin:
select p.role, p.display_name, p.active
from public.profiles p join auth.users u on u.id = p.id
where lower(u.email) = lower('admin@example.org');
```

3. Open `/moderator/login`, sign in with the address and password, scan the QR code with an authenticator app and enter the code.

Admins invite other moderators from `/moderator/admin`. There is no self sign-up for staff: a new account always starts as a youth account, and only an admin (or this snippet) can make it staff.

## External services

| Service | Used for | Plan |
|---|---|---|
| Supabase | Postgres database and sign-in (Stockholm region) | Free |
| Brevo | Sign-in codes (through Supabase custom SMTP, since phase 3) and app emails (phase 9) | Free, 300 emails per day |
| Vercel | Hosting | Hobby |

Everything runs on free tiers. Known limits and how the app handles them:

- **Supabase pauses a Free project after 7 days without activity.** While paused the app shows an error and scheduled jobs do not run. To wake it: open the Supabase dashboard, select the project and press "Restore project" (takes a few minutes). Jobs are written to catch up on the next run. A project paused for a long time may need more steps; check Supabase's current rules.
- **Brevo allows 300 emails per day in total**, shared by sign-in codes and app emails. The app sends at most a configured daily number of app emails (`limits.emailDailyCap` in `src/config/app.ts`, default 200) and keeps the rest queued for the next day, so sign-in codes always have room. Nothing is lost.
- **Sender address:** without our own domain, the sender is a single verified address. Mail from a free webmail address sent through Brevo can land in spam. Testers should check their spam folder. Buying a domain would fix this but costs money.
- **Time-boxed sessions are a paid Supabase feature**, so the app ends sessions after 90 days itself.

## Scheduled jobs

Scheduled jobs run inside Supabase with pg_cron (free), not Vercel Cron (Hobby runs cron at most once a day). They live in `supabase/cron.sql`. To turn them on:

1. In the Supabase dashboard open Database, Extensions, search for **pg_cron** and turn it on.
2. Run `supabase/cron.sql` in the SQL editor. Run it again whenever the file changes (it replaces jobs with the same name).

The jobs:

- **Monthly cycle** (`hmo-cycle`, every hour at minute 7, phase 5): a cycle is a calendar month in Stockholm and closes at midnight on the 1st. The job ranks the closed month on the votes cast before midnight, stores the top 5 eligible ideas (at least 10 votes, ties to the idea that reached its count first) and sets them to Under granskning, which takes them out of Swipa and Topplista. It also opens the new month. Months before the job first ran are never closed. Staff review and send the top 5 on `/moderator/topp5` (phase 9). If the values in `src/config/app.ts` (`cycle`) change, change them in `cron.sql` too and run it again.
- **Moderation log retention** (`hmo-modlog`, every night at 03:17 UTC, phase 6): the original text of edited ideas is cleared after 30 days and log rows are deleted after 12 months (`retention` in `src/config/app.ts`).
- **Email outbox** (`hmo-outbox`, every 5 minutes, phase 9): calls `/api/cron/outbox` on the app with `CRON_SECRET`, only when an email is due. Each call sends at most 30 emails (`email.batchPerRun`). Needs pg_net and the two Vault secrets (see phase 9 above).
- retention cleanup and inactive accounts (phase 12)

## Project structure

- `src/app` routes. Youth routes in `src/app/(youth)`, moderator routes in `src/app/(moderator)/moderator` (own layout; see "Moderator area security").
- `src/components/screens` one component per screen. `src/components/ui` shared building blocks.
- `src/config/app.ts` every setting that might change.
- `src/i18n/sv.json`, `src/i18n/en.json` every piece of UI and email text.
- `src/server` server-only code (database, rules, email, cycle).
- `supabase/schema.sql`, `supabase/seed.sql`.

## Moderator area security

How the moderator area is protected (brief 4, 5.15):

- **Own route group and layout** (`src/app/(moderator)`), never linked from youth screens (a unit test checks the youth files). Pages are marked noindex.
- **Request proxy** (`src/proxy.ts`): every `/moderator` route is checked before it renders. A youth account (or a deactivated staff account) gets the same 404 as any unknown address, also on the sign-in and welcome pages. A signed-out visitor is sent to `/moderator/login`.
- **Server check in every page and server action** (`src/server/moderator/guard.ts`), because server actions can be called from any page and a layout check does not protect the pages under it. The user is verified with the auth server, the token's signature is checked, and the role and `active` flag are read from the database on every request. A unit test fails if an action or page is added without the check.
- **Password plus two-factor:** the area needs a session that started with the password (`amr` contains `password`) and has a verified TOTP factor (`aal2`). A session from the youth email code or from an invite link is never enough, even with two-factor added. Staff accounts are never sent youth sign-in codes, and the youth actions (consent, delete account) refuse staff accounts.
- **12-hour moderator sessions**, rate limits on password attempts (10 per email and 30 per network per hour), on two-factor codes (10 per account per hour) and on invites (20 per admin per hour), on top of Supabase's own limits.
- **Database functions check again:** every moderator function checks that the acting account is active staff (or an admin) and writes the moderation log in the same transaction, so no change is ever unlogged. Only server code with the secret key can call them; anon and signed-in users cannot.
- **Roles cannot be self-assigned:** new accounts start as youth; only an admin (or the README snippet) makes staff, and only from an account never used in the youth app. Signed-in users have no write access to `profiles`.
- **Deactivation** sets `active = false` (refused on the next request) and bans the account in Supabase Auth (no new sign-in, no token refresh). Admins cannot deactivate themselves, so there is always an active admin.
- **No youth emails for moderators:** authors and reporters are shown as "Användare 4F9A", a keyed hash of the user id that cannot be turned back into the id or email. The staff list (admins only) returns staff rows only.
- **Invite links** are used only when the person presses Fortsätt, and choosing a password is only allowed for an invite session of an active staff account without two-factor.

## Att bekräfta med kommunen

Open questions for the municipality. These are questions, not legal conclusions.

- **Legal basis:** is it consent, or the municipality's public task? The answer changes the consent wording in the app.
- **Age:** as far as we know, 13 is the age Sweden set for consent to online services under GDPR. Is that right, and is it acceptable that people under 13 can browse but not sign in?
- **Data controller:** who is the data controller, and who signs data processing agreements with the database host (Supabase) and the email service (Brevo)?
- **Data location:** the database is in Stockholm (EU). Is Brevo acceptable as a sub-processor?
- **Retention periods:** sign-in codes 10 minutes; inactive accounts deleted after 12 months, with a notice 14 days before; RSVPs deleted 90 days after the event; sent emails removed from the outbox after 30 days; original text in the moderation log cleared after 30 days, log rows kept 12 months. Are these acceptable?
- **Moderators:** who may be a moderator, how quickly must new ideas be reviewed (for example within one working day), and how are staff who leave removed?
- **Accessibility:** which requirements apply under the Swedish law on accessibility of digital public services?
- **Consent text:** who approves the information and consent text?
- **Organisation name and contact** for the privacy text (`privacy.organisation` and `privacy.contact` in `src/config/app.ts`).
