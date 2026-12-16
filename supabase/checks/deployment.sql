-- Checks for going live (phase 13). Run in the SQL editor after the deployment steps in the README ("Deploy").
-- Read only: it changes nothing and never shows a secret value. One row per check: PASS, FAIL or INFO
-- (INFO is something to look at, not an error). Rules: docs/plan.md, section T.

create or replace function pg_temp.deployment_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  v_url text;
  v_count int;
  v_text text;
  r record;
begin
  -- Extensions
  res := res || (case when exists (select 1 from pg_extension where extname = 'pg_cron')
    then 'PASS pg_cron is on' else 'FAIL pg_cron is off (Database, Extensions, pg_cron)' end);
  res := res || (case when exists (select 1 from pg_extension where extname = 'pg_net')
    then 'PASS pg_net is on' else 'FAIL pg_net is off (Database, Extensions, pg_net)' end);

  -- Vault secrets (only their shape is checked, never shown)
  if to_regclass('vault.decrypted_secrets') is null then
    res := res || 'FAIL Vault is not available in this project'::text;
  else
    execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'hmo_app_url' limit 1$q$ into v_url;
    if v_url is null then
      res := res || 'FAIL the Vault secret hmo_app_url is missing'::text;
    elsif v_url !~ '^https://[^/]+$' then
      res := res || 'FAIL hmo_app_url must be the public https address without a path or a trailing slash'::text;
    elsif v_url ~ 'localhost|127\.0\.0\.1' then
      res := res || 'FAIL hmo_app_url points at this computer; Supabase cannot reach it'::text;
    else
      res := res || ('PASS hmo_app_url is set (' || v_url || ')');
    end if;
    execute $q$select count(*) from vault.decrypted_secrets where name = 'hmo_app_url'$q$ into v_count;
    if v_count > 1 then
      res := res || ('FAIL hmo_app_url exists ' || v_count || ' times; keep one');
    end if;

    execute $q$select length(decrypted_secret) from vault.decrypted_secrets where name = 'hmo_cron_secret' limit 1$q$ into v_count;
    res := res || (case
      when v_count is null then 'FAIL the Vault secret hmo_cron_secret is missing'
      when v_count < 16 then 'FAIL hmo_cron_secret is shorter than 16 characters'
      else 'PASS hmo_cron_secret is set (' || v_count || ' characters; it must equal CRON_SECRET in Vercel)' end);
  end if;

  -- Scheduled jobs
  if to_regclass('cron.job') is not null then
    for r in select j.name, exists (select 1 from cron.job c where c.jobname = j.name and c.active) as ok
             from unnest(array['hmo-cycle', 'hmo-retention', 'hmo-outbox']) as j(name) loop
      res := res || (case when r.ok then 'PASS job ' || r.name || ' is scheduled'
        else 'FAIL job ' || r.name || ' is missing (run supabase/cron.sql)' end);
    end loop;
    res := res || (case when exists (select 1 from cron.job where jobname = 'hmo-modlog')
      then 'FAIL the old job hmo-modlog is still there (run supabase/cron.sql)' else 'PASS the old job hmo-modlog is gone' end);

    select count(*) into v_count
    from cron.job_run_details d join cron.job c on c.jobid = d.jobid
    where c.jobname like 'hmo-%' and d.status = 'failed' and d.start_time > now() - interval '24 hours';
    res := res || (case when v_count = 0 then 'PASS no job failed in the last 24 hours'
      else 'FAIL ' || v_count || ' job runs failed in the last 24 hours (see the query in cron.sql)' end);
  end if;

  -- Calls from pg_net to the app (pg_net keeps responses for about 6 hours)
  if to_regclass('net._http_response') is not null then
    execute $q$select string_agg(coalesce(status_code::text, 'no answer: ' || coalesce(error_msg, '?')), ', ' order by id desc)
               from (select id, status_code, error_msg from net._http_response order by id desc limit 5) x$q$ into v_text;
    res := res || (case
      when v_text is null then 'INFO no calls to the app in the last hours (normal while no email is due)'
      when v_text ~ '^200' then 'PASS the last call to the app answered 200 (latest first: ' || v_text || ')'
      when v_text ~ '^401' then 'FAIL the app answered 401: hmo_cron_secret differs from CRON_SECRET in Vercel, or Deployment Protection is on'
      when v_text ~ '^503' then 'FAIL the app answered 503: CRON_SECRET is not set in Vercel (redeploy after adding it)'
      when v_text ~ '^404' then 'FAIL the app answered 404: check hmo_app_url'
      else 'FAIL the last call to the app did not answer 200 (latest first: ' || v_text || ')' end);
  end if;

  -- Email outbox
  select count(*) into v_count from public.email_outbox where status = 'queued' and send_after <= now() - interval '1 hour';
  res := res || (case when v_count = 0 then 'PASS no email has waited more than an hour past its time'
    else 'INFO ' || v_count || ' emails are more than an hour late (normal before EMAIL_MODE=send, or over the daily cap)' end);
  select count(*) into v_count from public.email_outbox where status = 'failed' and created_at > now() - interval '7 days';
  res := res || (case when v_count = 0 then 'PASS no email failed in the last 7 days'
    else 'INFO ' || v_count || ' emails failed in the last 7 days (check the SMTP values in Vercel and Brevo)' end);

  -- Sample content
  select (select count(*) from public.ideas where is_seed) + (select count(*) from public.posts where is_seed)
       + (select count(*) from public.events where is_seed) into v_count;
  res := res || (case when v_count = 0 then 'PASS no sample content left'
    else 'INFO ' || v_count || ' sample rows are still there (run supabase/remove-sample-content.sql before real users arrive)' end);

  -- Data retention job
  select max(ran_at) into v_text from public.retention_runs;
  res := res || (case
    when v_text is null then 'INFO the nightly cleanup has not run yet (it runs at 03:17 UTC)'
    when v_text::timestamptz > now() - interval '26 hours' then 'PASS the nightly cleanup ran at ' || v_text
    else 'FAIL the nightly cleanup last ran at ' || v_text || ' (check pg_cron and job hmo-retention)' end);

  return query select unnest(res);
end;
$$;

select * from pg_temp.deployment_checks();
