-- Scheduled jobs (decision Q25: Supabase pg_cron, no Vercel Cron). Run once in the SQL editor,
-- after turning on the pg_cron extension (Database, Extensions, pg_cron). Safe to run again:
-- cron.schedule replaces a job with the same name.
-- pg_cron runs in UTC. Every job is idempotent, so running often costs little and a paused project catches up.

-- Monthly cycle: every hour at minute 7, prepare the top 5 of a cycle that has closed and open the new month.
-- A cycle closes at midnight Stockholm time on the 1st, so it is prepared within the first hour of the month.
-- Values mirror src/config/app.ts (cycle.voteWindowMonths, cycle.minVotes, cycle.topN, cycle.timeZone).
select cron.schedule(
  'hmo-cycle',
  '7 * * * *',
  $$select public.run_cycle_jobs(interval '3 months', 10, 5, 'Europe/Stockholm')$$
);

-- Moderation log retention (brief section 9), every night at 03:17 UTC: original texts of edited ideas
-- are cleared after 30 days, log rows are deleted after 12 months.
-- Values mirror src/config/app.ts (retention.moderationBeforeTextDays, retention.moderationLogMonths).
select cron.schedule(
  'hmo-modlog',
  '17 3 * * *',
  $$select public.purge_moderation_log(30, 12)$$
);

-- Email outbox (phase 9, plan P1-7), every 5 minutes: when an email is due, calls the app's sender route through
-- pg_net. The route sends at most 30 per call and at most 200 per 24 hours (src/config/app.ts, email), so the
-- rest of Brevo's 300 a day stays free for sign-in codes. Nothing is called while nothing is due.
-- Needs the pg_net extension (Database, Extensions, pg_net) and two secrets in Supabase Vault, made once in the
-- SQL editor with your own values (see README, "Emails (phase 9)"):
--   select vault.create_secret('https://<your app>', 'hmo_app_url');
--   select vault.create_secret('<the same value as CRON_SECRET in Vercel>', 'hmo_cron_secret');
select cron.schedule(
  'hmo-outbox',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'hmo_app_url') || '/api/cron/outbox',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'hmo_cron_secret'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  where exists (
    select 1 from public.email_outbox o where o.status = 'queued' and o.send_after <= now()
  );
  $$
);

-- To see the jobs and their last runs:
--   select jobid, jobname, schedule, active from cron.job;
--   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
