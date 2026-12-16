-- Phase 15: who handles an idea from Skickad till ungdomsrådet on (responsible department), and the rules that keep
-- the sample content from demo-content.sql out of the monthly top 5, the statistics and every email.
-- Run once in the SQL editor if schema.sql was applied before phase 15, after phase-14.sql. New projects get this
-- from schema.sql and do not need this file. Safe to run again. Nothing here deletes or changes existing ideas.
-- Rules: docs/plan.md, section W.

-- ---------------------------------------------------------------------------
-- The column: a key from departments in src/config/app.ts (checked in the app). Empty means Ungdomsrådet.
-- ---------------------------------------------------------------------------
alter table public.ideas add column if not exists handled_by text;
alter table public.ideas drop constraint if exists ideas_handled_by_key;
alter table public.ideas add constraint ideas_handled_by_key
  check (handled_by is null or handled_by ~ '^[a-z][a-z0-9_]{0,39}$');

-- ---------------------------------------------------------------------------
-- Ändra status takes who handles the idea. The old version (without p_handler) is removed first, so there is
-- only one mod_set_status.
-- ---------------------------------------------------------------------------
drop function if exists public.mod_set_status(uuid, uuid, text, text, text, int, text, text, text);
-- Ändra status (brief 5.15 point 2, plan P1-2, Q1-3, Q1-4, W5). Server code only; the app has checked the session.
-- Statuses that can be set by hand: Ny, Under granskning, Skickad till ungdomsrådet, Antagen, Inte just nu and
-- Klar. Planerad only comes from an event (plan Q3-1); a Planerad idea can only keep its status here, to change who
-- handles it. Inte just nu needs a reason; Klar needs an outcome text and is only for ideas that are Antagen,
-- Planerad or Klar. Other statuses clear the reason and the outcome.
-- p_handler (phase 15): who handles the idea, a key from departments in src/config/app.ts (checked in the app).
-- Kept from Skickad till ungdomsrådet on; Ny and Under granskning clear it. Empty means Ungdomsrådet. A change is
-- logged as its own row ('handler', or 'handler_remove' when cleared) and sends no email.
-- Only public ideas that are not merged.
-- Result: 'ok', 'unchanged', 'invalid', 'gone' or 'cycle_closing'.
create or replace function public.mod_set_status(
  p_actor uuid,
  p_idea uuid,
  p_status text,
  p_reason text,
  p_reason_en text,
  p_hour int default 17,
  p_time_zone text default 'Europe/Stockholm',
  p_outcome text default null,
  p_outcome_en text default null,
  p_handler text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old text;
  v_old_reason text;
  v_old_reason_en text;
  v_old_outcome text;
  v_old_outcome_en text;
  v_old_handler text;
  v_reason text := nullif(btrim(p_reason), '');
  v_reason_en text := nullif(btrim(p_reason_en), '');
  v_outcome text := nullif(btrim(p_outcome), '');
  v_outcome_en text := nullif(btrim(p_outcome_en), '');
  v_handler text := nullif(btrim(p_handler), '');
  v_status_changed boolean;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('new', 'under_review', 'sent_to_council', 'accepted', 'not_now', 'planned', 'done') then
    return 'invalid';
  end if;
  if v_handler is not null and v_handler !~ '^[a-z][a-z0-9_]{0,39}$' then
    return 'invalid';
  end if;
  if p_status in ('new', 'under_review') then
    v_handler := null;
  end if;
  if p_status = 'not_now' then
    if v_reason is null then
      return 'invalid';
    end if;
  else
    v_reason := null;
    v_reason_en := null;
  end if;
  if p_status = 'done' then
    if v_outcome is null or char_length(v_outcome) > 280 or char_length(coalesce(v_outcome_en, '')) > 280 then
      return 'invalid';
    end if;
  else
    v_outcome := null;
    v_outcome_en := null;
  end if;
  if v_outcome is null then
    v_outcome_en := null;
  end if;
  if public.cycle_is_closing() then
    return 'cycle_closing';
  end if;

  select i.status, i.status_reason, i.status_reason_en, i.outcome, i.outcome_en, i.handled_by
  into v_old, v_old_reason, v_old_reason_en, v_old_outcome, v_old_outcome_en, v_old_handler
  from public.ideas i
  where i.id = p_idea and i.visibility = 'public' and i.merged_into is null
  for update;
  if not found then
    return 'gone';
  end if;
  if p_status = 'done' and v_old not in ('accepted', 'planned', 'done') then
    return 'invalid';
  end if;
  if p_status = 'planned' and v_old <> 'planned' then
    return 'invalid';
  end if;
  v_status_changed := v_old <> p_status
    or v_old_reason is distinct from v_reason or v_old_reason_en is distinct from v_reason_en
    or v_old_outcome is distinct from v_outcome or v_old_outcome_en is distinct from v_outcome_en;
  if not v_status_changed and v_old_handler is not distinct from v_handler then
    return 'unchanged';
  end if;

  update public.ideas
  set status = p_status,
      status_reason = v_reason,
      status_reason_en = v_reason_en,
      outcome = v_outcome,
      outcome_en = v_outcome_en,
      handled_by = v_handler,
      status_changed_at = case when v_old <> p_status then now() else status_changed_at end
  where id = p_idea;

  if v_status_changed then
    insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
    values (p_actor, 'status', 'idea', p_idea, p_status);
  end if;
  if v_old_handler is distinct from v_handler then
    insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
    values (p_actor, case when v_handler is null then 'handler_remove' else 'handler' end, 'idea', p_idea, v_handler);
  end if;

  if v_old <> p_status then
    perform public.queue_status_digest(p_idea, v_old, p_status, p_hour, p_time_zone);
  end if;
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- Views (the new column is added at the end, so the views can be replaced in place and keep their grants)
-- ---------------------------------------------------------------------------
create or replace view public.public_ideas with (security_barrier) as
  select
    i.id,
    i.short_id,
    i.title,
    i.description,
    i.category,
    i.place,
    i.wants_to_help,
    i.prompt_id,
    i.status,
    i.status_reason,
    i.status_reason_en,
    i.council_reply,
    i.council_reply_en,
    i.council_reply_at,
    i.outcome,
    i.outcome_en,
    i.status_changed_at,
    i.created_at,
    i.published_at,
    i.is_seed,
    (
      select count(distinct coalesce(v.user_id::text, 'deleted-' || v.id))
      from public.idea_family f
      join public.votes v on v.idea_id = f.member_id
      where f.idea_id = i.id
    )::int as total_votes,
    -- Who handles the idea (phase 15): a key from departments in src/config/app.ts, empty means Ungdomsrådet.
    i.handled_by
  from public.ideas i
  where i.visibility = 'public' and i.merged_into is null;

create or replace view public.my_ideas with (security_barrier) as
  select
    i.id, i.short_id, i.title, i.description, i.category, i.place, i.wants_to_help, i.status,
    i.status_reason, i.status_reason_en, i.visibility, i.removed_reason, i.council_reply, i.council_reply_en,
    i.merged_into, i.created_at,
    i.outcome, i.outcome_en, i.status_changed_at, i.published_at, i.is_seed,
    (
      select count(distinct coalesce(v.user_id::text, 'deleted-' || v.id))
      from public.idea_family f
      join public.votes v on v.idea_id = f.member_id
      where f.idea_id = i.id
    )::int as total_votes,
    k.short_id as kept_short_id,
    k.status as kept_status,
    (
      select count(distinct coalesce(v.user_id::text, 'deleted-' || v.id))
      from public.idea_family f
      join public.votes v on v.idea_id = f.member_id
      where f.idea_id = k.id
    )::int as kept_total_votes,
    i.handled_by
  from public.ideas i
  left join public.ideas k on k.id = i.merged_into and k.visibility = 'public' and k.merged_into is null
  where i.author_id = auth.uid();

-- ---------------------------------------------------------------------------
-- Sample content (demo-content.sql): sample ideas never count in the monthly top 5, sample accounts never get an
-- email and are never part of the inactivity cleanup.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists is_seed boolean not null default false;

-- Sample ideas (is_seed, phase 15) are listed after every real idea and are never eligible, so they never take a
-- place in the monthly top 5 and never move a real idea's rank.
create or replace function public.cycle_ranking(p_window interval, p_min_votes int, p_at timestamptz default now())
returns table (idea_id uuid, counted_votes int, reached_at timestamptz, eligible boolean, rank int)
language sql
stable
security definer
set search_path = ''
as $$
  with counted as (
    select
      f.idea_id,
      coalesce(v.user_id::text, 'deleted-' || v.id) as voter,
      min(v.created_at) as first_vote_at
    from public.idea_family f
    join public.votes v on v.idea_id = f.member_id
    where v.created_at > p_at - p_window and v.created_at <= p_at
    group by f.idea_id, coalesce(v.user_id::text, 'deleted-' || v.id)
  ),
  totals as (
    select c.idea_id, count(*)::int as counted_votes, max(c.first_vote_at) as reached_at
    from counted c
    group by c.idea_id
  ),
  competing as (
    select
      i.id as idea_id,
      coalesce(t.counted_votes, 0) as counted_votes,
      coalesce(t.reached_at, i.published_at, i.created_at) as reached_at,
      i.is_seed
    from public.ideas i
    left join totals t on t.idea_id = i.id
    where i.visibility = 'public' and i.merged_into is null and i.status = 'new'
  )
  select
    c.idea_id,
    c.counted_votes,
    c.reached_at,
    not c.is_seed and c.counted_votes >= p_min_votes as eligible,
    (row_number() over (
      order by c.is_seed asc, (c.counted_votes >= p_min_votes) desc, c.counted_votes desc, c.reached_at asc, c.idea_id asc
    ))::int as rank
  from competing c;
$$;

-- Sample accounts from supabase/demo-content.sql (profiles.is_seed, phase 15) never get an email: a row for one is
-- dropped before it is stored, whatever queued it (digests, invites, event changes, the inactivity notice).
create or replace function public.outbox_skip_sample_accounts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.is_seed) then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists email_outbox_skip_sample on public.email_outbox;
create trigger email_outbox_skip_sample before insert on public.email_outbox
  for each row execute function public.outbox_skip_sample_accounts();

-- The retention job leaves sample accounts alone (no inactivity notice, never deleted as inactive or unfinished).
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
    where p.role = 'youth' and not p.is_seed and p.privacy_consent_at is null and p.display_name is null and u.invited_at is null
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
    where p.role = 'youth' and not p.is_seed and p.privacy_consent_at is not null and p.display_name is null and u.invited_at is null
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
    where p.role = 'youth' and not p.is_seed and p.privacy_consent_at is not null and p.display_name is null and u.invited_at is null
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

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.mod_set_status(uuid, uuid, text, text, text, int, text, text, text, text) from public, anon, authenticated;
grant execute on function public.mod_set_status(uuid, uuid, text, text, text, int, text, text, text, text) to service_role;
revoke all on function public.outbox_skip_sample_accounts() from public, anon, authenticated;
grant execute on function public.outbox_skip_sample_accounts() to service_role;
