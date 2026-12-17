# Hear Me Out (Bromma)

A mobile web app where young people in Bromma (Stockholm) suggest ideas for their area and youth centres, vote on each other's ideas, and answer questions from the municipality, youth centres, politicians and the youth council (ungdomsrådet). Every month the 5 most-voted ideas go to the youth council, and its answer is shown on the idea for everyone to see.

Status: all 13 phases are built, plus the first part of the feedback round (phase 14a: dark mode by default in the youth app, the categories Konst, Musik and Hälsa, share links, multiple-choice polls and a shared-device sign-in for iPads at youth centres). To go live, follow "Deploy (Vercel Hobby, free)" below.

## Run it locally

Requirements: Node.js 20 or newer, npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000 for the youth app and http://localhost:3000/moderator for the moderator area. Development builds also have review pages with sample screens: `/dev/tokens`, `/dev/ideas`, `/dev/questions`, `/dev/sign-in`, `/dev/emails` and `/dev/moderator`. They return 404 in production builds.

Checks:

```bash
npm run typecheck
npm run lint
npm run build
npm test
```

`npm test` runs the unit tests (Vitest): hold rules, validation, the monthly cycle and ranking, merging, posts and polls, events and invite links, emails, statistics, retention, the moderator guards, and a check that Swedish and English have the same texts. The database rules are checked by the SQL files in `supabase/checks` (see each phase below).

The app starts without environment variables, but every screen that reads data needs the Supabase values below.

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
3. For development and demos, run `supabase/seed.sql`. It adds the example content from the design. Every seed row is marked, and the app labels it "Exempelinnehåll" ("Sample content") in every build, production included. Remove it before real users arrive, see "Remove the sample content" below. To show the app to others, run `supabase/demo-content.sql` instead (see "Demo content" below).
4. Copy the URL and keys into `.env.local` (see above).
5. Turn on the scheduled jobs (see "Scheduled jobs" below).

### Demo content

`supabase/demo-content.sql` fills the app for showing it (phase 15, run after `phase-15.sql`): 14 ideas in every status and every category (two merged into a third, three under Blev av with outcome texts, several with a responsible department and a reply), the council question, an info post, an open and a closed poll of every type (choice, multiple choice, scale, text) with answers so the results show, and three upcoming and two past events with Ja and Nej answers. Dates are relative to when you run it. It replaces any earlier sample content (also from `seed.sql`), so it is safe to run again.

Everything is marked as sample content and labelled "Exempelinnehåll". Sample ideas never count in the monthly top 5 (they are listed after every real idea and are never eligible; Topplista shows them in their own section) and never in Statistik. The event answers come from 12 sample accounts with addresses like `demo-01@example.invalid` (`.invalid` can never receive mail). They never get an email: the outbox drops any email for a sample account, and the inactivity cleanup leaves them alone. Votes and poll answers are stored without an account.

### Remove the sample content

Remove the sample content before real users arrive: it still shows in the app with the "Exempelinnehåll" label, and real people can vote on it. In the SQL editor, run `supabase/remove-sample-content.sql`. It first shows how many sample ideas, posts, events and accounts there are, deletes only rows marked as sample (their votes, answers and event answers go with them) and the sample accounts, and then shows the counts again, which should all be 0. It is safe to run again. Real ideas never change. To bring the samples back in a test project, run `seed.sql` or `demo-content.sql` again.

### Guides and responsible department (phase 15)

The guided tours need no database change: whether someone has seen a tour is saved on the device (`hmo.tour` for youth, `hmo.modTour` for moderators). "Visa guiden igen" in Settings (youth) and in the Inställningar menu in the moderator sidebar starts a tour again.

The moderator tour walks through the whole area in sidebar order and opens each page itself: Kö (Ej granskat, Pausade, Anmälda, Dubbletter), Idéer and Ändra status, Månadens topp 5, Frågor och inlägg (a poll and an info post), Events, Statistik and Logg, plus Admin for admins only (14 steps for moderators, 15 for admins). It can be skipped at any step and "Visa guiden igen" starts it from the first step. The step list is in `src/components/moderator/tourSteps.ts`, the texts in `mod.tour.steps` in both language files.

If you applied `schema.sql` before phase 15, run `supabase/updates/phase-15.sql` once in the SQL editor, after `phase-14.sql`. It adds who handles an idea (`ideas.handled_by`), a new version of the status function that saves it and logs it in Logg, and the column at the end of the two public idea views. It also adds the rules for the sample content (see "Demo content"): a sample flag on accounts, sample ideas after every real idea in the ranking and never eligible for the top 5, a guard that drops any email to a sample account, and a cleanup that leaves sample accounts alone. It changes no existing ideas and is safe to run again. New projects already have it. No new keys, no new scheduled job and no emails. The app also works against a database without it (it checks for the column once a minute), but the department can only be saved and shown once it has run. To check it, run `supabase/checks/phase-15.sql`: it makes test accounts and ideas, changes their status and department, shows one PASS or FAIL row per check and then undoes everything, so nothing stays.

**Editing the list of departments.** The list is `departments` in `src/config/app.ts`; the names are under `departments` in `src/i18n/sv.json` and `en.json` (`name` for the moderator list, `inline` for the youth text, for example "Skickad till Parkavdelningen" or "Sent to the parks department"). To add one, add a key (lower case letters, digits and `_`) to the list and its names to both files. Keep a key once ideas use it: an idea with a key that is no longer listed shows as Ungdomsrådet. An entry marked `other` (Annat) is shown to youth as "Skickad vidare".

### Feedback round (phase 14)

If you applied `schema.sql` before phase 14, run `supabase/updates/phase-14.sql` once in the SQL editor, after `phase-12.sql`. It makes dark mode the default for new accounts (existing accounts keep their choice) and adds multiple-choice polls (flervalsfråga): a new answer type, a column for the picked options, the number of people per poll in the public results, and new versions of the functions that save posts, take answers, count results and build the statistics. It changes no existing answers and is safe to run again. New projects already have it. No new keys and no new scheduled job. Run it before you deploy this version to Vercel: the app also works against a database without it, but multiple-choice polls can only be saved and answered once it has run. To check it, run `supabase/checks/phase-14.sql`: it makes test accounts and polls, answers them, shows one PASS or FAIL row per check and then undoes everything, so nothing stays.

The new categories Konst, Musik and Hälsa need no database change (categories are a list in `src/config/app.ts`). The shared-device sign-in ("Delad enhet") needs no database change and no new setting either: it uses cookies and the request proxy. Share links (Dela on ideas and events) use the addresses `/i/<id>` and `/events/<id>`; both open for signed-out visitors and need no setting in Supabase or Vercel.

### Data retention (phase 12)

If you applied `schema.sql` before phase 12, run `supabase/updates/phase-12.sql` once in the SQL editor, after `phase-11.sql`, and then run `supabase/cron.sql` again (it replaces the job `hmo-modlog` with `hmo-retention`). The update itself deletes nothing: it adds columns, a table, functions and a guard. It is safe to run again. New projects already have it. No new keys. To check it, run `supabase/checks/phase-12.sql`: it makes test accounts and rows dated before the year 2000 and runs the job as if it were 15 June 1999, so no real row is ever old enough to be touched; it compares your real rows before and after, shows one PASS or FAIL row per check and then undoes everything.

**What is kept for how long.** One job, `hmo-retention`, runs every night at 03:17 UTC and does every cleanup with the values in `retention` in `src/config/app.ts` (a unit test checks that `cron.sql` uses the same values):

| Data | Kept | Then |
|---|---|---|
| Account that never finished sign-in | 24 hours | Deleted |
| Youth account | 12 months after the last sign-in | Notice email 14 days before, then deleted. Nothing is deleted until the notice went out. |
| Ideas waiting for a moderator | Until reviewed | Deleted with the account |
| Votes, other ideas | As long as the idea | Kept, unlinked, when the account is deleted |
| Ideas removed by a moderator | 12 months after the removal | Deleted (kept when in a past top 5, with an event or in a merge) |
| Poll answers | 12 months after the poll closed | Unlinked from the person; hidden text answers lose their text |
| Handled reports | 12 months | Deleted |
| RSVPs and invite links | 90 days after the event | Deleted; the Ja, Nej and invited counts stay on the event |
| Merge undo records | 8 days | Deleted |
| Sent emails | 30 days | Deleted (cancelled and failed: 30 days after the last try) |
| Moderation log | Original text 30 days, rows 12 months | Cleared, deleted |
| Rate limit rows, posting limit rows | 1 hour, 7 days | Deleted |
| Run reports (`retention_runs`) | 12 months | Deleted |

The full list with reasons and edge cases is in `docs/plan.md`, section S.

**Dry run.** `select public.run_retention();` in the SQL editor shows what the next run would do and changes nothing (the dry run is the default). The admin page has a section Datarensning with the same numbers, the rules and the latest runs; it only ever runs the dry run. The real runs are listed with `select ran_at, report from public.retention_runs order by ran_at desc;`.

**Deleting accounts.** Every deletion (Radera konto, leaving the consent screen, the nightly job) goes through `public.delete_youth_account`, which refuses anything that looks like a staff account (role, staff name, two-step factor or an invite). On top of that, a guard in the database refuses to delete a moderator or admin from anywhere, also from the dashboard. Staff who leave are deactivated on the admin page. If a staff account really must be deleted, run this in the SQL editor with the account's id:

```sql
begin;
set local hmo.allow_staff_delete = 'on';
delete from auth.users where id = '<the id>';
commit;
```

**Inactivity notice.** A service email, sent through the outbox even when the person turned emails off, in the person's language, with the date after which the account is deleted. Signing in again keeps the account and cancels a notice that has not gone out. Until the outbox job runs (deployment), notices wait in the outbox and no inactive account is deleted.

**Consent text.** The privacy text now says that the app emails you once before an unused account is deleted. The consent version changed to `2026-12-v2`, so everyone sees the consent screen again at their next visit.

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

Set up, in this order (steps 4 to 7 need the public address; when you go live, follow "Deploy (Vercel Hobby, free)" instead, which covers them):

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

**How sign-in works:** the app asks Supabase to email a code, checks the code on the server, and keeps the session in cookies. `src/proxy.ts` refreshes the session on each request and ends it 90 days after sign-in (`limits.sessionDays`). On a shared device (the "Delad enhet" switch on the sign-in sheet, remembered by the device) the session cookies end with the browser, and the proxy ends the sign-in after 30 minutes without activity (`limits.sharedIdleMinutes`) or when the app was hidden for 5 minutes (`limits.sharedHiddenMinutes`). The open page also signs out on its own, shows "Du loggas ut snart" one minute before, and has a Logga ut button in the header. A person who enters the code but leaves the consent screen is signed out, and if they never gave consent their account (which holds only the email) is deleted at once.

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

## Deploy (Vercel Hobby, free)

Everything below stays on free plans: Vercel Hobby with its free `*.vercel.app` address, Supabase Free and Brevo free. No custom domain is needed. Keys go into Vercel and Supabase only, never into this file or a chat. Do the steps in this order.

### Before you start

- The code Vercel builds is what is on GitHub. Commit and push your work to the `main` branch first.
- You need two random values. Make each one on your own computer, for example in a terminal: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
  - `CRON_SECRET`: a new value for production. You will put the same value in Vercel and in Supabase Vault.
  - `TOKEN_SIGNING_SECRET`: use the **same** value as in your `.env.local`. Both use the same database, so invite links made in one must work in the other.

### 1. Vercel: create the project

1. Sign in at vercel.com with GitHub and choose the **Hobby** plan.
2. **Add New, Project**, pick this repository, **Import**. Vercel detects Next.js; leave the build settings as they are.
3. Open **Environment Variables** on the same screen and add these (the values from your `.env.local`, apart from the two noted):

   | Variable | Value |
   |---|---|
   | `SUPABASE_URL` | as in `.env.local` |
   | `SUPABASE_PUBLISHABLE_KEY` | as in `.env.local` |
   | `SUPABASE_SECRET_KEY` | as in `.env.local` |
   | `SMTP_HOST` | `smtp-relay.brevo.com` |
   | `SMTP_PORT` | `587` |
   | `SMTP_USER` | as in `.env.local` |
   | `SMTP_PASS` | as in `.env.local` (the app's own Brevo SMTP key) |
   | `EMAIL_FROM` | as in `.env.local` |
   | `EMAIL_FROM_NAME` | `Hear Me Out` |
   | `APP_URL` | `https://<project name>.vercel.app` for now; you correct it in step 2 if the address differs |
   | `CRON_SECRET` | the new production value |
   | `TOKEN_SIGNING_SECRET` | the same value as in `.env.local` |

   Leave `EMAIL_MODE` out for now. Without it the app sends no app emails (a dry run), so you can test safely.
4. **Deploy.** The first build takes a few minutes.

### 2. Vercel: address and region

1. Open the project, **Settings, Domains**. The production address is listed there, for example `https://hear-me-out-bromma.vercel.app`. You may edit it to another free `*.vercel.app` name if one is free. This is "your app" in every step below.
2. **Settings, Environment Variables:** make sure `APP_URL` is exactly that address, with `https://` and no slash at the end.
3. **Settings, Functions, Function Region:** choose **Stockholm, Sweden (arn1)**, next to the database. Hobby allows one region, which is all the app needs.
4. **Settings, Deployment Protection:** leave the default (only preview deployments are protected). The production address must stay public, because Supabase calls it to send emails.
5. **Deployments:** open the menu on the latest deployment and press **Redeploy**. Changed variables and the region only apply to a new deployment.

### 3. Supabase: addresses for sign-in links

**Authentication, URL Configuration:**

1. **Site URL:** `https://<your app>`.
2. **Redirect URLs:** add `https://<your app>/moderator/valkommen` (invites) and `https://<your app>/moderator/nytt-losenord` (password reset). Keep the `http://localhost:3000/...` lines so local development still works.

The youth sign-in uses a 6-digit code without a link, so it needs nothing here.

### 4. Supabase: pg_net

**Database, Extensions:** check that **pg_cron** is on and turn on **pg_net**. Both are free.

### 5. Supabase: the two Vault secrets

In the SQL editor, run this with your own two values. It creates the secrets, or updates them if they already exist:

```sql
do $$
declare
  v_url text := 'https://<your app>';                            -- no slash at the end
  v_secret text := '<the same value as CRON_SECRET in Vercel>';
begin
  if exists (select 1 from vault.secrets where name = 'hmo_app_url') then
    perform vault.update_secret((select id from vault.secrets where name = 'hmo_app_url'), v_url);
  else
    perform vault.create_secret(v_url, 'hmo_app_url');
  end if;
  if exists (select 1 from vault.secrets where name = 'hmo_cron_secret') then
    perform vault.update_secret((select id from vault.secrets where name = 'hmo_cron_secret'), v_secret);
  else
    perform vault.create_secret(v_secret, 'hmo_cron_secret');
  end if;
end $$;
```

Afterwards, delete this query from the SQL editor's saved queries, so the secret is only kept in Vault.

### 6. Supabase: the scheduled jobs

Run `supabase/cron.sql` in the SQL editor. It creates or replaces `hmo-cycle`, `hmo-retention` and `hmo-outbox` and removes the old `hmo-modlog`. The outbox job calls the app every 5 minutes, only while an email is due.

### 7. Test the connection (no email is sent)

`EMAIL_MODE` is still not set, so the app only reports what it would send. In the SQL editor:

```sql
select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'hmo_app_url') || '/api/cron/outbox',
  headers := jsonb_build_object(
    'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'hmo_cron_secret'),
    'Content-Type', 'application/json'
  ),
  body := '{}'::jsonb,
  timeout_milliseconds := 30000
);
```

Wait a few seconds, then:

```sql
select status_code, content, error_msg from net._http_response order by id desc limit 1;
```

Expected: `200` and content with `"mode":"dry-run"`. A `401` means `hmo_cron_secret` and `CRON_SECRET` differ (or the production address is protected); a `503` means `CRON_SECRET` is missing in Vercel or you did not redeploy after adding it; a `404` or no answer means `hmo_app_url` is wrong.

### 8. Check everything at once

Run `supabase/checks/deployment.sql`. It only reads and never shows a secret. Every row should be PASS or INFO:

- extensions, the two secrets, the three jobs, failed job runs in the last 24 hours;
- the last answers from the app to pg_net;
- late or failed emails in the outbox;
- sample content still in the database;
- the last run of the nightly cleanup (INFO until 03:17 UTC the first night).

### 9. Remove the sample content

Run `supabase/remove-sample-content.sql` before real users arrive (see "Remove the sample content" above). Run `deployment.sql` again: the sample row turns PASS.

### 10. Turn on real app emails

Only when you want app emails to go out (status digests, invites to events, the inactivity notice): in Vercel add `EMAIL_MODE` = `send`, then **Redeploy**. Sign-in codes, moderator invites and password resets go through Supabase and Brevo already and do not depend on this.

To stop app emails again, remove `EMAIL_MODE` and redeploy. Waiting emails stay queued; nothing is lost.

### What to check yourself afterwards

1. Open `https://<your app>` on a phone: the youth app loads in Swedish and in dark mode, and light mode works from settings. The moderator area starts light; Mörkt läge in its Inställningar menu switches it.
2. `https://<your app>/dev/tokens` shows a 404 page (development pages are off in production).
3. Sign in with your own email and the 6-digit code, accept the terms, post a test idea, then delete it.
4. `/moderator/login`: sign in as admin with password and authenticator code. The queue shows the test idea from step 3 while it exists.
5. On `/moderator/admin`, invite a second address you own: the email link must open `https://<your app>/moderator/valkommen`, not localhost.
6. On `/moderator/login`, use **Glömt lösenord** for a staff address: the link must open `https://<your app>/moderator/nytt-losenord`.
7. On `/moderator/admin`, the Datarensning section shows the dry run of the nightly cleanup.
8. After step 10, with your youth account turn on Notiser and vote for an idea (voters and authors follow an idea); then change that idea's status as a moderator on Idéer. The digest arrives after 17:00 Stockholm time. `net._http_response` shows `200` with `"mode":"send"`, and the outbox row is `sent`.
9. The next morning, run `deployment.sql` again: the nightly cleanup row is PASS.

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
- **Email outbox** (`hmo-outbox`, every 5 minutes, phase 9): calls `/api/cron/outbox` on the app with `CRON_SECRET`, only when an email is due. Each call sends at most 30 emails (`email.batchPerRun`). Needs pg_net and the two Vault secrets (see phase 9 above).
- **Data retention** (`hmo-retention`, every night at 03:17 UTC, phase 12): every cleanup in one SQL job, see "Data retention (phase 12)" above. It replaces `hmo-modlog` from phase 6 (the moderation log rules are part of it). Plain SQL, so it works without pg_net. If the values in `retention` in `src/config/app.ts` change, change them in `cron.sql` too and run it again.

## Project structure

- `src/app` routes. Youth routes in `src/app/(youth)`, moderator routes in `src/app/(moderator)/moderator` (own layout; see "Moderator area security").
- `src/components/screens` one component per screen. `src/components/ui` shared building blocks.
- `src/config/app.ts` every setting that might change.
- `src/i18n/sv.json`, `src/i18n/en.json` every piece of UI and email text.
- `src/server` server-only code (database, rules, email, cycle).
- `supabase/schema.sql` the whole database for a new project. `supabase/updates/phase-N.sql` the same changes for a project made in an earlier phase. `supabase/checks/phase-N.sql` the PASS or FAIL checks. `supabase/cron.sql` the scheduled jobs. `supabase/seed.sql` and `supabase/remove-sample-content.sql` add and remove the sample content.

## Moderator settings and dark mode (phase 17)

The moderator sidebar has an **Inställningar** button (a gear, above Logga ut). It opens a small menu with **Mörkt läge** (a switch) and **Visa guiden igen**. The menu closes with Escape, with a click outside it and when the focus leaves it with Tab; it works with the keyboard and screen readers (the button says whether the menu is open, the switch says whether it is on). The moderator area has no language setting, so the menu has none.

- The moderator area starts light. The choice is saved in the browser as `hmo.modTheme`, apart from the youth app's `hmo.theme`, so the two sides never change each other on a shared computer. It holds on every moderator page, the sign-in, two-step verification, invite and new password pages included.
- The theme is set before the page is drawn (the same boot script as the youth app in `src/components/ui/theme.ts`), so there is no flash of the wrong theme. If the browser blocks storage the switch still works for the visit and the next visit starts light.
- Dark mode uses the youth app's dark colours from `src/app/globals.css`. Colours change with a short fade, and at once with reduced motion. The authenticator QR code stays on white so it can be scanned. A chosen source chip in the post form now has dark text where white would fail contrast (amber in light mode, all four sources in dark mode).
- No database change. Tests: `src/components/moderator/settingsMenu.test.ts`.

To try it locally: `npm run dev`, open `http://localhost:3000/dev/moderator` (sample content, development only), open Inställningar at the bottom of the sidebar, turn on Mörkt läge and reload. `/moderator/login` follows the same choice.

## Moderator area speed

The Vercel functions run in the US (Hobby allows one region) and the database is in Stockholm, so every database or auth request from a page costs about a tenth of a second. The request proxy runs at Vercel's edge in Stockholm, next to the database. The moderator area keeps the number of requests a page waits for in a row low:

- **One check per request:** the guard verifies the token's signature on the server, then asks the auth server and reads the profile side by side. The layout and the page of one request share that check (React `cache`). Every page and action still calls the guard itself.
- **Fewer requests:** Kö reads each idea with its open reports and merge count in one request, Månadens topp 5 reads each month with its ideas and sender in one, Logg and Dubbletter read their parts side by side. The queue count in the sidebar does not hold up the page.
- **Instant feedback:** every moderator page has a `loading.tsx` skeleton, which the sidebar links prefetch (the skeleton, not the data). Actions call `refresh()` on the server, so the reply already carries the updated page (one request instead of two), and mark reviewed, approve, remove, merge, dismiss, close, delete and change status update the list at once and undo it if the server says no.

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
- **Retention periods:** sign-in codes 10 minutes; accounts that never finished sign-in deleted after 24 hours; inactive accounts deleted after 12 months, with a notice 14 days before; ideas still waiting for review deleted with the account; ideas removed by staff deleted 12 months after removal; poll answers unlinked 12 months after the poll closed; handled reports deleted after 12 months; RSVPs deleted 90 days after the event; sent emails removed from the outbox after 30 days; original text in the moderation log cleared after 30 days, log rows kept 12 months. Are these acceptable? (Full table in "Data retention (phase 12)".)
- **Logs at the providers:** Supabase keeps its own auth logs (with IP addresses) and Vercel its request logs, for periods set by each provider and plan. Are those periods acceptable, or must they be shortened or covered in the agreements?
- **Moderators:** who may be a moderator, how quickly must new ideas be reviewed (for example within one working day), and how are staff who leave removed?
- **Accessibility:** which requirements apply under the Swedish law on accessibility of digital public services?
- **Consent text:** who approves the information and consent text?
- **Organisation name and contact** for the privacy text (`privacy.organisation` and `privacy.contact` in `src/config/app.ts`).
