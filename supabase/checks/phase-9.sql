-- Checks for statuses, the monthly top 5 and email (phase 9). Run in the SQL editor after phase-9.sql.
-- Everything is rolled back at the end: nothing stays in the database. The result is one row per check,
-- PASS or FAIL. Rules: docs/plan.md, section P.

create or replace function pg_temp.phase9_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  u uuid[];
  modr uuid; adm uuid; adm2 uuid; gone_mod uuid; y1 uuid; y2 uuid; y3 uuid; y4 uuid; y5 uuid;
  i1 uuid; i2 uuid; i3 uuid; i4 uuid; i5 uuid; i6 uuid; ih uuid; ir uuid;
  c1 uuid; c2 uuid; c3 uuid;
  v_text text;
  v_json jsonb;
  v_int int;
  v_bool boolean;
  v_ts timestamptz;
  v_ts2 timestamptz;
  v_id bigint;
  v_token uuid;
  r record;
begin
  begin
    -- No month may be waiting for its top 5 while these checks run (status changes wait for it, plan P2-1).
    update public.cycles set prepared_at = now() where prepared_at is null and closes_at <= now();

    with made as (
      insert into auth.users (id, email, aud, role, email_confirmed_at)
      select gen_random_uuid(), 'phase9-check-' || g || '@example.invalid', 'authenticated', 'authenticated', now()
      from generate_series(1, 9) g
      returning id
    )
    select array_agg(id) into u from made;
    modr := u[1]; adm := u[2]; adm2 := u[3]; gone_mod := u[4]; y1 := u[5]; y2 := u[6]; y3 := u[7]; y4 := u[8]; y5 := u[9];
    update public.profiles set role = 'moderator', display_name = 'Check Mod' where id = modr;
    update public.profiles set role = 'admin', display_name = 'Check Admin' where id = adm;
    update public.profiles set role = 'admin', display_name = 'Check Admin 2' where id = adm2;
    update public.profiles set role = 'moderator', active = false where id = gone_mod;

    insert into public.ideas (title, category, author_id, published_at) values ('Grillplats vid fas nio', 'ute', y1, now())
      returning id into i1;
    insert into public.ideas (title, category, author_id, published_at, merged_into)
      values ('Grillplats igen', 'ute', y5, now(), i1) returning id into i2;
    insert into public.ideas (title, category, author_id, visibility, held_rule) values ('Ring 0701234567', 'annat', y1, 'held', 'phone')
      returning id into ih;
    insert into public.ideas (title, category, author_id, visibility, removed_reason) values ('Borta idé', 'annat', y1, 'removed', 'other')
      returning id into ir;
    insert into public.idea_followers (idea_id, user_id, reason) values (i1, y1, 'author'), (i1, y5, 'merged');
    perform public.cast_vote(y2, i1);
    perform public.cast_vote(y3, i1);
    perform public.cast_vote(y4, i1);

    -- Notification preferences ------------------------------------------------------------------------
    v_text := public.save_notification_prefs(y1, true, false, false);
    select notify_consent_at into v_ts from public.profiles where id = y1;
    res := res || (case when v_text = 'ok' and v_ts is not null then 'PASS' else 'FAIL' end
      || ' turning a switch on stores the notification consent time');
    perform public.save_notification_prefs(y2, false, true, false);
    perform public.save_notification_prefs(y4, true, false, true);
    perform public.save_notification_prefs(y5, true, false, false);
    res := res || (case when public.save_notification_prefs(modr, true, true, true) = 'not_allowed'
      then 'PASS' else 'FAIL' end || ' staff have no email preferences');
    res := res || (case when (select notify_consent_at from public.profiles where id = y3) is null
      then 'PASS' else 'FAIL' end || ' all switches are off by default, with no consent time');

    -- Changing the status -----------------------------------------------------------------------------
    begin
      perform public.mod_set_status(y1, i1, 'accepted', null, null);
      res := res || 'FAIL a youth account can change a status'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot change a status'::text;
    end;
    begin
      perform public.mod_set_status(gone_mod, i1, 'accepted', null, null);
      res := res || 'FAIL a deactivated moderator can change a status'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a deactivated moderator cannot change a status'::text;
    end;
    res := res || (case when public.mod_set_status(modr, i1, 'planned', null, null) = 'invalid'
      and public.mod_set_status(modr, i1, 'done', null, null) = 'invalid'
      and public.mod_set_status(modr, i1, 'nonsense', null, null) = 'invalid'
      then 'PASS' else 'FAIL' end || ' Planerad, Klar and unknown statuses cannot be set in phase 9');
    res := res || (case when public.mod_set_status(modr, i1, 'not_now', '  ', null) = 'invalid'
      then 'PASS' else 'FAIL' end || ' Inte just nu needs a reason');
    res := res || (case when public.mod_set_status(modr, ih, 'accepted', null, null) = 'gone'
      and public.mod_set_status(modr, ir, 'accepted', null, null) = 'gone'
      and public.mod_set_status(modr, i2, 'accepted', null, null) = 'gone'
      then 'PASS' else 'FAIL' end || ' held, removed and merged ideas cannot change status');

    v_text := public.mod_set_status(modr, i1, 'under_review', 'ignored', 'ignored');
    select status, status_reason, status_changed_at into r from public.ideas where id = i1;
    res := res || (case when v_text = 'ok' and r.status = 'under_review' and r.status_reason is null and r.status_changed_at is not null
      then 'PASS' else 'FAIL' end || ' a status change is saved and a reason is only kept for Inte just nu');
    res := res || (case when exists (
      select 1 from public.moderation_log where action = 'status' and target_id = i1 and actor_id = modr and reason = 'under_review')
      then 'PASS' else 'FAIL' end || ' a status change is logged with the new status');
    res := res || (case when public.mod_set_status(modr, i1, 'under_review', null, null) = 'unchanged'
      then 'PASS' else 'FAIL' end || ' setting the same status again changes nothing');

    -- Digests -----------------------------------------------------------------------------------------
    select count(*) into v_int from public.email_outbox where user_id = y1 and kind = 'status_digest' and status = 'queued';
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' the author with own_status on gets a queued digest');
    res := res || (case when exists (select 1 from public.email_outbox where user_id = y2 and status = 'queued')
      then 'PASS' else 'FAIL' end || ' a voter with voted_status on gets a queued digest');
    res := res || (case when not exists (select 1 from public.email_outbox where user_id = y3)
      then 'PASS' else 'FAIL' end || ' a follower without notification consent gets nothing');
    res := res || (case when not exists (select 1 from public.email_outbox where user_id = y4 and kind = 'status_digest')
      then 'PASS' else 'FAIL' end || ' a voter with only own_status on gets nothing about an idea they voted for');
    res := res || (case when exists (select 1 from public.email_outbox where user_id = y5 and status = 'queued')
      then 'PASS' else 'FAIL' end || ' the author of a merged idea counts as an author of the kept idea');
    res := res || (case when not exists (
      select 1 from public.email_outbox o where o.user_id = y1 and o.payload::text ilike '%@%')
      then 'PASS' else 'FAIL' end || ' the outbox payload holds no email address');

    select send_after into v_ts from public.email_outbox where user_id = y1 and status = 'queued';
    res := res || (case when v_ts > now() and v_ts <= now() + interval '24 hours'
      and extract(hour from v_ts at time zone 'Europe/Stockholm') = 17
      and extract(minute from v_ts at time zone 'Europe/Stockholm') = 0
      then 'PASS' else 'FAIL' end || ' a digest is due at the next 17:00 Stockholm time');

    v_text := public.mod_set_status(modr, i1, 'accepted', null, null);
    select count(*), min(payload::text) into v_int, v_text
    from public.email_outbox where user_id = y1 and kind = 'status_digest' and status = 'queued';
    res := res || (case when v_int = 1 and v_text::jsonb -> 'items' -> 0 ->> 'to' = 'accepted'
      and v_text::jsonb -> 'items' -> 0 ->> 'from' = 'new' and jsonb_array_length(v_text::jsonb -> 'items') = 1
      then 'PASS' else 'FAIL' end || ' a second change the same day updates the same digest item');

    perform public.mod_set_status(modr, i1, 'new', null, null);
    res := res || (case when not exists (select 1 from public.email_outbox where user_id = y1 and status = 'queued')
      and exists (select 1 from public.email_outbox where user_id = y1 and status = 'cancelled')
      then 'PASS' else 'FAIL' end || ' a change back to where it started drops the item and cancels an empty digest');

    begin
      insert into public.email_outbox (user_id, kind, payload) values (y3, 'status_digest', '{"items":[]}'), (y3, 'status_digest', '{"items":[]}');
      res := res || 'FAIL two queued digests for one person are allowed'::text;
    exception when unique_violation then
      res := res || 'PASS one queued digest per person at most'::text;
    end;

    v_text := public.mod_set_status(modr, i1, 'not_now', '  Det finns redan en grillplats  ', 'There is one already');
    select status_reason, status_reason_en into r from public.ideas where id = i1;
    res := res || (case when v_text = 'ok' and r.status_reason = 'Det finns redan en grillplats' and r.status_reason_en = 'There is one already'
      then 'PASS' else 'FAIL' end || ' Inte just nu stores the reason in both languages');
    perform public.mod_set_status(modr, i1, 'accepted', null, null);
    res := res || (case when (select status_reason from public.ideas where id = i1) is null
      then 'PASS' else 'FAIL' end || ' another status clears the Inte just nu reason');

    -- One digest per day: the last digest went out an hour ago.
    update public.email_outbox set status = 'sent', sent_at = now() - interval '1 hour'
    where user_id = y1 and status = 'queued';
    perform public.mod_set_status(modr, i1, 'sent_to_council', null, null);
    select send_after into v_ts from public.email_outbox where user_id = y1 and status = 'queued';
    res := res || (case when v_ts >= now() - interval '1 hour' + interval '20 hours'
      then 'PASS' else 'FAIL' end || ' a new digest waits at least 20 hours after the last one');

    insert into public.cycles (month, closes_at) values ('2031-01-01', now() - interval '1 minute') returning id into c3;
    res := res || (case when public.mod_set_status(modr, i1, 'accepted', null, null) = 'cycle_closing'
      then 'PASS' else 'FAIL' end || ' status changes wait while a closed month is being prepared');
    delete from public.cycles where id = c3;

    -- Council reply -----------------------------------------------------------------------------------
    v_text := public.mod_set_council_reply(modr, i1, ' Vi gillar det ', 'We like it');
    select council_reply, council_reply_en, council_reply_at into r from public.ideas where id = i1;
    res := res || (case when v_text = 'ok' and r.council_reply = 'Vi gillar det' and r.council_reply_en = 'We like it'
      and r.council_reply_at is not null then 'PASS' else 'FAIL' end || ' the council reply is saved in both languages');
    res := res || (case when public.mod_set_council_reply(modr, i1, 'Vi gillar det', 'We like it') = 'unchanged'
      then 'PASS' else 'FAIL' end || ' saving the same reply changes nothing');
    v_text := public.mod_set_council_reply(modr, i1, '', 'Only English');
    select council_reply, council_reply_en, council_reply_at into r from public.ideas where id = i1;
    res := res || (case when v_text = 'ok' and r.council_reply is null and r.council_reply_en is null and r.council_reply_at is null
      then 'PASS' else 'FAIL' end || ' an empty reply removes it (English too)');
    res := res || (case when exists (select 1 from public.moderation_log where action = 'council_reply' and target_id = i1)
      and exists (select 1 from public.moderation_log where action = 'council_reply_remove' and target_id = i1)
      then 'PASS' else 'FAIL' end || ' council replies are logged');
    res := res || (case when public.mod_set_council_reply(modr, ih, 'Hej', null) = 'gone'
      then 'PASS' else 'FAIL' end || ' a held idea cannot get a council reply');
    begin
      perform public.mod_set_council_reply(y1, i1, 'Hej', null);
      res := res || 'FAIL a youth account can write a council reply'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot write a council reply'::text;
    end;
    begin
      perform public.mod_set_council_reply(modr, i1, repeat('a', 601), null);
      res := res || 'FAIL a council reply over 600 characters is stored'::text;
    exception when check_violation then
      res := res || 'PASS a council reply is at most 600 characters'::text;
    end;

    -- Månadens topp 5 ---------------------------------------------------------------------------------
    insert into public.ideas (title, category, author_id, published_at, status) values ('Topp ett', 'sport', y1, now(), 'under_review')
      returning id into i3;
    insert into public.ideas (title, category, author_id, published_at, status) values ('Topp två', 'sport', y1, now(), 'accepted')
      returning id into i4;
    insert into public.ideas (title, category, author_id, published_at, status, visibility, removed_reason)
      values ('Topp tre', 'sport', y1, now(), 'under_review', 'removed', 'other') returning id into i5;
    insert into public.cycles (month, closes_at, prepared_at) values ('2031-02-01', now() - interval '2 days', now() - interval '1 day')
      returning id into c1;
    insert into public.cycle_entries (cycle_id, idea_id, rank, votes_at_close) values (c1, i3, 1, 30), (c1, i4, 2, 20), (c1, i5, 3, 15);
    insert into public.cycles (month, closes_at) values ('2031-03-01', now() + interval '30 days') returning id into c2;

    begin
      perform public.mod_send_cycle(y1, c1);
      res := res || 'FAIL a youth account can send the top 5'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot send the top 5'::text;
    end;
    res := res || (case when public.mod_send_cycle(modr, c2) ->> 'result' = 'not_ready'
      then 'PASS' else 'FAIL' end || ' a month that is not prepared cannot be sent');
    v_json := public.mod_send_cycle(modr, c1);
    res := res || (case when v_json ->> 'result' = 'ok' and (v_json ->> 'sent')::int = 1
      and (select status from public.ideas where id = i3) = 'sent_to_council'
      then 'PASS' else 'FAIL' end || ' Skicka sets the ideas still under review to Skickad till ungdomsrådet');
    res := res || (case when (select status from public.ideas where id = i4) = 'accepted'
      and (select status from public.ideas where id = i5) = 'under_review'
      then 'PASS' else 'FAIL' end || ' ideas changed or removed after the close are skipped');
    select sent_at is not null and sent_by = modr into v_bool from public.cycles where id = c1;
    res := res || (case when v_bool and exists (
      select 1 from public.moderation_log where action = 'send_top' and target_id = c1 and reason = '1')
      then 'PASS' else 'FAIL' end || ' the sending is stored on the month and logged');
    res := res || (case when public.mod_send_cycle(modr, c1) ->> 'result' = 'already'
      then 'PASS' else 'FAIL' end || ' a month is sent once');

    -- The monthly close queues digests (plan P2-5).
    insert into public.ideas (title, category, author_id, published_at) values ('Ny i topp', 'kultur', y5, now() - interval '1 hour')
      returning id into i6;
    insert into public.idea_followers (idea_id, user_id, reason) values (i6, y5, 'author');
    perform public.cast_vote(y2, i6);
    insert into public.cycles (month, closes_at) values ('2031-04-01', now()) returning id into c3;
    perform public.prepare_cycle(c3, interval '3 months', 1, 1000);
    res := res || (case when (select status from public.ideas where id = i6) = 'under_review'
      and exists (
        select 1 from public.email_outbox o, jsonb_array_elements(o.payload -> 'items') e
        where o.user_id = y2 and o.status = 'queued' and e ->> 'idea' = i6::text and e ->> 'to' = 'under_review')
      and exists (
        select 1 from public.email_outbox o, jsonb_array_elements(o.payload -> 'items') e
        where o.user_id = y5 and o.status = 'queued' and e ->> 'idea' = i6::text)
      then 'PASS' else 'FAIL' end || ' the automatic Under granskning at the close queues the followers'' digests');

    -- What the sender reads ---------------------------------------------------------------------------
    select count(*) filter (where d.id = i1 and d.own), count(*) filter (where d.id in (i2, ih))
    into v_int, v_id
    from public.digest_ideas(y5, array[i1, i2, ih]) d;
    res := res || (case when v_int = 1 and v_id = 0
      then 'PASS' else 'FAIL' end || ' digest_ideas marks the author of a merged idea as own and leaves out merged and held ideas');
    res := res || (case when (select own from public.digest_ideas(y2, array[i1])) = false
      then 'PASS' else 'FAIL' end || ' digest_ideas marks a voter as not own');

    -- Outbox sender -----------------------------------------------------------------------------------
    update public.email_outbox set status = 'cancelled' where status = 'queued';
    insert into public.email_outbox (user_id, kind, payload, send_after) values (y1, 'status_digest', '{"items":[]}', now() - interval '1 minute')
      returning id into v_id;
    select count(*) into v_int from public.outbox_take(10, 200, interval '10 minutes', 5, false) t where t.id = v_id and t.email like 'phase9-check-%';
    res := res || (case when v_int = 1 and (select attempts from public.email_outbox where id = v_id) = 0
      then 'PASS' else 'FAIL' end || ' a dry run reads the due row with the address and changes nothing');
    select count(*) into v_int from public.outbox_take(10, 200, interval '10 minutes', 5, true) t where t.id = v_id;
    select attempts, send_after into r from public.email_outbox where id = v_id;
    res := res || (case when v_int = 1 and r.attempts = 1 and r.send_after > now()
      then 'PASS' else 'FAIL' end || ' claiming a row counts the attempt and hides it for the lease');
    select count(*) into v_int from public.outbox_take(10, 200, interval '10 minutes', 5, true) t where t.id = v_id;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' a claimed row is not taken again by a second run');

    perform public.outbox_done(v_id, 'retry', 'smtp down', now() - interval '1 second');
    select status, last_error into r from public.email_outbox where id = v_id;
    res := res || (case when r.status = 'queued' and r.last_error = 'smtp down'
      then 'PASS' else 'FAIL' end || ' a failed send stays queued with the error and a new time');
    perform public.outbox_done(v_id, 'sent', null, null);
    select status, sent_at into r from public.email_outbox where id = v_id;
    res := res || (case when r.status = 'sent' and r.sent_at is not null
      then 'PASS' else 'FAIL' end || ' a sent row is marked sent');
    perform public.outbox_done(v_id, 'failed', 'late', null);
    res := res || (case when (select status from public.email_outbox where id = v_id) = 'sent'
      then 'PASS' else 'FAIL' end || ' a row that is no longer queued does not change');

    insert into public.email_outbox (user_id, kind, payload, send_after, attempts)
      values (y2, 'status_digest', '{"items":[]}', now() - interval '1 minute', 5) returning id into v_id;
    perform public.outbox_take(10, 200, interval '10 minutes', 5, true);
    res := res || (case when (select status from public.email_outbox where id = v_id) = 'failed'
      then 'PASS' else 'FAIL' end || ' a row that used every try is marked failed');

    insert into public.email_outbox (user_id, kind, payload, send_after) values (y4, 'status_digest', '{"items":[]}', now() - interval '1 minute')
      returning id into v_id;
    select count(*) into v_int from public.email_outbox where status = 'sent' and sent_at > now() - interval '24 hours';
    select count(*) into v_int from public.outbox_take(10, v_int, interval '10 minutes', 5, true);
    res := res || (case when v_int = 0 and (select attempts from public.email_outbox where id = v_id) = 0
      then 'PASS' else 'FAIL' end || ' nothing is taken when the daily cap is used up, and the row waits');
    select count(*) into v_int from public.outbox_take(1, 100000, interval '10 minutes', 5, true);
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' at most the batch size is taken per run');

    -- Unsubscribe -------------------------------------------------------------------------------------
    insert into public.idea_followers (idea_id, user_id, reason) values (i3, y1, 'author'), (i3, y2, 'voter');
    perform public.mod_set_status(modr, i3, 'accepted', null, null);
    select unsubscribe_token into v_token from public.notification_prefs where user_id = y1;
    res := res || (case when exists (select 1 from public.email_outbox where user_id = y1 and status = 'queued')
      then 'PASS' else 'FAIL' end || ' (setup) the author has a queued digest before unsubscribing');
    v_text := public.unsubscribe_by_token(v_token);
    select own_status or voted_status or event_invites into v_bool from public.notification_prefs where user_id = y1;
    res := res || (case when v_text = 'ok' and not v_bool and (select notify_consent_at from public.profiles where id = y1) is null
      and not exists (select 1 from public.email_outbox where user_id = y1 and status = 'queued')
      then 'PASS' else 'FAIL' end || ' unsubscribing turns everything off, clears consent and cancels queued emails');
    res := res || (case when public.unsubscribe_by_token(v_token) = 'ok' and public.unsubscribe_by_token(gen_random_uuid()) = 'gone'
      then 'PASS' else 'FAIL' end || ' the same link works again and an unknown token is refused');

    perform public.save_notification_prefs(y2, true, true, false);
    select notify_consent_at into v_ts from public.profiles where id = y2;
    perform public.save_notification_prefs(y2, false, true, true);
    select notify_consent_at into v_ts2 from public.profiles where id = y2;
    res := res || (case when v_ts = v_ts2 then 'PASS' else 'FAIL' end || ' the consent time is kept while any switch stays on');
    perform public.mod_set_status(modr, i3, 'not_now', 'Inte nu', null);
    perform public.save_notification_prefs(y2, false, false, false);
    res := res || (case when (select notify_consent_at from public.profiles where id = y2) is null
      and not exists (select 1 from public.email_outbox where user_id = y2 and status = 'queued' and kind = 'status_digest')
      then 'PASS' else 'FAIL' end || ' turning everything off clears consent and cancels the queued digest');

    -- Idéer list --------------------------------------------------------------------------------------
    select count(*), max(l.total_rows) into v_int, v_id
    from public.mod_idea_list('grillplats vid fas', null, null, null, 50, 0) l;
    res := res || (case when v_int = 1 and v_id = 1 then 'PASS' else 'FAIL' end
      || ' the Idéer search finds an idea by part of its title and leaves out merged ideas');
    res := res || (case when (select total_votes from public.mod_idea_list('grillplats vid fas', null, null, null, 50, 0)) = 3
      then 'PASS' else 'FAIL' end || ' the Idéer list shows total votes');
    res := res || (case when not exists (select 1 from public.mod_idea_list('%', null, null, null, 50, 0) where id = i1)
      then 'PASS' else 'FAIL' end || ' % in the search is plain text, not a wildcard');
    res := res || (case when exists (select 1 from public.mod_idea_list(null, null, null, 'held', 50, 0) where id = ih)
      and not exists (select 1 from public.mod_idea_list(null, null, null, 'held', 50, 0) where id = i1)
      and exists (select 1 from public.mod_idea_list(null, 'sent_to_council', 'ute', null, 50, 0) where id = i1)
      then 'PASS' else 'FAIL' end || ' the Idéer filters work');

    -- Two-step reset ----------------------------------------------------------------------------------
    -- Real Supabase gives these two tables no default id, and mfa_factors needs both timestamps.
    insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
      values (gen_random_uuid(), modr, null, 'totp', 'verified', now(), now());
    insert into auth.sessions (id, user_id, created_at, updated_at)
      values (gen_random_uuid(), modr, now(), now()), (gen_random_uuid(), modr, now(), now()), (gen_random_uuid(), adm, now(), now());
    res := res || (case when public.mod_reset_mfa(modr, adm2, false) = 'not_allowed'
      and public.mod_reset_mfa(y1, modr, false) = 'not_allowed'
      then 'PASS' else 'FAIL' end || ' only admins can reset two-step verification');
    res := res || (case when public.mod_reset_mfa(adm, adm, false) = 'self'
      then 'PASS' else 'FAIL' end || ' an admin cannot reset their own two-step verification');
    res := res || (case when public.mod_reset_mfa(adm, gone_mod, false) = 'gone' and public.mod_reset_mfa(adm, y1, false) = 'gone'
      then 'PASS' else 'FAIL' end || ' deactivated staff and youth accounts cannot be reset');
    res := res || (case when public.mod_reset_mfa(adm, adm2, false) = 'none'
      then 'PASS' else 'FAIL' end || ' nothing to reset when two-step verification is not set up');
    res := res || (case when public.mod_reset_mfa(adm, modr, false) = 'ok'
      and not exists (select 1 from public.moderation_log where action = 'reset_mfa')
      then 'PASS' else 'FAIL' end || ' the check before the reset writes no log row');
    delete from auth.mfa_factors where user_id = modr;
    v_text := public.mod_reset_mfa(adm, modr, true);
    res := res || (case when v_text = 'ok'
      and not exists (select 1 from auth.sessions where user_id = modr)
      and exists (select 1 from auth.sessions where user_id = adm)
      and exists (select 1 from public.moderation_log where action = 'reset_mfa' and actor_id = adm and target_id = modr)
      then 'PASS' else 'FAIL' end || ' the reset ends only that person''s sessions and is logged');

    -- Grants ------------------------------------------------------------------------------------------
    for r in
      select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'queue_status_digest', 'prepare_cycle', 'mod_set_status', 'mod_set_council_reply', 'mod_send_cycle',
        'mod_idea_list', 'save_notification_prefs', 'unsubscribe_by_token', 'outbox_take', 'outbox_done',
        'digest_ideas', 'mod_reset_mfa')
    loop
      if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then
        res := res || ('FAIL ' || r.proname || ' can be called by anon or authenticated');
      end if;
    end loop;
    res := res || 'PASS grant check finished (any FAIL rows above name a function)'::text;
    res := res || (case when not has_table_privilege('authenticated', 'public.email_outbox', 'select')
      and not has_table_privilege('anon', 'public.email_outbox', 'select')
      then 'PASS' else 'FAIL' end || ' the outbox cannot be read from the browser roles');

    raise exception 'phase9-rollback';
  exception when others then
    if sqlerrm <> 'phase9-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase9_checks();
