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

-- Data retention (brief section 9, plan section S), every night at 03:17 UTC. One job for every cleanup: accounts
-- that never finished sign-in, inactive accounts (after the notice email), RSVPs after events, old answers, reports,
-- removed ideas, merge undo records, the email outbox, the moderation log, rate limit rows and the posting log.
-- Plain SQL, no pg_net. Each run stores a report with counts in retention_runs.
-- Values mirror src/config/app.ts (retention); a unit test checks that they agree.
-- To see what it would do without changing anything (a dry run), run in the SQL editor:
--   select public.run_retention();
-- It replaces the phase 6 job hmo-modlog (the moderation log rules are part of this job now).
do $$
begin
  if exists (select 1 from cron.job where jobname = 'hmo-modlog') then
    perform cron.unschedule('hmo-modlog');
  end if;
end;
$$;
select cron.schedule(
  'hmo-retention',
  '17 3 * * *',
  $$select public.run_retention(
    p_dry_run => false,
    p_unfinished_hours => 24,
    p_inactive_months => 12,
    p_notice_days => 14,
    p_rsvp_days => 90,
    p_outbox_days => 30,
    p_modlog_text_days => 30,
    p_modlog_months => 12,
    p_rate_limit_hours => 1,
    p_post_log_days => 7,
    p_report_months => 12,
    p_answer_months => 12,
    p_removed_idea_months => 12,
    p_merge_undo_days => 7,
    p_max_accounts => 50,
    p_runs_months => 12
  )$$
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
