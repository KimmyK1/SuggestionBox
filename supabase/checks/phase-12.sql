-- Checks for data retention (phase 12). Run in the SQL editor after phase-12.sql.
-- Safe for your real data: every test row is dated before the year 2000 and the job is run "as if" it were
-- 15 June 1999, so no real row is ever old enough to match. A check compares your real rows before and after.
-- Everything is rolled back at the end: nothing stays in the database. The result is one row per check, PASS or
-- FAIL. If someone used the app while the checks ran, the "real rows" check can fail; then run it again.
-- Rules: docs/plan.md, section S.

-- A fingerprint of every row that does not belong to the checks (real data), to show it is never changed.
create or replace function pg_temp.phase12_real_rows(p_test uuid[])
returns text
language sql
as $$
  select md5(concat_ws('|',
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from auth.users t where not t.id = any (p_test)),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.profiles t where not t.id = any (p_test)),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.notification_prefs t where not t.user_id = any (p_test)),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.ideas t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.votes t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.answers t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.reports t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.events t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.rsvps t where not t.user_id = any (p_test)),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.invite_tokens t where not t.user_id = any (p_test)),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.idea_followers t where not t.user_id = any (p_test)),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.email_outbox t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.moderation_log t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.rate_limit_events t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.idea_post_log t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.merge_suggestions t where t.created_at >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.merge_followers t where not t.user_id = any (p_test)),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.cycles t where t.month >= '2000-01-01'),
    (select count(*) || md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.retention_runs t where t.ran_at >= '2000-01-01')
  ));
$$;

-- A fingerprint of every row in the tables the job touches (test rows included), to show a dry run changes nothing.
create or replace function pg_temp.phase12_all_rows()
returns text
language sql
as $$
  select md5(concat_ws('|',
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from auth.users t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.profiles t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.ideas t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.votes t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.answers t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.reports t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.events t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.rsvps t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.invite_tokens t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.email_outbox t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.moderation_log t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.rate_limit_events t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.idea_post_log t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.merge_followers t),
    (select md5(coalesce(string_agg(md5(t::text), ',' order by md5(t::text)), '')) from public.retention_runs t)
  ));
$$;

create or replace function pg_temp.phase12_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  -- The moment the job counts from in these checks.
  at_now constant timestamptz := '1999-06-15 12:00+00';
  long_ago constant timestamptz := '1998-01-01 12:00+00';
  u uuid[];
  modr uuid; adm uuid; act uuid; unf1 uuid; unf2 uuid; unf3 uuid; inv uuid; mfa uuid; named uuid;
  in1 uuid; in2 uuid; in3 uuid; in4 uuid; in5 uuid; in6 uuid; in7 uuid; in8 uuid; reporter uuid;
  ia uuid; im uuid; i2 uuid; i2held uuid; rem_old uuid; rem_new uuid; rem_top uuid; rem_event uuid; rem_merge uuid;
  ev_old uuid; ev_recent uuid; ev_cancel uuid; ev_link uuid;
  p_old uuid; p_new uuid;
  a_old uuid; a_hidden uuid; a_new uuid;
  r_old uuid; r_new uuid; r_open uuid;
  m_old uuid; m_new uuid; cyc uuid;
  o_sent_old bigint; o_sent_new bigint; o_cancel_old bigint; o_queued_old bigint; o_in6 bigint; o_in4 bigint;
  l_keep bigint; l_clear bigint; l_old bigint;
  rl_old bigint; rl_new bigint; pl_old bigint; pl_new bigint; run_old bigint;
  real_before text; real_after text; all_before text;
  v_dry jsonb; v_real jsonb; v_again jsonb; v_one jsonb; v_json jsonb;
  v_int int;
  v_ts timestamptz;
  v_ok boolean;
  r record;
begin
  begin
    -- Accounts ------------------------------------------------------------------------------------------------
    with made as (
      insert into auth.users (id, email, aud, role, email_confirmed_at, created_at, last_sign_in_at)
      select gen_random_uuid(), 'phase12-check-' || g || '@example.invalid', 'authenticated', 'authenticated',
        long_ago, long_ago, long_ago
      from generate_series(1, 19) g
      returning id
    )
    select array_agg(id) into u from made;
    modr := u[1]; adm := u[2]; act := u[3]; unf1 := u[4]; unf2 := u[5]; unf3 := u[6]; inv := u[7]; mfa := u[8];
    named := u[9]; in1 := u[10]; in2 := u[11]; in3 := u[12]; in4 := u[13]; in5 := u[14]; in6 := u[15]; in7 := u[16];
    in8 := u[17]; reporter := u[18];
    -- u[19] stays an ordinary youth account with consent that was active recently.

    update public.profiles set created_at = long_ago, last_active_at = null where id = any (u);
    -- Everyone except the unfinished accounts and the staff gave consent.
    update public.profiles set age_confirmed_at = long_ago, privacy_consent_at = long_ago, privacy_consent_version = 'check'
    where id = any (u) and id not in (unf1, unf2, unf3, inv, modr, adm);
    update public.profiles set role = 'moderator', display_name = 'Check Mod' where id = modr;
    update public.profiles set role = 'admin', display_name = 'Check Admin' where id = adm;
    -- A youth row with a staff name, an invited account and one with a two-step factor all look like staff.
    update public.profiles set display_name = 'Check Name' where id = named;
    update auth.users set invited_at = long_ago where id = inv;
    insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
    values (gen_random_uuid(), mfa, 'check', 'totp', 'verified', long_ago, long_ago);

    -- Activity. act and reporter and u[19] were active two weeks ago.
    update auth.users set last_sign_in_at = '1999-06-01 12:00+00' where id in (act, reporter, u[19], modr, adm);
    -- Unfinished: unf1 two days old, unf2 six hours old, unf3 old but signing in right now.
    update auth.users set created_at = '1999-06-13 12:00+00', last_sign_in_at = null where id = unf1;
    update public.profiles set created_at = '1999-06-13 12:00+00' where id = unf1;
    update auth.users set created_at = '1999-06-15 06:00+00', last_sign_in_at = null where id = unf2;
    update public.profiles set created_at = '1999-06-15 06:00+00' where id = unf2;
    update auth.users set last_sign_in_at = '1999-06-15 11:30+00' where id = unf3;
    -- in1 inactive since 20 June 1998: inside the 14 days before deletion, so it gets a notice.
    update auth.users set last_sign_in_at = '1998-06-20 12:00+00' where id = in1;
    -- in6 signed in again after its notice was queued.
    update auth.users set last_sign_in_at = '1999-06-01 12:00+00' where id = in6;
    -- The app's own record counts as activity too (u[19] uses only that one).
    update auth.users set last_sign_in_at = null where id = u[19];
    update public.profiles set last_active_at = '1999-06-01 12:00+00' where id = u[19];

    -- Ideas ---------------------------------------------------------------------------------------------------
    insert into public.ideas (title, category, author_id, created_at, published_at, updated_at)
      values ('Kontroll A', 'sport', act, long_ago, long_ago, long_ago) returning id into ia;
    insert into public.ideas (title, category, author_id, created_at, published_at, updated_at, merged_into)
      values ('Kontroll M', 'sport', act, long_ago, long_ago, long_ago, ia) returning id into im;
    insert into public.ideas (title, category, author_id, created_at, published_at, updated_at, status)
      values ('Kontroll in2', 'kultur', in2, long_ago, long_ago, long_ago, 'under_review') returning id into i2;
    insert into public.ideas (title, category, author_id, visibility, held_rule, held_at, created_at, updated_at)
      values ('Kontroll in2 pausad', 'kultur', in2, 'held', 'phone', long_ago, long_ago, long_ago) returning id into i2held;
    insert into public.ideas (title, category, author_id, visibility, removed_reason, created_at, updated_at)
      values ('Kontroll borttagen gammal', 'ute', act, 'removed', 'other', '1997-01-01', '1998-01-01') returning id into rem_old;
    insert into public.ideas (title, category, author_id, visibility, removed_reason, created_at, updated_at)
      values ('Kontroll borttagen ny', 'ute', act, 'removed', 'other', '1997-01-01', '1999-01-01') returning id into rem_new;
    insert into public.ideas (title, category, visibility, removed_reason, created_at, updated_at)
      values ('Kontroll borttagen topp', 'ute', 'removed', 'other', '1997-01-01', '1998-01-01') returning id into rem_top;
    insert into public.ideas (title, category, visibility, removed_reason, created_at, updated_at)
      values ('Kontroll borttagen event', 'ute', 'removed', 'other', '1997-01-01', '1998-01-01') returning id into rem_event;
    insert into public.ideas (title, category, visibility, removed_reason, created_at, updated_at)
      values ('Kontroll borttagen ihop', 'ute', 'removed', 'other', '1997-01-01', '1998-01-01') returning id into rem_merge;

    -- in2's idea is in a past top 5; rem_top was in one before it was removed.
    insert into public.cycles (month, closes_at, prepared_at) values ('1999-05-01', '1999-06-01', '1999-06-01') returning id into cyc;
    insert into public.cycle_entries (cycle_id, idea_id, rank, votes_at_close) values (cyc, i2, 1, 3), (cyc, rem_top, 2, 2);

    -- Votes: three on in2's idea, and in2 votes for the merged idea im.
    insert into public.votes (idea_id, user_id, created_at) values
      (i2, act, long_ago), (i2, in1, long_ago), (i2, in2, long_ago), (im, in2, long_ago), (ia, act, long_ago);
    insert into public.idea_followers (idea_id, user_id, reason, created_at) values
      (i2, in2, 'author', long_ago), (ia, in2, 'voter', long_ago);

    -- Merges: one decided 14 days ago (undo records go), one 3 days ago (they stay).
    insert into public.merge_suggestions (main_idea_id, idea_ids, status, decided_at, created_at)
      values (ia, array[rem_merge], 'confirmed', '1999-06-01 12:00+00', '1999-06-01 12:00+00') returning id into m_old;
    insert into public.merge_suggestions (main_idea_id, idea_ids, status, decided_at, created_at)
      values (ia, array[im], 'confirmed', '1999-06-12 12:00+00', '1999-06-12 12:00+00') returning id into m_new;
    insert into public.merge_followers (merge_id, idea_id, user_id) values (m_old, ia, act), (m_new, ia, in1);

    -- Posts and answers: a poll closed 15 months ago and one closed 5 months ago.
    insert into public.posts (kind, source, title, answer_type, status, opens_at, closes_at, created_at)
      values ('poll', 'staff', 'Kontroll gammal', 'text', 'closed', '1998-02-01', '1998-03-01', '1998-02-01') returning id into p_old;
    insert into public.posts (kind, source, title, answer_type, status, opens_at, closes_at, created_at)
      values ('poll', 'staff', 'Kontroll ny', 'text', 'closed', '1999-01-01', '1999-01-10', '1999-01-01') returning id into p_new;
    insert into public.answers (post_id, user_id, text_answer, created_at) values (p_old, act, 'Gammalt svar', '1998-02-02')
      returning id into a_old;
    insert into public.answers (post_id, user_id, text_answer, hidden_at, hidden_reason, hidden_note, created_at)
      values (p_old, in1, 'Ring 070 000 00 00', '1998-02-03', 'personal', 'Telefonnummer', '1998-02-02') returning id into a_hidden;
    insert into public.answers (post_id, user_id, text_answer, created_at) values (p_new, act, 'Nytt svar', '1999-01-02')
      returning id into a_new;
    insert into public.answers (post_id, user_id, text_answer, created_at) values (p_new, in2, 'Svar från in2', '1999-01-02');

    -- Reports: handled 17 months ago, handled 5 months ago, still open from long ago.
    insert into public.reports (idea_id, user_id, created_at, resolved_at) values (ia, reporter, '1997-12-01', '1998-01-01')
      returning id into r_old;
    insert into public.reports (idea_id, user_id, created_at, resolved_at) values (im, reporter, '1999-01-01', '1999-01-02')
      returning id into r_new;
    insert into public.reports (idea_id, user_id, created_at) values (i2, reporter, '1997-12-01') returning id into r_open;
    insert into public.reports (idea_id, user_id, created_at) values (ia, in2, '1999-01-01');

    -- Events: held 5 months ago, held 6 weeks ago, cancelled 4 months ago (planned for December 1999).
    insert into public.events (title, starts_at, created_at) values ('Kontroll gammalt', '1999-01-01 17:00+00', long_ago)
      returning id into ev_old;
    insert into public.events (title, starts_at, created_at) values ('Kontroll nytt', '1999-05-01 17:00+00', long_ago)
      returning id into ev_recent;
    insert into public.events (title, starts_at, cancelled_at, created_at)
      values ('Kontroll inställt', '1999-12-01 17:00+00', '1999-02-01 12:00+00', long_ago) returning id into ev_cancel;
    insert into public.events (title, starts_at, created_at, idea_id) values ('Kontroll med idé', '1999-05-20 17:00+00', long_ago, rem_event)
      returning id into ev_link;
    insert into public.rsvps (event_id, user_id, answer) values
      (ev_old, act, 'yes'), (ev_old, in1, 'no'), (ev_recent, act, 'yes'), (ev_cancel, act, 'yes'), (ev_recent, in2, 'yes');
    insert into public.invite_tokens (event_id, user_id, expires_at) values
      (ev_old, act, '1999-01-01'), (ev_old, in1, '1999-01-01'), (ev_old, in5, '1999-01-01'), (ev_recent, act, '1999-05-01');

    -- Email outbox.
    insert into public.email_outbox (user_id, kind, status, sent_at, created_at, send_after)
      values (act, 'status_digest', 'sent', '1999-05-01', '1999-05-01', '1999-05-01') returning id into o_sent_old;
    insert into public.email_outbox (user_id, kind, status, sent_at, created_at, send_after)
      values (act, 'status_digest', 'sent', '1999-06-01', '1999-06-01', '1999-06-01') returning id into o_sent_new;
    insert into public.email_outbox (user_id, kind, status, created_at, send_after)
      values (act, 'status_digest', 'cancelled', '1999-04-01', '1999-04-01') returning id into o_cancel_old;
    insert into public.email_outbox (user_id, kind, status, created_at, send_after)
      values (reporter, 'status_digest', 'queued', '1998-01-01', '1998-01-01') returning id into o_queued_old;
    insert into public.email_outbox (user_id, kind, status, created_at, send_after)
      values (in2, 'status_digest', 'queued', '1999-06-14', '1999-06-14');
    -- Inactivity notices: in2 sent 26 days ago, in3 sent 5 days ago, in4 queued and never sent, in6 queued before
    -- signing in again, in7 failed 45 days ago, in8 sent in an earlier inactive period.
    insert into public.email_outbox (user_id, kind, status, sent_at, created_at, send_after) values
      (in2, 'inactivity_notice', 'sent', '1999-05-20', '1999-05-20', '1999-05-20'),
      (in3, 'inactivity_notice', 'sent', '1999-06-10', '1999-06-10', '1999-06-10'),
      (in7, 'inactivity_notice', 'failed', null, '1999-05-01', '1999-05-01'),
      (in8, 'inactivity_notice', 'sent', '1997-06-01', '1997-06-01', '1997-06-01');
    insert into public.email_outbox (user_id, kind, status, created_at, send_after)
      values (in4, 'inactivity_notice', 'queued', '1999-05-01', '1999-05-01') returning id into o_in4;
    insert into public.email_outbox (user_id, kind, status, created_at, send_after)
      values (in6, 'inactivity_notice', 'queued', '1999-05-01', '1999-05-01') returning id into o_in6;

    -- Moderation log, rate limits, posting log, an old run report.
    insert into public.moderation_log (action, target_type, target_id, before_text, created_at)
      values ('edit', 'idea', ia, 'Före', '1999-06-01') returning id into l_keep;
    insert into public.moderation_log (action, target_type, target_id, before_text, created_at)
      values ('edit', 'idea', ia, 'Före', '1999-05-01') returning id into l_clear;
    insert into public.moderation_log (action, target_type, target_id, created_at)
      values ('remove', 'idea', rem_old, '1998-05-01') returning id into l_old;
    insert into public.rate_limit_events (kind, key, created_at) values ('check', 'phase12', '1999-06-15 10:00+00')
      returning id into rl_old;
    insert into public.rate_limit_events (kind, key, created_at) values ('check', 'phase12', '1999-06-15 11:30+00')
      returning id into rl_new;
    insert into public.idea_post_log (user_id, created_at) values (act, '1999-06-01') returning id into pl_old;
    insert into public.idea_post_log (user_id, created_at) values (act, '1999-06-12') returning id into pl_new;
    insert into public.retention_runs (ran_at, report) values ('1998-01-01', '{}') returning id into run_old;

    real_before := pg_temp.phase12_real_rows(u);

    -- Dry run -------------------------------------------------------------------------------------------------
    all_before := pg_temp.phase12_all_rows();
    v_dry := public.run_retention(p_dry_run => true, p_now => at_now);
    res := res || (case when pg_temp.phase12_all_rows() = all_before
      then 'PASS' else 'FAIL' end || ' a dry run changes nothing');
    res := res || (case when (v_dry ->> 'dry_run')::boolean and not exists (select 1 from public.retention_runs where ran_at = at_now)
      then 'PASS' else 'FAIL' end || ' a dry run says so and stores no run report');
    v_json := public.run_retention(p_now => at_now);
    res := res || (case when (v_json ->> 'dry_run')::boolean and pg_temp.phase12_all_rows() = all_before
      then 'PASS' else 'FAIL' end || ' without arguments the job is a dry run');
    v_json := public.run_retention(p_dry_run => true, p_max_accounts => 0, p_now => at_now);
    res := res || (case when (v_json ->> 'unfinished_accounts')::int = 0 and (v_json ->> 'unfinished_waiting')::int >= 1
        and (v_json ->> 'inactive_accounts')::int = 0 and (v_json ->> 'inactive_waiting')::int >= 2
        and (v_json ->> 'notices_queued')::int = 0
      then 'PASS' else 'FAIL' end || ' at most p_max_accounts accounts per run, the rest are reported as waiting');

    -- Safe account deletion -----------------------------------------------------------------------------------
    res := res || (case when public.delete_youth_account(modr, false) ->> 'result' = 'refused'
        and public.delete_youth_account(adm, false) ->> 'result' = 'refused'
        and exists (select 1 from auth.users where id = modr) and exists (select 1 from auth.users where id = adm)
      then 'PASS' else 'FAIL' end || ' delete_youth_account refuses moderators and admins');
    res := res || (case when public.delete_youth_account(named, false) ->> 'result' = 'refused'
        and public.delete_youth_account(inv, false) ->> 'result' = 'refused'
        and public.delete_youth_account(mfa, false) ->> 'result' = 'refused'
        and (select count(*) from auth.users where id in (named, inv, mfa)) = 3
      then 'PASS' else 'FAIL' end || ' it refuses accounts with a staff name, an invite or a two-step factor');
    res := res || (case when public.delete_youth_account(gen_random_uuid(), false) ->> 'result' = 'not_found'
        and public.delete_youth_account(null, false) ->> 'result' = 'not_found'
      then 'PASS' else 'FAIL' end || ' an unknown account is reported as not found');
    v_one := public.delete_youth_account(in2);
    res := res || (case when v_one ->> 'result' = 'would_delete' and (v_one ->> 'held_ideas_deleted')::int = 1
        and (v_one ->> 'ideas_unlinked')::int = 1 and (v_one ->> 'votes_unlinked')::int = 2
        and (v_one ->> 'rsvps_deleted')::int = 1 and (v_one ->> 'reports_unlinked')::int = 1
        and exists (select 1 from auth.users where id = in2) and exists (select 1 from public.ideas where id = i2held)
      then 'PASS' else 'FAIL' end || ' delete_youth_account without p_dry_run only reports, with the right counts');
    res := res || (case when v_one::text !~ '[0-9a-f]{8}-[0-9a-f]{4}-' and v_one::text not like '%@%'
      then 'PASS' else 'FAIL' end || ' its report has no ids and no addresses');

    -- Staff guard
    v_ok := false;
    begin
      delete from auth.users where id = modr;
    exception when others then
      v_ok := sqlerrm = 'staff_delete_blocked';
    end;
    res := res || (case when v_ok and exists (select 1 from auth.users where id = modr)
      then 'PASS' else 'FAIL' end || ' deleting a moderator from auth.users directly is blocked');
    v_ok := false;
    begin
      delete from public.profiles where id = adm;
    exception when others then
      v_ok := sqlerrm = 'staff_delete_blocked';
    end;
    res := res || (case when v_ok then 'PASS' else 'FAIL' end || ' deleting an admin profile directly is blocked');
    begin
      perform set_config('hmo.allow_staff_delete', 'on', true);
      delete from auth.users where id = modr;
      v_ok := not exists (select 1 from auth.users where id = modr);
      perform set_config('hmo.allow_staff_delete', '', true);
      -- Undo just this delete (the rest stays).
      raise exception 'phase12-undo-staff';
    exception when others then
      if sqlerrm <> 'phase12-undo-staff' then v_ok := false; end if;
    end;
    res := res || (case when v_ok and exists (select 1 from auth.users where id = modr)
        and coalesce(current_setting('hmo.allow_staff_delete', true), '') <> 'on'
      then 'PASS' else 'FAIL' end || ' a staff account can only be deleted on purpose, with hmo.allow_staff_delete');

    -- Real run ------------------------------------------------------------------------------------------------
    v_real := public.run_retention(p_dry_run => false, p_now => at_now);
    res := res || (case when (v_dry - 'dry_run') = (v_real - 'dry_run')
      then 'PASS' else 'FAIL' end || ' the dry run reported exactly what the real run did');
    res := res || (case when exists (select 1 from public.retention_runs where ran_at = at_now and report = v_real)
        and v_real::text !~ '[0-9a-f]{8}-[0-9a-f]{4}-' and v_real::text not like '%@%'
      then 'PASS' else 'FAIL' end || ' the real run stored its report, with counts only');

    -- Unfinished accounts
    res := res || (case when not exists (select 1 from auth.users where id = unf1)
        and exists (select 1 from auth.users where id = unf2) and exists (select 1 from auth.users where id = unf3)
        and (v_real ->> 'unfinished_accounts')::int = 1
      then 'PASS' else 'FAIL' end || ' an account without consent is deleted after 24 hours, not sooner and not while signing in');
    res := res || (case when (select count(*) from auth.users where id in (modr, adm, inv, mfa, named)) = 5
      then 'PASS' else 'FAIL' end || ' staff and staff-like accounts are never deleted by the job');

    -- Inactive accounts
    res := res || (case when not exists (select 1 from auth.users where id = in2) and not exists (select 1 from public.profiles where id = in2)
        and not exists (select 1 from auth.users where id = in7)
        and (v_real ->> 'inactive_accounts')::int = 2
      then 'PASS' else 'FAIL' end || ' inactive 12 months with the notice sent (or failed) over 14 days ago: deleted');
    res := res || (case when exists (select 1 from auth.users where id = in3) and exists (select 1 from auth.users where id = in4)
        and exists (select 1 from auth.users where id = in8) and exists (select 1 from auth.users where id = in1)
      then 'PASS' else 'FAIL' end || ' kept: notice sent under 14 days ago, notice never sent, notice from an earlier period, not 12 months yet');
    res := res || (case when exists (select 1 from auth.users where id = act) and exists (select 1 from auth.users where id = u[19])
        and exists (select 1 from auth.users where id = reporter)
      then 'PASS' else 'FAIL' end || ' active accounts are kept (Supabase sign-in time or the app''s own record)');

    -- What happened to in2's data
    res := res || (case when (select author_id from public.ideas where id = i2) is null
        and (select status from public.ideas where id = i2) = 'under_review'
        and exists (select 1 from public.cycle_entries where idea_id = i2 and votes_at_close = 3)
      then 'PASS' else 'FAIL' end || ' an idea in a top 5 stays, unlinked, and the top 5 is unchanged');
    res := res || (case when (select count(*) from public.votes where idea_id = i2) = 3
        and exists (select 1 from public.votes where idea_id = im and user_id is null)
      then 'PASS' else 'FAIL' end || ' votes stay and keep counting, also a vote in a merged idea');
    res := res || (case when not exists (select 1 from public.ideas where id = i2held)
      then 'PASS' else 'FAIL' end || ' an idea still waiting for a moderator is deleted with the account');
    res := res || (case when exists (select 1 from public.answers where post_id = p_new and user_id is null and text_answer = 'Svar från in2')
        and exists (select 1 from public.reports where idea_id = ia and user_id is null)
      then 'PASS' else 'FAIL' end || ' answers and reports stay, unlinked');
    res := res || (case when not exists (select 1 from public.rsvps where event_id = ev_recent and user_id = in2)
        and (select count(*) from public.rsvps where event_id = ev_recent) = 1
      then 'PASS' else 'FAIL' end || ' Ja to an upcoming event goes with the account; other answers stay');
    res := res || (case when not exists (select 1 from public.email_outbox where user_id = in2)
        and not exists (select 1 from public.idea_followers where user_id = in2)
      then 'PASS' else 'FAIL' end || ' waiting emails and followed ideas go with the account');

    -- Notices
    res := res || (case when exists (select 1 from public.email_outbox where user_id = in1 and kind = 'inactivity_notice'
          and status = 'queued' and created_at = at_now and send_after = at_now)
        and exists (select 1 from public.email_outbox where user_id = in5 and kind = 'inactivity_notice' and status = 'queued')
        and exists (select 1 from public.email_outbox where user_id = in8 and kind = 'inactivity_notice' and status = 'queued')
        and (select inactivity_notice_sent_at from public.profiles where id = in1) = at_now
      then 'PASS' else 'FAIL' end || ' a notice is queued 14 days before, also for a new inactive period');
    res := res || (case when (select count(*) from public.email_outbox where user_id = in4 and kind = 'inactivity_notice') = 1
        and (select count(*) from public.email_outbox where user_id = in3 and kind = 'inactivity_notice') = 1
        and not exists (select 1 from public.email_outbox where user_id in (act, reporter, u[19]) and kind = 'inactivity_notice')
      then 'PASS' else 'FAIL' end || ' no second notice while one is waiting or was sent, none for active accounts');
    res := res || (case when (select status from public.email_outbox where id = o_in6) = 'cancelled'
        and (select status from public.email_outbox where id = o_in4) = 'queued'
      then 'PASS' else 'FAIL' end || ' signing in again cancels a waiting notice');
    select delete_after into v_ts from public.inactivity_notice_email(in5, at_now, 12, 14);
    res := res || (case when v_ts >= now() + interval '14 days' - interval '1 minute'
      then 'PASS' else 'FAIL' end || ' the notice date is never sooner than 14 days after sending');
    res := res || (case when not exists (select 1 from public.inactivity_notice_email(in6, '1999-05-01', 12, 14))
        and not exists (select 1 from public.inactivity_notice_email(modr, at_now, 12, 14))
        and not exists (select 1 from public.inactivity_notice_email(unf2, at_now, 12, 14))
      then 'PASS' else 'FAIL' end || ' no notice is sent to someone active again, to staff or to an account without consent');

    -- Events
    res := res || (case when (select rsvps_cleared_at from public.events where id = ev_old) = at_now
        and (select (rsvp_yes_count, rsvp_no_count, invited_count, no_answer_count) from public.events where id = ev_old) = (1, 1, 3, 1)
        and not exists (select 1 from public.rsvps where event_id = ev_old)
        and not exists (select 1 from public.invite_tokens where event_id = ev_old)
      then 'PASS' else 'FAIL' end || ' 90 days after an event its RSVPs and links go, the counts stay on the event');
    res := res || (case when (select rsvps_cleared_at from public.events where id = ev_cancel) is not null
        and not exists (select 1 from public.rsvps where event_id = ev_cancel)
      then 'PASS' else 'FAIL' end || ' a cancelled event is cleared 90 days after the cancellation');
    res := res || (case when (select rsvps_cleared_at from public.events where id = ev_recent) is null
        and exists (select 1 from public.rsvps where event_id = ev_recent)
        and exists (select 1 from public.invite_tokens where event_id = ev_recent)
      then 'PASS' else 'FAIL' end || ' a recent event keeps its RSVPs and links');
    select * into r from public.mod_event_list(100000) l where l.id = ev_old;
    res := res || (case when r.yes_count = 1 and r.no_count = 1 and r.invited = 3 and r.no_answer = 1
      then 'PASS' else 'FAIL' end || ' the Events page shows the stored counts');
    v_json := public.mod_stats(adm, 'month', 12, 'Europe/Stockholm', 10, 20, 1000, at_now);
    select e into v_json from jsonb_array_elements(v_json -> 'events') e where e ->> 'id' = ev_old::text;
    res := res || (case when (v_json ->> 'yes')::int = 1 and (v_json ->> 'no')::int = 1
      then 'PASS' else 'FAIL' end || ' Statistik shows the stored counts');

    -- Answers, reports, removed ideas, merges
    res := res || (case when (select user_id from public.answers where id = a_old) is null
        and (select text_answer from public.answers where id = a_old) = 'Gammalt svar'
        and (select (user_id, text_answer, hidden_note) from public.answers where id = a_hidden) is not distinct from (null::uuid, null::text, null::text)
        and (select hidden_reason from public.answers where id = a_hidden) = 'personal'
        and (select user_id from public.answers where id = a_new) = act
      then 'PASS' else 'FAIL' end || ' 12 months after a poll closes answers are unlinked and hidden texts cleared; newer polls untouched');
    res := res || (case when (select count(*) from public.answers where post_id = p_old) = 2
      then 'PASS' else 'FAIL' end || ' poll answer counts are unchanged');
    res := res || (case when not exists (select 1 from public.reports where id = r_old)
        and exists (select 1 from public.reports where id = r_new) and exists (select 1 from public.reports where id = r_open)
      then 'PASS' else 'FAIL' end || ' handled reports go after 12 months; newer and open reports stay');
    res := res || (case when not exists (select 1 from public.ideas where id = rem_old)
        and (select count(*) from public.ideas where id in (rem_new, rem_top, rem_event, rem_merge)) = 4
        and exists (select 1 from public.ideas where id = ia) and exists (select 1 from public.ideas where id = im)
      then 'PASS' else 'FAIL' end || ' removed ideas go after 12 months, unless in a top 5, with an event or in a merge');
    res := res || (case when not exists (select 1 from public.merge_followers where merge_id = m_old)
        and exists (select 1 from public.merge_followers where merge_id = m_new)
        and exists (select 1 from public.merge_suggestions where id = m_old)
      then 'PASS' else 'FAIL' end || ' merge undo records go after the undo window; the merge itself stays');

    -- Outbox, log, rate limits, posting log, run reports
    res := res || (case when not exists (select 1 from public.email_outbox where id in (o_sent_old, o_cancel_old))
        and exists (select 1 from public.email_outbox where id = o_sent_new)
        and exists (select 1 from public.email_outbox where id = o_queued_old)
      then 'PASS' else 'FAIL' end || ' sent and cancelled emails go after 30 days; waiting emails are never touched');
    res := res || (case when (select before_text from public.moderation_log where id = l_keep) = 'Före'
        and (select before_text from public.moderation_log where id = l_clear) is null
        and exists (select 1 from public.moderation_log where id = l_clear)
        and not exists (select 1 from public.moderation_log where id = l_old)
      then 'PASS' else 'FAIL' end || ' log texts are cleared after 30 days and rows deleted after 12 months');
    res := res || (case when not exists (select 1 from public.rate_limit_events where id = rl_old)
        and exists (select 1 from public.rate_limit_events where id = rl_new)
        and not exists (select 1 from public.idea_post_log where id = pl_old)
        and exists (select 1 from public.idea_post_log where id = pl_new)
      then 'PASS' else 'FAIL' end || ' rate limit rows go after 1 hour and posting log rows after 7 days');
    res := res || (case when not exists (select 1 from public.retention_runs where id = run_old)
      then 'PASS' else 'FAIL' end || ' run reports go after 12 months');

    -- Again, and real data ------------------------------------------------------------------------------------
    v_again := public.run_retention(p_dry_run => false, p_now => at_now);
    select count(*) into v_int from jsonb_each(v_again) e
    where e.key not in ('dry_run', 'at', 'unfinished_waiting', 'inactive_waiting', 'notices_waiting', 'run_reports_deleted')
      and (e.value)::text <> '0';
    res := res || (case when v_int = 0 and (v_again ->> 'inactive_waiting')::int = 0
      then 'PASS' else 'FAIL' end || ' a second run the same night finds nothing more');
    real_after := pg_temp.phase12_real_rows(u);
    res := res || (case when real_after = real_before
      then 'PASS' else 'FAIL' end || ' your real rows were not changed by any of the runs');

    -- Guards and grants -------------------------------------------------------------------------------------
    v_ok := false;
    begin
      perform public.run_retention(p_dry_run => true, p_now => now() + interval '1 day');
    exception when others then
      v_ok := sqlerrm like 'p_now must not be later%';
    end;
    res := res || (case when v_ok then 'PASS' else 'FAIL' end || ' the job cannot be run as if it were a later date');
    v_ok := false;
    begin
      perform public.run_retention(p_dry_run => true, p_inactive_months => 0);
    exception when others then
      v_ok := sqlerrm = 'invalid retention settings';
    end;
    res := res || (case when v_ok then 'PASS' else 'FAIL' end || ' settings of 0 or empty are refused');

    for r in
      select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('run_retention', 'delete_youth_account', 'inactivity_notice_email', 'account_last_activity',
                          'mod_event_list', 'mod_stats')
    loop
      if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then
        res := res || ('FAIL ' || r.proname || ' can be called by anon or authenticated');
      end if;
    end loop;
    res := res || (case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('run_retention', 'delete_youth_account', 'inactivity_notice_email')) = 3
      then 'PASS' else 'FAIL' end || ' one version of each new function exists and the browser roles cannot call them');
    res := res || (case when not has_table_privilege('anon', 'public.retention_runs', 'select')
        and not has_table_privilege('authenticated', 'public.retention_runs', 'select')
        and (select relrowsecurity from pg_class where oid = 'public.retention_runs'::regclass)
      then 'PASS' else 'FAIL' end || ' run reports cannot be read from the browser and have row level security');
    res := res || (case when exists (select 1 from pg_trigger where tgname = 'profiles_guard_staff_delete' and not tgisinternal)
      then 'PASS' else 'FAIL' end || ' the staff guard trigger exists');

    raise exception 'phase12-rollback';
  exception when others then
    if sqlerrm <> 'phase12-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase12_checks();
