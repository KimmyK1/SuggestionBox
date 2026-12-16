-- Phase 12 (data retention). Run once in the SQL editor if schema.sql was applied before phase 12, after
-- phase-11.sql. New projects get this from schema.sql and do not need this file. Safe to run again.
-- Then run supabase/cron.sql again: it replaces the job hmo-modlog with hmo-retention.
-- Rules and edge cases: docs/plan.md, section S. Nothing in this file deletes data: it only adds columns, a table,
-- functions and a guard. Data is only deleted when the job runs (cron.sql) or someone deletes their account.

-- ---------------------------------------------------------------------------
-- Tables and indexes
-- ---------------------------------------------------------------------------

-- RSVPs and invite links are deleted 90 days after the event (brief 9, plan S4-17); the counts stay on the event.
alter table public.events add column if not exists rsvp_yes_count int;
alter table public.events add column if not exists rsvp_no_count int;
alter table public.events add column if not exists invited_count int;
alter table public.events add column if not exists no_answer_count int;
alter table public.events add column if not exists rsvps_cleared_at timestamptz;

-- What each real run of the retention job did (plan S1): counts only, no ids. Kept 12 months.
create table if not exists public.retention_runs (
  id bigserial primary key,
  ran_at timestamptz not null default now(),
  report jsonb not null
);
alter table public.retention_runs enable row level security;

create index if not exists idea_post_log_created_idx on public.idea_post_log (created_at);
create index if not exists rate_limit_created_idx on public.rate_limit_events (created_at);
create index if not exists retention_runs_ran_idx on public.retention_runs (ran_at);
create index if not exists outbox_kind_user_idx on public.email_outbox (user_id, kind);

-- ---------------------------------------------------------------------------
-- Data retention (brief section 9, plan section S). Server code (secret key) and pg_cron only.
-- Every cleanup has a dry run that reports what it would do and changes nothing.
-- ---------------------------------------------------------------------------

-- When an account was last active (plan S4-10): the latest of the last sign-in (Supabase and the app's own
-- record) and the account's creation. A session lasts at most 90 days, so anyone using the app signed in recently.
create or replace function public.account_last_activity(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at)
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = p_user;
$$;

-- Staff profiles are never deleted by mistake (plan S3-3): not by the app, a job, the dashboard or SQL.
-- Staff leave by being deactivated. To delete one on purpose, run in one transaction:
--   set local hmo.allow_staff_delete = 'on'; delete from auth.users where id = '<id>';
create or replace function public.guard_staff_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role in ('moderator', 'admin') and coalesce(current_setting('hmo.allow_staff_delete', true), '') <> 'on' then
    raise exception 'staff_delete_blocked' using errcode = '42501',
      hint = 'Staff accounts are deactivated, not deleted. See README, "Data retention (phase 12)".';
  end if;
  return old;
end;
$$;

drop trigger if exists profiles_guard_staff_delete on public.profiles;
create trigger profiles_guard_staff_delete
  before delete on public.profiles
  for each row execute function public.guard_staff_delete();

-- The one safe path for deleting a youth account (brief 5.6, plan S3), used by "Radera konto", the consent screen
-- and the nightly job. Refuses, and changes nothing, unless the account is clearly a youth account: a profile with
-- role youth, no staff name, no two-step factor and never invited (invites are for staff only).
-- In one transaction it deletes the person's ideas that are still waiting for a moderator (held, never public,
-- plan S1) and then the auth user. The cascades delete the profile, notification settings, RSVPs, invite links,
-- followed ideas, the posting log and waiting emails; votes, other ideas, answers and reports stay, unlinked.
-- p_dry_run (the default) only reports what would happen. Returns counts only, never ids or addresses.
create or replace function public.delete_youth_account(p_user uuid, p_dry_run boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_name text;
  v_invited timestamptz;
  v_factors int;
  v_report jsonb;
begin
  if p_user is null then
    return jsonb_build_object('result', 'not_found');
  end if;
  if not p_dry_run then
    -- Holds the row until the end, so the role cannot change between the check and the delete.
    perform 1 from public.profiles where id = p_user for update;
  end if;
  select p.role, p.display_name into v_role, v_name from public.profiles p where p.id = p_user;
  if not found or not exists (select 1 from auth.users u where u.id = p_user) then
    return jsonb_build_object('result', 'not_found');
  end if;
  select u.invited_at into v_invited from auth.users u where u.id = p_user;
  select count(*) into v_factors from auth.mfa_factors f where f.user_id = p_user;
  if v_role is distinct from 'youth' or v_name is not null or v_invited is not null or v_factors > 0 then
    return jsonb_build_object('result', 'refused');
  end if;

  v_report := jsonb_build_object(
    'result', case when p_dry_run then 'would_delete' else 'deleted' end,
    'held_ideas_deleted', (select count(*) from public.ideas i where i.author_id = p_user and i.visibility = 'held'),
    'ideas_unlinked', (select count(*) from public.ideas i where i.author_id = p_user and i.visibility <> 'held'),
    'votes_unlinked', (select count(*) from public.votes v where v.user_id = p_user),
    'answers_unlinked', (select count(*) from public.answers a where a.user_id = p_user),
    'reports_unlinked', (select count(*) from public.reports r where r.user_id = p_user),
    'rsvps_deleted', (select count(*) from public.rsvps r where r.user_id = p_user),
    'invite_links_deleted', (select count(*) from public.invite_tokens t where t.user_id = p_user),
    'emails_deleted', (select count(*) from public.email_outbox o where o.user_id = p_user),
    'followed_ideas_deleted', (select count(*) from public.idea_followers f where f.user_id = p_user)
  );
  if p_dry_run then
    return v_report;
  end if;

  delete from public.ideas where author_id = p_user and visibility = 'held';
  delete from auth.users where id = p_user;
  return v_report;
end;
$$;

-- The nightly retention job (brief section 9, plan S1 to S4). Scheduled in cron.sql with the values from
-- src/config/app.ts (retention). p_dry_run (the default) only counts. p_now is the moment to count from; it can
-- never be later than the real time. The checks pass a moment in 1999, so no real row is ever old enough to match.
-- Accounts are deleted through delete_youth_account, at most p_max_accounts per kind per run.
-- Returns one JSON object with counts only; a real run also stores it in retention_runs.
create or replace function public.run_retention(
  p_dry_run boolean default true,
  p_unfinished_hours int default 24,
  p_inactive_months int default 12,
  p_notice_days int default 14,
  p_rsvp_days int default 90,
  p_outbox_days int default 30,
  p_modlog_text_days int default 30,
  p_modlog_months int default 12,
  p_rate_limit_hours int default 1,
  p_post_log_days int default 7,
  p_report_months int default 12,
  p_answer_months int default 12,
  p_removed_idea_months int default 12,
  p_merge_undo_days int default 7,
  p_max_accounts int default 50,
  p_runs_months int default 12,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_report jsonb := '{}'::jsonb;
  v_ids uuid[];
  -- Accounts this run deletes (or would delete). Their rows go by cascade, so later steps leave them out of the
  -- counts and the dry run reports exactly what the real run does.
  v_gone uuid[] := '{}';
  v_events uuid[];
  v_all int;
  v_done int;
  v_n int;
  v_one jsonb;
  v_held int;
  v_id uuid;
  v_unfinished_before timestamptz;
  v_inactive_before timestamptz;
  v_notice_before timestamptz;
  v_rsvp_before timestamptz;
begin
  if p_now is null or p_now > now() + interval '1 minute' then
    raise exception 'p_now must not be later than now' using errcode = '22023';
  end if;
  if least(p_unfinished_hours, p_inactive_months, p_notice_days, p_rsvp_days, p_outbox_days, p_modlog_text_days,
           p_modlog_months, p_rate_limit_hours, p_post_log_days, p_report_months, p_answer_months,
           p_removed_idea_months, p_merge_undo_days, p_runs_months) is null
     or least(p_unfinished_hours, p_inactive_months, p_notice_days, p_rsvp_days, p_outbox_days, p_modlog_text_days,
              p_modlog_months, p_rate_limit_hours, p_post_log_days, p_report_months, p_answer_months,
              p_removed_idea_months, p_merge_undo_days, p_runs_months) < 1
     or p_max_accounts is null or p_max_accounts < 0
     or p_notice_days * 2 > p_inactive_months * 28 then
    raise exception 'invalid retention settings' using errcode = '22023';
  end if;
  if not p_dry_run then
    -- One real run at a time.
    perform pg_advisory_xact_lock(hashtextextended('run_retention', 0));
  end if;

  v_unfinished_before := p_now - make_interval(hours => p_unfinished_hours);
  v_inactive_before := p_now - make_interval(months => p_inactive_months);
  v_notice_before := v_inactive_before + make_interval(days => p_notice_days);
  v_rsvp_before := p_now - make_interval(days => p_rsvp_days);
  v_held := 0;

  -- 1. Accounts that never finished sign-in (no consent), inactive for p_unfinished_hours (plan S1, S4-16).
  select count(*), (array_agg(c.id order by c.created_at, c.id))[1:p_max_accounts]
  into v_all, v_ids
  from (
    select p.id, p.created_at
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'youth' and p.privacy_consent_at is null and p.display_name is null and u.invited_at is null
      and not exists (select 1 from auth.mfa_factors f where f.user_id = p.id)
      and greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) < v_unfinished_before
  ) c;
  v_done := 0;
  foreach v_id in array coalesce(v_ids, '{}') loop
    v_one := public.delete_youth_account(v_id, p_dry_run);
    if v_one ->> 'result' in ('deleted', 'would_delete') then
      v_done := v_done + 1;
      v_gone := v_gone || v_id;
      v_held := v_held + (v_one ->> 'held_ideas_deleted')::int;
    end if;
  end loop;
  v_report := v_report || jsonb_build_object('unfinished_accounts', v_done, 'unfinished_waiting', v_all - v_done);

  -- 2. Inactive accounts (brief 9, plan S4-10 to S4-15).
  -- 2a. A waiting notice for someone who signed in again is cancelled.
  if p_dry_run then
    select count(*) into v_n from public.email_outbox o
    where o.kind = 'inactivity_notice' and o.status = 'queued' and o.created_at <= p_now
      and public.account_last_activity(o.user_id) > o.created_at;
  else
    update public.email_outbox o set status = 'cancelled', last_error = 'active again', send_after = p_now
    where o.kind = 'inactivity_notice' and o.status = 'queued' and o.created_at <= p_now
      and public.account_last_activity(o.user_id) > o.created_at;
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('notices_cancelled', v_n);

  -- 2b. Deleted: inactive p_inactive_months, and the notice went out (sent, or failed after every retry) at least
  -- p_notice_days ago. Without a notice that went out, nothing is deleted (plan S4-12).
  select count(*), (array_agg(c.id order by c.last_activity, c.id))[1:p_max_accounts]
  into v_all, v_ids
  from (
    select p.id, greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) as last_activity
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'youth' and p.privacy_consent_at is not null and p.display_name is null and u.invited_at is null
      and not exists (select 1 from auth.mfa_factors f where f.user_id = p.id)
  ) c
  where c.last_activity < v_inactive_before
    and exists (
      select 1 from public.email_outbox o
      where o.user_id = c.id and o.kind = 'inactivity_notice' and o.status in ('sent', 'failed')
        and o.created_at > c.last_activity
        and coalesce(o.sent_at, o.created_at) <= p_now - make_interval(days => p_notice_days)
    );
  v_done := 0;
  foreach v_id in array coalesce(v_ids, '{}') loop
    v_one := public.delete_youth_account(v_id, p_dry_run);
    if v_one ->> 'result' in ('deleted', 'would_delete') then
      v_done := v_done + 1;
      v_gone := v_gone || v_id;
      v_held := v_held + (v_one ->> 'held_ideas_deleted')::int;
    end if;
  end loop;
  v_report := v_report || jsonb_build_object('inactive_accounts', v_done, 'inactive_waiting', v_all - v_done);

  -- 2c. Notices: inactive p_inactive_months minus p_notice_days and no notice yet for this inactive period.
  select count(*), (array_agg(c.id order by c.last_activity, c.id))[1:p_max_accounts]
  into v_all, v_ids
  from (
    select p.id, greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) as last_activity
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'youth' and p.privacy_consent_at is not null and p.display_name is null and u.invited_at is null
      and not exists (select 1 from auth.mfa_factors f where f.user_id = p.id)
  ) c
  where c.last_activity < v_notice_before
    and not exists (
      select 1 from public.email_outbox o
      where o.user_id = c.id and o.kind = 'inactivity_notice' and o.status in ('queued', 'sent', 'failed')
        and o.created_at > c.last_activity
    );
  v_n := coalesce(cardinality(v_ids), 0);
  if not p_dry_run and v_n > 0 then
    insert into public.email_outbox (user_id, kind, payload, send_after, created_at)
    select x, 'inactivity_notice', '{}'::jsonb, p_now, p_now from unnest(v_ids) x;
    update public.profiles set inactivity_notice_sent_at = p_now where id = any (v_ids);
  end if;
  v_report := v_report || jsonb_build_object('notices_queued', v_n, 'notices_waiting', v_all - v_n);
  v_report := v_report || jsonb_build_object('held_ideas_deleted', v_held);

  -- 3. RSVPs and invite links, 90 days after the event (brief 9, plan S4-17, S4-18). The counts stay on the event.
  select coalesce(array_agg(e.id), '{}') into v_events
  from public.events e
  where e.rsvps_cleared_at is null
    and (coalesce(e.ends_at, e.starts_at) < v_rsvp_before or e.cancelled_at < v_rsvp_before);
  select count(*) into v_n from public.rsvps r where r.event_id = any (v_events) and not r.user_id = any (v_gone);
  v_report := v_report || jsonb_build_object('events_closed', cardinality(v_events), 'rsvps_deleted', v_n);
  select count(*) into v_n from public.invite_tokens t where t.event_id = any (v_events) and not t.user_id = any (v_gone);
  v_report := v_report || jsonb_build_object('invite_links_deleted', v_n);
  if not p_dry_run and cardinality(v_events) > 0 then
    update public.events e set
      rsvp_yes_count = (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'yes'),
      rsvp_no_count = (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'no'),
      invited_count = (select count(*) from public.invite_tokens t where t.event_id = e.id),
      no_answer_count = (
        select count(*) from public.invite_tokens t
        where t.event_id = e.id
          and not exists (select 1 from public.rsvps r where r.event_id = e.id and r.user_id = t.user_id)
      ),
      rsvps_cleared_at = p_now
    where e.id = any (v_events);
    delete from public.rsvps where event_id = any (v_events);
    delete from public.invite_tokens where event_id = any (v_events);
  end if;

  -- 4. Poll answers, p_answer_months after the poll closed: unlinked from the person; hidden text answers lose
  -- their text and note (plan S1). Results and counts stay.
  if p_dry_run then
    select count(*) into v_n
    from public.answers a join public.posts p on p.id = a.post_id
    where p.closes_at < p_now - make_interval(months => p_answer_months)
      and ((a.user_id is not null and not a.user_id = any (v_gone))
           or (a.hidden_at is not null and (a.text_answer is not null or a.hidden_note is not null)));
  else
    update public.answers a set
      user_id = null,
      text_answer = case when a.hidden_at is not null then null else a.text_answer end,
      hidden_note = case when a.hidden_at is not null then null else a.hidden_note end
    from public.posts p
    where p.id = a.post_id and p.closes_at < p_now - make_interval(months => p_answer_months)
      and ((a.user_id is not null and not a.user_id = any (v_gone))
           or (a.hidden_at is not null and (a.text_answer is not null or a.hidden_note is not null)));
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('answers_unlinked', v_n);

  -- 5. Handled reports, p_report_months after they were handled. Open reports are never touched.
  if p_dry_run then
    select count(*) into v_n from public.reports
    where resolved_at < p_now - make_interval(months => p_report_months);
  else
    delete from public.reports where resolved_at < p_now - make_interval(months => p_report_months);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('reports_deleted', v_n);

  -- 6. Ideas removed by a moderator, p_removed_idea_months after the removal (updated_at: nothing changes a
  -- removed idea afterwards, so it is never earlier than the removal). Kept when the idea is in a past top 5,
  -- has an event or is part of a merge, so history and merges never break. Example content is never touched.
  if p_dry_run then
    select count(*) into v_n from public.ideas i
    where i.visibility = 'removed' and not i.is_seed and i.merged_into is null
      and i.updated_at < p_now - make_interval(months => p_removed_idea_months)
      and not exists (select 1 from public.cycle_entries c where c.idea_id = i.id)
      and not exists (select 1 from public.events e where e.idea_id = i.id)
      and not exists (select 1 from public.ideas m where m.merged_into = i.id)
      and not exists (select 1 from public.merge_members mm where mm.idea_id = i.id or mm.previous_merged_into = i.id)
      and not exists (select 1 from public.merge_suggestions ms where ms.main_idea_id = i.id or i.id = any (ms.idea_ids));
  else
    delete from public.ideas i
    where i.visibility = 'removed' and not i.is_seed and i.merged_into is null
      and i.updated_at < p_now - make_interval(months => p_removed_idea_months)
      and not exists (select 1 from public.cycle_entries c where c.idea_id = i.id)
      and not exists (select 1 from public.events e where e.idea_id = i.id)
      and not exists (select 1 from public.ideas m where m.merged_into = i.id)
      and not exists (select 1 from public.merge_members mm where mm.idea_id = i.id or mm.previous_merged_into = i.id)
      and not exists (select 1 from public.merge_suggestions ms where ms.main_idea_id = i.id or i.id = any (ms.idea_ids));
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('removed_ideas_deleted', v_n);

  -- 7. Undo records of merges, after the undo window plus one day. merge_members holds no people and stays.
  if p_dry_run then
    select count(*) into v_n from public.merge_followers mf
    join public.merge_suggestions ms on ms.id = mf.merge_id
    where ms.decided_at < p_now - make_interval(days => p_merge_undo_days + 1) and not mf.user_id = any (v_gone);
  else
    delete from public.merge_followers mf
    using public.merge_suggestions ms
    where ms.id = mf.merge_id and ms.decided_at < p_now - make_interval(days => p_merge_undo_days + 1);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('merge_followers_deleted', v_n);

  -- 8. Email outbox: sent rows p_outbox_days after sending, cancelled and failed rows p_outbox_days after the last
  -- try or the cancellation (send_after). Waiting emails are never touched.
  if p_dry_run then
    select count(*) into v_n from public.email_outbox o
    where ((o.status = 'sent' and o.sent_at < p_now - make_interval(days => p_outbox_days))
       or (o.status in ('cancelled', 'failed') and greatest(o.created_at, o.send_after) < p_now - make_interval(days => p_outbox_days)))
      and not o.user_id = any (v_gone);
  else
    delete from public.email_outbox o
    where (o.status = 'sent' and o.sent_at < p_now - make_interval(days => p_outbox_days))
       or (o.status in ('cancelled', 'failed') and greatest(o.created_at, o.send_after) < p_now - make_interval(days => p_outbox_days));
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('emails_deleted', v_n);

  -- 9. Moderation log (brief 9, the same rules as purge_moderation_log from phase 6).
  if p_dry_run then
    select count(*) into v_n from public.moderation_log
    where before_text is not null and created_at < p_now - make_interval(days => p_modlog_text_days)
      and created_at >= p_now - make_interval(months => p_modlog_months);
  else
    update public.moderation_log set before_text = null
    where before_text is not null and created_at < p_now - make_interval(days => p_modlog_text_days)
      and created_at >= p_now - make_interval(months => p_modlog_months);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('log_texts_cleared', v_n);
  if p_dry_run then
    select count(*) into v_n from public.moderation_log where created_at < p_now - make_interval(months => p_modlog_months);
  else
    delete from public.moderation_log where created_at < p_now - make_interval(months => p_modlog_months);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('log_rows_deleted', v_n);

  -- 10. Rate limit rows (every limit uses a 1 hour window) and the posting log (the weekly limit looks 7 days back).
  if p_dry_run then
    select count(*) into v_n from public.rate_limit_events where created_at < p_now - make_interval(hours => p_rate_limit_hours);
  else
    delete from public.rate_limit_events where created_at < p_now - make_interval(hours => p_rate_limit_hours);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('rate_limit_rows_deleted', v_n);
  if p_dry_run then
    select count(*) into v_n from public.idea_post_log
    where created_at < p_now - make_interval(days => p_post_log_days) and not user_id = any (v_gone);
  else
    delete from public.idea_post_log where created_at < p_now - make_interval(days => p_post_log_days);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('post_log_rows_deleted', v_n);

  -- 11. Earlier run reports.
  if p_dry_run then
    select count(*) into v_n from public.retention_runs where ran_at < p_now - make_interval(months => p_runs_months);
  else
    delete from public.retention_runs where ran_at < p_now - make_interval(months => p_runs_months);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('run_reports_deleted', v_n);

  v_report := v_report || jsonb_build_object('dry_run', p_dry_run, 'at', p_now);
  if not p_dry_run then
    insert into public.retention_runs (ran_at, report) values (p_now, v_report);
  end if;
  return v_report;
end;
$$;

-- The inactivity notice (plan S4-11 to S4-14), read by the outbox sender when it sends. Returns one row while the
-- account is still a youth account with consent and has not been active since the notice was queued; otherwise
-- nothing (the notice is then cancelled). delete_after is never earlier than p_notice_days from now.
create or replace function public.inactivity_notice_email(
  p_user uuid,
  p_queued_at timestamptz,
  p_inactive_months int,
  p_notice_days int
)
returns table (delete_after timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) + make_interval(months => p_inactive_months),
    now() + make_interval(days => p_notice_days)
  )
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = p_user and p.role = 'youth' and p.privacy_consent_at is not null
    and greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) <= p_queued_at;
$$;

-- ---------------------------------------------------------------------------
-- Events page and Statistik read the stored counts once RSVPs are deleted (plan S4-17)
-- ---------------------------------------------------------------------------

-- The moderator page Events (brief 5.15 point 5, decision Q22): every event, soonest first, with the linked
-- idea and the counts Ja, Nej, invited and Inget svar (invited people who have not answered). Counts only.
create or replace function public.mod_event_list(p_limit int default 300)
returns table (
  id uuid,
  title text,
  title_en text,
  description text,
  description_en text,
  place text,
  starts_at timestamptz,
  ends_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz,
  idea_id uuid,
  idea_short_id text,
  idea_title text,
  idea_status text,
  idea_public boolean,
  yes_count int,
  no_count int,
  invited int,
  no_answer int
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    e.id, e.title, e.title_en, e.description, e.description_en, e.place, e.starts_at, e.ends_at, e.cancelled_at,
    e.created_at, e.idea_id, i.short_id, i.title, i.status,
    coalesce(i.visibility = 'public' and i.merged_into is null, false),
    -- After the retention job deleted the RSVPs and invite links (plan S4-17), the stored counts are used.
    case when e.rsvps_cleared_at is not null then coalesce(e.rsvp_yes_count, 0)
      else (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'yes')::int end,
    case when e.rsvps_cleared_at is not null then coalesce(e.rsvp_no_count, 0)
      else (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'no')::int end,
    case when e.rsvps_cleared_at is not null then coalesce(e.invited_count, 0)
      else (select count(*) from public.invite_tokens t where t.event_id = e.id)::int end,
    case when e.rsvps_cleared_at is not null then coalesce(e.no_answer_count, 0) else (
      select count(*) from public.invite_tokens t
      where t.event_id = e.id
        and not exists (select 1 from public.rsvps r where r.event_id = e.id and r.user_id = t.user_id)
    )::int end
  from public.events e
  left join public.ideas i on i.id = e.idea_id
  order by e.starts_at desc, e.id
  limit greatest(p_limit, 0);
$$;

-- Statistik (brief 5.15 point 6, plan R1, R2). Server code only; the app has checked the session, and the account
-- is checked again here (active moderator or admin). Returns plain counts as one JSON value. The app hides every
-- count under 5 before the page gets it (plan R2-1 to R2-4), so these numbers never reach a browser.
-- p_unit 'week' or 'month', p_buckets how many of them up to and including the current one, counted in
-- p_time_zone (weeks start on Monday). p_now is the end of the period (the checks pass a fixed time).
-- Example content (is_seed) is left out everywhere (plan R2-7).
create or replace function public.mod_stats(
  p_actor uuid,
  p_unit text,
  p_buckets int,
  p_time_zone text default 'Europe/Stockholm',
  p_top int default 10,
  p_polls int default 20,
  p_events int default 30,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_step interval;
  v_last timestamp;
  v_first timestamp;
  v_from timestamptz;
  v_week_first timestamp;
  v_result jsonb;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if p_unit not in ('week', 'month') or p_buckets is null or p_buckets < 1 or p_buckets > 60 then
    raise exception 'invalid' using errcode = '22023';
  end if;

  v_step := case p_unit when 'week' then interval '1 week' else interval '1 month' end;
  -- Local (Stockholm) start of the current week or month, and of the first one in the period.
  v_last := date_trunc(p_unit, p_now at time zone p_time_zone);
  v_first := v_last - v_step * (p_buckets - 1);
  v_from := v_first at time zone p_time_zone;
  v_week_first := date_trunc('week', v_first);

  with
  buckets as (
    select b as local_start, b at time zone p_time_zone as starts, (b + v_step) at time zone p_time_zone as ends
    from generate_series(v_first, v_last, v_step) b
  ),
  weeks as (
    select w as local_start, w at time zone p_time_zone as starts, (w + interval '1 week') at time zone p_time_zone as ends
    from generate_series(v_week_first, date_trunc('week', p_now at time zone p_time_zone), interval '1 week') w
  ),
  -- Ideas posted in the period, every visibility and merged ones included (plan R2-7).
  period_ideas as (
    select i.id, i.category, i.status, i.visibility, i.merged_into, i.created_at
    from public.ideas i
    where not i.is_seed and i.created_at >= v_from and i.created_at < p_now
  ),
  period_votes as (
    select v.id, v.idea_id, v.user_id, v.created_at
    from public.votes v
    join public.ideas i on i.id = v.idea_id
    where not i.is_seed and v.created_at >= v_from and v.created_at < p_now
  ),
  period_answers as (
    select a.user_id, a.created_at
    from public.answers a
    join public.posts p on p.id = a.post_id
    where not p.is_seed and a.created_at >= v_from and a.created_at < p_now
  ),
  held_events as (
    select e.id, e.title, e.title_en, e.starts_at, e.rsvps_cleared_at, e.rsvp_yes_count, e.rsvp_no_count
    from public.events e
    where not e.is_seed and e.cancelled_at is null and e.starts_at >= v_from and e.starts_at <= p_now
  )
  select jsonb_build_object(
    'unit', p_unit,
    'from', v_from,
    'to', p_now,
    'buckets', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'start', to_char(b.local_start, 'YYYY-MM-DD'),
        'ideas', (select count(*) from period_ideas x where x.created_at >= b.starts and x.created_at < b.ends),
        'votes', (select count(*) from period_votes x where x.created_at >= b.starts and x.created_at < b.ends),
        'answers', (select count(*) from period_answers x where x.created_at >= b.starts and x.created_at < b.ends)
      ) order by b.local_start), '[]'::jsonb)
      from buckets b
    ),
    -- Active voters per week (plan R1-5): different people; votes of deleted accounts are left out (plan R2-6).
    'weeks', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'start', to_char(w.local_start, 'YYYY-MM-DD'),
        'voters', (
          select count(distinct v.user_id)
          from public.votes v
          join public.ideas i on i.id = v.idea_id
          where not i.is_seed and v.user_id is not null and v.created_at >= w.starts and v.created_at < w.ends
            and v.created_at < p_now
        )
      ) order by w.local_start), '[]'::jsonb)
      from weeks w
    ),
    'totals', jsonb_build_object(
      'ideas', (select count(*) from period_ideas),
      'votes', (select count(*) from period_votes),
      'voters', (select count(distinct user_id) from period_votes where user_id is not null),
      'answers', (select count(*) from period_answers),
      'answerers', (select count(distinct user_id) from period_answers where user_id is not null),
      'done', (
        select count(*) from public.ideas i
        where not i.is_seed and i.status = 'done' and i.visibility = 'public' and i.merged_into is null
          and i.status_changed_at >= v_from and i.status_changed_at < p_now
      ),
      'events', (select count(*) from held_events)
    ),
    'categories', (
      select coalesce(jsonb_agg(jsonb_build_object('key', c.category, 'count', c.n) order by c.n desc, c.category), '[]'::jsonb)
      from (select category, count(*) as n from period_ideas group by category) c
    ),
    -- Ideas by status: public ideas that are not merged (plan R2-7).
    'statuses', (
      select coalesce(jsonb_agg(jsonb_build_object('key', s.status, 'count', s.n) order by s.status), '[]'::jsonb)
      from (
        select status, count(*) as n from period_ideas
        where visibility = 'public' and merged_into is null
        group by status
      ) s
    ),
    -- Top ideas: votes cast in the period across the idea and the ideas merged into it, each person once.
    'top', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'short_id', t.short_id, 'title', t.title, 'category', t.category, 'status', t.status, 'votes', t.n
      ) order by t.n desc, t.title), '[]'::jsonb)
      from (
        select i.id, i.short_id, i.title, i.category, i.status, count(distinct coalesce(v.user_id::text, 'deleted-' || v.id)) as n
        from public.ideas i
        join public.idea_family f on f.idea_id = i.id
        join public.votes v on v.idea_id = f.member_id
        where not i.is_seed and i.visibility = 'public' and i.merged_into is null
          and v.created_at >= v_from and v.created_at < p_now
        group by i.id
        order by n desc, i.title
        limit greatest(p_top, 0)
      ) t
    ),
    -- Polls open at some point in the period, newest first, with all their answers (plan R1-8).
    'polls', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'title_en', p.title_en, 'answer_type', p.answer_type, 'options', p.options,
        'scale_low', p.scale_low, 'scale_high', p.scale_high, 'scale_low_en', p.scale_low_en, 'scale_high_en', p.scale_high_en,
        'status', p.status, 'opens_at', coalesce(p.opens_at, p.created_at), 'closes_at', p.closes_at,
        'answers', (select count(*) from public.answers a where a.post_id = p.id),
        'counts', (
          select coalesce(jsonb_agg(jsonb_build_object('value', c.value, 'count', c.n) order by c.value), '[]'::jsonb)
          from (
            select coalesce(a.choice_index, a.scale_value) as value, count(*) as n
            from public.answers a
            where a.post_id = p.id and p.answer_type in ('choice', 'scale')
              and coalesce(a.choice_index, a.scale_value) is not null
            group by 1
          ) c
        )
      ) order by coalesce(p.opens_at, p.created_at) desc), '[]'::jsonb)
      from (
        select * from public.posts p
        where p.kind = 'poll' and not p.is_seed and p.status in ('published', 'closed')
          and coalesce(p.opens_at, p.created_at) <= p_now
          and (p.closes_at is null or p.closes_at >= v_from)
        order by coalesce(p.opens_at, p.created_at) desc
        limit greatest(p_polls, 0)
      ) p
    ),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', e.title, 'title_en', e.title_en, 'starts_at', e.starts_at,
        -- Stored counts once the retention job deleted the RSVPs (plan S4-17).
        'yes', case when e.rsvps_cleared_at is not null then coalesce(e.rsvp_yes_count, 0)
          else (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'yes') end,
        'no', case when e.rsvps_cleared_at is not null then coalesce(e.rsvp_no_count, 0)
          else (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'no') end
      ) order by e.starts_at desc), '[]'::jsonb)
      from (select * from held_events order by starts_at desc limit greatest(p_events, 0)) e
    )
  ) into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: server code (secret key) and pg_cron only
-- ---------------------------------------------------------------------------
revoke all on table public.retention_runs from anon, authenticated;
grant all on table public.retention_runs to service_role;
grant all on sequence public.retention_runs_id_seq to service_role;

revoke all on function public.account_last_activity(uuid) from public, anon, authenticated;
revoke all on function public.guard_staff_delete() from public, anon, authenticated;
revoke all on function public.delete_youth_account(uuid, boolean) from public, anon, authenticated;
revoke all on function public.run_retention(boolean, int, int, int, int, int, int, int, int, int, int, int, int, int, int, int, timestamptz)
  from public, anon, authenticated;
revoke all on function public.inactivity_notice_email(uuid, timestamptz, int, int) from public, anon, authenticated;
revoke all on function public.mod_event_list(int) from public, anon, authenticated;
revoke all on function public.mod_stats(uuid, text, int, text, int, int, int, timestamptz) from public, anon, authenticated;

grant execute on function public.account_last_activity(uuid) to service_role;
grant execute on function public.delete_youth_account(uuid, boolean) to service_role;
grant execute on function public.run_retention(boolean, int, int, int, int, int, int, int, int, int, int, int, int, int, int, int, timestamptz)
  to service_role;
grant execute on function public.inactivity_notice_email(uuid, timestamptz, int, int) to service_role;
grant execute on function public.mod_event_list(int) to service_role;
grant execute on function public.mod_stats(uuid, text, int, text, int, int, int, timestamptz) to service_role;
