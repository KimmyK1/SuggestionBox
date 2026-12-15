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

-- To see the jobs and their last runs:
--   select jobid, jobname, schedule, active from cron.job;
--   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
