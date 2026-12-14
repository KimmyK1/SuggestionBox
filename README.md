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
```

Phase 1 runs without any environment variables. Database code throws a clear error only when it is called without them.

## Environment variables

Put them in `.env.local` (never commit it) and in the Vercel project settings. Placeholders only, never real keys in this file.

| Variable | Needed from | Where to get it |
|---|---|---|
| `SUPABASE_URL` | phase 2 | Supabase dashboard, Project Settings, API: Project URL |
| `SUPABASE_PUBLISHABLE_KEY` | phase 2 | Same page: publishable key (or the legacy `anon` key as `SUPABASE_ANON_KEY`) |
| `SUPABASE_SECRET_KEY` | phase 2 | Same page: secret key (or the legacy `service_role` key as `SUPABASE_SERVICE_ROLE_KEY`). Server only. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | phase 9 | Brevo, SMTP and API, SMTP tab |
| `EMAIL_FROM`, `EMAIL_FROM_NAME` | phase 9 | A sender address verified in Brevo |
| `APP_URL` | phase 9 | The public address of the app, for example `https://example.vercel.app` |
| `CRON_SECRET` | phase 9 | Any long random string. Also stored in Supabase Vault for the scheduled jobs. |
| `TOKEN_SIGNING_SECRET` | phase 10 | Any long random string, used to sign email links |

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

Sign-in email settings (custom SMTP through Brevo) are added in phase 3.

### Create the first admin

1. In the Supabase dashboard, open Authentication, Users, and add a user with your email and a password.
2. Run this in the SQL editor (replace the address):

```sql
update public.profiles
set role = 'admin'
where id = (select id from auth.users where email = 'you@example.org');
```

Admins invite other moderators from `/moderator/admin` (phase 6). There is no self sign-up for staff.

## External services

| Service | Used for | Plan |
|---|---|---|
| Supabase | Postgres database and sign-in (Stockholm region) | Free |
| Brevo | Sign-in codes (through Supabase SMTP) and app emails | Free, 300 emails per day |
| Vercel | Hosting | Hobby |

Everything runs on free tiers. Known limits and how the app handles them:

- **Supabase pauses a Free project after 7 days without activity.** While paused the app shows an error and scheduled jobs do not run. To wake it: open the Supabase dashboard, select the project and press "Restore project" (takes a few minutes). Jobs are written to catch up on the next run. A project paused for a long time may need more steps; check Supabase's current rules.
- **Brevo allows 300 emails per day in total**, shared by sign-in codes and app emails. The app sends at most a configured daily number of app emails (`limits.emailDailyCap` in `src/config/app.ts`, default 200) and keeps the rest queued for the next day, so sign-in codes always have room. Nothing is lost.
- **Sender address:** without our own domain, the sender is a single verified address. Mail from a free webmail address sent through Brevo can land in spam. Testers should check their spam folder. Buying a domain would fix this but costs money.
- **Time-boxed sessions are a paid Supabase feature**, so the app ends sessions after 90 days itself.

## Scheduled jobs

Scheduled jobs run inside Supabase with pg_cron (free), not Vercel Cron (Hobby runs cron at most once a day). They are added in later phases in `supabase/cron.sql`:

- monthly cycle close and top 5 preparation (phase 5 and 9)
- email outbox sending, through a protected app route (phase 9)
- retention cleanup and inactive accounts (phase 12)

## Project structure

- `src/app` routes. Youth routes in `src/app/(youth)`, moderator routes in `src/app/(moderator)/moderator` (later phases).
- `src/components/screens` one component per screen. `src/components/ui` shared building blocks.
- `src/config/app.ts` every setting that might change.
- `src/i18n/sv.json`, `src/i18n/en.json` every piece of UI and email text.
- `src/server` server-only code (database, rules, email, cycle).
- `supabase/schema.sql`, `supabase/seed.sql`.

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
