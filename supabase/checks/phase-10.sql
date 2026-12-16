-- Checks for events (phase 10). Run in the SQL editor after phase-10.sql.
-- Everything is rolled back at the end: nothing stays in the database. The result is one row per check,
-- PASS or FAIL. Rules: docs/plan.md, section Q.

create or replace function pg_temp.phase10_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  u uuid[];
  modr uuid; gone_mod uuid; y1 uuid; y2 uuid; y3 uuid; y4 uuid; y5 uuid; y6 uuid;
  ia uuid; ib uuid; im uuid; ih uuid; ic uuid;
  e1 uuid; e2 uuid; e3 uuid; e4 uuid; e5 uuid;
  v_text text;
  v_json jsonb;
  v_int int;
  v_ts timestamptz;
  v_token uuid;
  v_token2 uuid;
  v_start text := (now() + interval '10 days')::text;
  r record;
begin
  begin
    -- No month may be waiting for its top 5 while these checks run (status changes wait for it, plan P2-1).
    update public.cycles set prepared_at = now() where prepared_at is null and closes_at <= now();

    with made as (
      insert into auth.users (id, email, aud, role, email_confirmed_at)
      select gen_random_uuid(), 'phase10-check-' || g || '@example.invalid', 'authenticated', 'authenticated', now()
      from generate_series(1, 8) g
      returning id
    )
    select array_agg(id) into u from made;
    modr := u[1]; gone_mod := u[2]; y1 := u[3]; y2 := u[4]; y3 := u[5]; y4 := u[6]; y5 := u[7]; y6 := u[8];
    update public.profiles set role = 'moderator', display_name = 'Check Mod' where id = modr;
    update public.profiles set role = 'moderator', active = false where id = gone_mod;

    -- y1 wrote the idea, y2 to y4 voted, y5 wrote an idea merged into it. y6 has nothing to do with it.
    insert into public.ideas (title, category, author_id, published_at) values ('Bowlingkväll fas tio', 'sport', y1, now())
      returning id into ia;
    insert into public.ideas (title, category, author_id, published_at, merged_into)
      values ('Bowling igen', 'sport', y5, now(), ia) returning id into im;
    insert into public.ideas (title, category, author_id, published_at) values ('Ny idé fas tio', 'ute', y6, now())
      returning id into ib;
    insert into public.ideas (title, category, author_id, visibility, held_rule)
      values ('Ring 0701234567 fas tio', 'annat', y6, 'held', 'phone') returning id into ih;
    insert into public.ideas (title, category, author_id, published_at) values ('Klar-idé fas tio', 'kultur', y6, now())
      returning id into ic;
    insert into public.idea_followers (idea_id, user_id, reason) values (ia, y1, 'author'), (ia, y5, 'merged');
    perform public.cast_vote(y2, ia);
    perform public.cast_vote(y3, ia);
    perform public.cast_vote(y4, ia);
    update public.ideas set status = 'accepted', status_changed_at = now() - interval '1 day' where id in (ia, ic);

    -- Invites on for y1, y2, y5 and y6. y3 only wants status emails. y4 wants nothing.
    perform public.save_notification_prefs(y1, true, false, true);
    perform public.save_notification_prefs(y2, false, false, true);
    perform public.save_notification_prefs(y3, false, true, false);
    perform public.save_notification_prefs(y5, false, false, true);
    perform public.save_notification_prefs(y6, false, false, true);

    -- Who may create events ----------------------------------------------------------------------------
    begin
      perform public.mod_save_event(y1, null, jsonb_build_object('title', 'X', 'starts_at', v_start));
      res := res || 'FAIL a youth account can create an event'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot create an event'::text;
    end;
    begin
      perform public.mod_save_event(gone_mod, null, jsonb_build_object('title', 'X', 'starts_at', v_start));
      res := res || 'FAIL a deactivated moderator can create an event'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a deactivated moderator cannot create an event'::text;
    end;
    begin
      perform public.mod_cancel_event(y1, gen_random_uuid());
      res := res || 'FAIL a youth account can cancel an event'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot cancel an event'::text;
    end;

    -- Input rules (plan Q2-2) --------------------------------------------------------------------------
    res := res || (case when public.mod_save_event(modr, null,
        jsonb_build_object('title', 'Förr', 'starts_at', (now() - interval '1 hour')::text)) ->> 'result' = 'invalid'
      then 'PASS' else 'FAIL' end || ' an event cannot start in the past');
    res := res || (case when public.mod_save_event(modr, null,
        jsonb_build_object('title', 'Långt bort', 'starts_at', (now() + interval '400 days')::text), 365) ->> 'result' = 'invalid'
      then 'PASS' else 'FAIL' end || ' an event cannot start more than the allowed days ahead');
    res := res || (case when public.mod_save_event(modr, null,
        jsonb_build_object('title', 'Baklänges', 'starts_at', v_start, 'ends_at', (now() + interval '9 days')::text)) ->> 'result' = 'invalid'
        and public.mod_save_event(modr, null,
        jsonb_build_object('title', 'För långt', 'starts_at', v_start, 'ends_at', (now() + interval '12 days')::text)) ->> 'result' = 'invalid'
      then 'PASS' else 'FAIL' end || ' the end must be after the start and within 24 hours');
    res := res || (case when public.mod_save_event(modr, null, jsonb_build_object('title', '   ', 'starts_at', v_start)) ->> 'result' = 'invalid'
        and public.mod_save_event(modr, null, jsonb_build_object('title', repeat('a', 81), 'starts_at', v_start)) ->> 'result' = 'invalid'
        and public.mod_save_event(modr, null, jsonb_build_object('title', 'Ok', 'starts_at', v_start, 'place', repeat('p', 81))) ->> 'result' = 'invalid'
      then 'PASS' else 'FAIL' end || ' an empty or too long title or place is refused');
    res := res || (case when public.mod_save_event(modr, null, jsonb_build_object('title', 'Ok', 'starts_at', 'nonsense')) ->> 'result' = 'invalid'
        and public.mod_save_event(modr, null, jsonb_build_object('title', 'Ok', 'starts_at', v_start, 'idea', 'nonsense')) ->> 'result' = 'invalid'
      then 'PASS' else 'FAIL' end || ' a broken date or idea id is refused');
    res := res || (case when public.mod_save_event(modr, null, jsonb_build_object('title', 'Ok', 'starts_at', v_start, 'idea', ib)) ->> 'result' = 'idea_not_ready'
        and public.mod_save_event(modr, null, jsonb_build_object('title', 'Ok', 'starts_at', v_start, 'idea', ih)) ->> 'result' = 'idea_not_ready'
        and public.mod_save_event(modr, null, jsonb_build_object('title', 'Ok', 'starts_at', v_start, 'idea', im)) ->> 'result' = 'idea_not_ready'
      then 'PASS' else 'FAIL' end || ' only Antagen or Planerad public ideas can get an event');
    res := res || (case when not exists (select 1 from public.events where title in ('Förr', 'Långt bort', 'Baklänges', 'Ok'))
      then 'PASS' else 'FAIL' end || ' refused events are not saved');

    -- Creating an event from an idea (plan Q1-3, Q1-7) -------------------------------------------------
    v_json := public.mod_save_event(modr, null, jsonb_build_object(
      'idea', ia, 'title', 'Bowling på Brommaplan', 'title_en', 'Bowling at Brommaplan', 'place', 'Brommaplan',
      'description', 'Vi bjuder på första serien.', 'starts_at', v_start,
      'ends_at', (now() + interval '10 days 2 hours')::text));
    e1 := (v_json ->> 'id')::uuid;
    res := res || (case when v_json ->> 'result' = 'ok' and e1 is not null
      and (select status from public.ideas where id = ia) = 'planned'
      and (select status_changed_at from public.ideas where id = ia) >= now()
      then 'PASS' else 'FAIL' end || ' an event from an Antagen idea makes it Planerad');
    res := res || (case when exists (select 1 from public.moderation_log where action = 'event_create' and target_id = e1 and actor_id = modr)
      and exists (select 1 from public.moderation_log where action = 'status' and target_id = ia and reason = 'planned')
      then 'PASS' else 'FAIL' end || ' the new event and the status change are logged');
    res := res || (case when (v_json ->> 'invited')::int = 3
      and (select array_agg(user_id order by user_id) from public.invite_tokens where event_id = e1)
        = (select array_agg(x order by x) from unnest(array[y1, y2, y5]) x)
      then 'PASS' else 'FAIL' end || ' invites go to followers who turned invites on (author, voter, merged)');
    res := res || (case when not exists (select 1 from public.invite_tokens where event_id = e1 and user_id in (y3, y4, y6))
      then 'PASS' else 'FAIL' end || ' no invite without the switch on, and none to people who do not follow the idea');
    res := res || (case when (select count(*) from public.email_outbox where kind = 'event_invite' and payload ->> 'event' = e1::text and status = 'queued') = 3
      and (select bool_and(payload = jsonb_build_object('event', e1::text) and send_after <= now())
           from public.email_outbox where kind = 'event_invite' and payload ->> 'event' = e1::text)
      then 'PASS' else 'FAIL' end || ' one invite email per person is queued at once, with the event id only');
    res := res || (case when (select expires_at from public.invite_tokens where event_id = e1 and user_id = y1) = v_start::timestamptz
      then 'PASS' else 'FAIL' end || ' answer links expire when the event starts');
    res := res || (case when exists (select 1 from public.email_outbox where user_id = y3 and kind = 'status_digest'
        and status = 'queued' and payload -> 'items' @> jsonb_build_array(jsonb_build_object('idea', ia::text, 'to', 'planned')))
      then 'PASS' else 'FAIL' end || ' voters who want status emails get Planerad in their digest');

    -- A second event for the same idea, and a standalone event -----------------------------------------
    v_json := public.mod_save_event(modr, null, jsonb_build_object('idea', ia, 'title', 'Bowling igen', 'starts_at', (now() + interval '20 days')::text));
    e2 := (v_json ->> 'id')::uuid;
    res := res || (case when v_json ->> 'result' = 'ok' and (v_json ->> 'invited')::int = 3
      and (select status from public.ideas where id = ia) = 'planned'
      and (select count(*) from public.moderation_log where action = 'status' and target_id = ia) = 1
      then 'PASS' else 'FAIL' end || ' a Planerad idea can get one more event, with new invites');
    v_json := public.mod_save_event(modr, null, jsonb_build_object('title', 'Ungdomsrådets möte', 'starts_at', (now() + interval '5 days')::text));
    e3 := (v_json ->> 'id')::uuid;
    res := res || (case when v_json ->> 'result' = 'ok' and (v_json ->> 'invited')::int = 0
      and not exists (select 1 from public.invite_tokens where event_id = e3)
      and (select idea_id from public.events where id = e3) is null
      then 'PASS' else 'FAIL' end || ' a standalone event sends no invites');

    -- Editing (plan Q2-3, Q2-4) ------------------------------------------------------------------------
    v_json := public.mod_save_event(modr, e1, jsonb_build_object(
      'idea', ib, 'title', 'Bowling, ny tid', 'place', 'Brommaplan', 'starts_at', (now() + interval '11 days')::text));
    res := res || (case when v_json ->> 'result' = 'ok'
      and (select title from public.events where id = e1) = 'Bowling, ny tid'
      and (select idea_id from public.events where id = e1) = ia
      and (select ends_at from public.events where id = e1) is null
      and (select description from public.events where id = e1) is null
      then 'PASS' else 'FAIL' end || ' editing changes the texts and time but never the idea');
    res := res || (case when (select bool_and(expires_at = now() + interval '11 days') from public.invite_tokens where event_id = e1)
      and exists (select 1 from public.moderation_log where action = 'event_edit' and target_id = e1)
      and (select count(*) from public.email_outbox where kind = 'event_invite' and payload ->> 'event' = e1::text) = 3
      then 'PASS' else 'FAIL' end || ' editing moves the link expiry, is logged and sends no new invite');
    res := res || (case when public.mod_save_event(modr, gen_random_uuid(), jsonb_build_object('title', 'X', 'starts_at', v_start)) ->> 'result' = 'gone'
      then 'PASS' else 'FAIL' end || ' editing an unknown event answers gone');

    -- RSVP in the app (plan Q1-5) ----------------------------------------------------------------------
    v_text := public.rsvp_set(y4, e1, 'yes');
    res := res || (case when v_text = 'ok' and (select answer from public.rsvps where event_id = e1 and user_id = y4) = 'yes'
      then 'PASS' else 'FAIL' end || ' a youth account can answer Ja in the app');
    v_text := public.rsvp_set(y4, e1, 'no');
    res := res || (case when v_text = 'ok' and (select answer from public.rsvps where event_id = e1 and user_id = y4) = 'no'
      and (select count(*) from public.rsvps where event_id = e1 and user_id = y4) = 1
      then 'PASS' else 'FAIL' end || ' the answer can be changed, one row per person');
    res := res || (case when public.rsvp_set(modr, e1, 'yes') = 'not_allowed' and public.rsvp_set(gen_random_uuid(), e1, 'yes') = 'not_allowed'
      then 'PASS' else 'FAIL' end || ' staff and unknown accounts cannot answer');
    res := res || (case when public.rsvp_set(y4, e1, 'maybe') = 'invalid' and public.rsvp_set(y4, e1, null) = 'invalid'
      then 'PASS' else 'FAIL' end || ' only Ja or Nej');
    res := res || (case when public.rsvp_set(y4, gen_random_uuid(), 'yes') = 'closed'
      then 'PASS' else 'FAIL' end || ' answering an unknown event is refused');

    -- Answering from the email (plan Q1-8, Q2-7) -------------------------------------------------------
    select token into v_token from public.invite_tokens where event_id = e1 and user_id = y1;
    select state into v_text from public.invite_lookup(v_token);
    res := res || (case when v_text = 'ok'
      and (select title from public.invite_lookup(v_token)) = 'Bowling, ny tid'
      and (select answer from public.invite_lookup(v_token)) is null
      then 'PASS' else 'FAIL' end || ' an unused link shows the event');
    v_text := public.rsvp_by_token(v_token, 'yes');
    res := res || (case when v_text = 'ok'
      and (select answer from public.rsvps where event_id = e1 and user_id = y1) = 'yes'
      and (select used_at from public.invite_tokens where token = v_token) is not null
      then 'PASS' else 'FAIL' end || ' the Ja link saves the answer and is used up');
    res := res || (case when public.rsvp_by_token(v_token, 'no') = 'used'
      and (select answer from public.rsvps where event_id = e1 and user_id = y1) = 'yes'
      and (select state from public.invite_lookup(v_token)) = 'used'
      and (select answer from public.invite_lookup(v_token)) = 'yes'
      then 'PASS' else 'FAIL' end || ' a used link changes nothing');
    v_text := public.rsvp_set(y1, e1, 'no');
    res := res || (case when v_text = 'ok' and (select answer from public.rsvps where event_id = e1 and user_id = y1) = 'no'
      then 'PASS' else 'FAIL' end || ' after the link the answer can still be changed in the app');
    res := res || (case when public.rsvp_by_token(gen_random_uuid(), 'yes') = 'gone'
      and not exists (select 1 from public.invite_lookup(gen_random_uuid()))
      and public.rsvp_by_token(v_token, 'maybe') = 'invalid'
      then 'PASS' else 'FAIL' end || ' an unknown link or answer is refused');
    select token into v_token2 from public.invite_tokens where event_id = e1 and user_id = y2;
    res := res || (case when (select e.token from public.invite_email(y2, e1) e) = v_token2
      and not exists (select 1 from public.invite_email(y1, e1))
      and not exists (select 1 from public.invite_email(y4, e1))
      then 'PASS' else 'FAIL' end || ' the sender gets the link only while it can be used');

    -- Counts for moderators (decision Q22) -------------------------------------------------------------
    perform public.rsvp_set(y6, e1, 'yes');
    select * into r from public.mod_event_list() l where l.id = e1;
    res := res || (case when r.yes_count = 1 and r.no_count = 2 and r.invited = 3 and r.no_answer = 2
      and r.idea_short_id = (select short_id from public.ideas where id = ia) and r.idea_status = 'planned' and r.idea_public
      then 'PASS' else 'FAIL' end || ' the list counts Ja, Nej, invited and Inget svar');
    res := res || (case when (select l.invited from public.mod_event_list() l where l.id = e3) = 0
      then 'PASS' else 'FAIL' end || ' a standalone event has no invited people');

    -- Cancelling (plan Q2-5, Q2-6) ---------------------------------------------------------------------
    select token into v_token from public.invite_tokens where event_id = e2 and user_id = y2;
    v_text := public.mod_cancel_event(modr, e2);
    res := res || (case when v_text = 'ok' and (select cancelled_at from public.events where id = e2) is not null
      and (select status from public.ideas where id = ia) = 'planned'
      then 'PASS' else 'FAIL' end || ' cancelling one of two events keeps the idea Planerad');
    res := res || (case when not exists (select 1 from public.email_outbox where kind = 'event_invite'
        and payload ->> 'event' = e2::text and status = 'queued')
      and exists (select 1 from public.email_outbox where kind = 'event_invite' and payload ->> 'event' = e1::text and status = 'queued')
      and exists (select 1 from public.moderation_log where action = 'event_cancel' and target_id = e2)
      then 'PASS' else 'FAIL' end || ' cancelling stops only that event''s queued invites and is logged');
    res := res || (case when public.rsvp_by_token(v_token, 'yes') = 'gone' and (select state from public.invite_lookup(v_token)) = 'gone'
      and public.rsvp_set(y2, e2, 'yes') = 'closed' and not exists (select 1 from public.invite_email(y2, e2))
      then 'PASS' else 'FAIL' end || ' a cancelled event takes no answers');
    res := res || (case when not exists (select 1 from public.public_events where id = e2)
      and exists (select 1 from public.public_events where id = e1)
      then 'PASS' else 'FAIL' end || ' a cancelled event leaves the public list');
    res := res || (case when public.mod_save_event(modr, e2, jsonb_build_object('title', 'X', 'starts_at', v_start)) ->> 'result' = 'closed'
      and public.mod_cancel_event(modr, e2) = 'already' and public.mod_cancel_event(modr, gen_random_uuid()) = 'gone'
      then 'PASS' else 'FAIL' end || ' a cancelled event cannot be edited or cancelled again');
    v_text := public.mod_cancel_event(modr, e1);
    res := res || (case when v_text = 'ok' and (select status from public.ideas where id = ia) = 'accepted'
      and exists (select 1 from public.moderation_log where action = 'status' and target_id = ia and reason = 'accepted')
      then 'PASS' else 'FAIL' end || ' cancelling the last event sets the idea back to Antagen');
    res := res || (case when not exists (select 1 from public.email_outbox where user_id = y3 and kind = 'status_digest' and status = 'queued'
        and payload -> 'items' @> jsonb_build_array(jsonb_build_object('idea', ia::text)))
      then 'PASS' else 'FAIL' end || ' Planerad and back the same day leaves nothing in the digest');

    -- Emails when an event changes or is cancelled (plan Q5) ------------------------------------------
    -- A standalone event: y1 and y2 (event emails on) answer Ja, y3 (event emails off) and y4 (nothing on)
    -- answer Ja too, y5 (on) answers Nej, y6 (on) does not answer.
    v_json := public.mod_save_event(modr, null, jsonb_build_object('title', 'Filmkväll', 'place', 'Kulan',
      'starts_at', (now() + interval '8 days')::text, 'ends_at', (now() + interval '8 days 2 hours')::text));
    e5 := (v_json ->> 'id')::uuid;
    perform public.rsvp_set(y1, e5, 'yes');
    perform public.rsvp_set(y2, e5, 'yes');
    perform public.rsvp_set(y3, e5, 'yes');
    perform public.rsvp_set(y4, e5, 'yes');
    perform public.rsvp_set(y5, e5, 'no');
    select starts_at into v_ts from public.events where id = e5;
    v_json := public.mod_save_event(modr, e5, jsonb_build_object('title', 'Filmkväll, ny titel', 'description', 'Popcorn',
      'place', 'Kulan', 'starts_at', v_ts::text, 'ends_at', (v_ts + interval '2 hours')::text));
    res := res || (case when v_json ->> 'result' = 'ok' and (v_json ->> 'notified')::int = 0
      and not exists (select 1 from public.email_outbox where kind = 'event_change' and payload ->> 'event' = e5::text)
      then 'PASS' else 'FAIL' end || ' changing only the title or description sends no email');
    v_json := public.mod_save_event(modr, e5, jsonb_build_object('title', 'Filmkväll, ny titel', 'description', 'Popcorn',
      'place', 'Mariehälls fritidsgård', 'starts_at', v_ts::text, 'ends_at', (v_ts + interval '2 hours')::text));
    res := res || (case when (v_json ->> 'notified')::int = 2
      and (select array_agg(user_id order by user_id) from public.email_outbox
           where kind = 'event_change' and status = 'queued' and payload ->> 'event' = e5::text)
        = (select array_agg(x order by x) from unnest(array[y1, y2]) x)
      and (select bool_and(payload ->> 'change' = 'changed' and send_after = now() + interval '10 minutes'
             and not (payload ? 'email')) from public.email_outbox
           where kind = 'event_change' and status = 'queued' and payload ->> 'event' = e5::text)
      then 'PASS' else 'FAIL' end || ' a new place emails only Ja answers with event emails on, after 10 minutes');
    v_json := public.mod_save_event(modr, e5, jsonb_build_object('title', 'Filmkväll, ny titel', 'place', 'Mariehälls fritidsgård',
      'starts_at', (v_ts + interval '1 hour')::text));
    res := res || (case when (v_json ->> 'notified')::int = 2
      and (select count(*) from public.email_outbox where kind = 'event_change' and status = 'queued' and payload ->> 'event' = e5::text) = 2
      and (select count(*) from public.email_outbox where kind = 'event_change' and status = 'cancelled' and payload ->> 'event' = e5::text) = 2
      then 'PASS' else 'FAIL' end || ' a new time (or a removed end) replaces the waiting email, one per person');
    res := res || (case when (select c.place from public.event_change_email(y1, e5, 'changed') c) = 'Mariehälls fritidsgård'
      and (select c.starts_at from public.event_change_email(y1, e5, 'changed') c) = v_ts + interval '1 hour'
      and not exists (select 1 from public.event_change_email(y1, e5, 'cancelled'))
      and not exists (select 1 from public.event_change_email(y3, e5, 'changed'))
      and not exists (select 1 from public.event_change_email(y5, e5, 'changed'))
      and not exists (select 1 from public.event_change_email(y6, e5, 'changed'))
      then 'PASS' else 'FAIL' end || ' the sender gets the event as it is now, only for Ja answers');
    perform public.rsvp_set(y2, e5, 'no');
    res := res || (case when not exists (select 1 from public.event_change_email(y2, e5, 'changed'))
      then 'PASS' else 'FAIL' end || ' answering Nej before the email goes means it is not sent');
    v_json := public.mod_save_event(modr, e5, jsonb_build_object('title', 'Filmkväll, ny titel', 'place', 'Mariehälls fritidsgård',
      'starts_at', (now() + interval '5 minutes')::text));
    res := res || (case when (v_json ->> 'notified')::int = 1
      and (select send_after from public.email_outbox where kind = 'event_change' and status = 'queued' and payload ->> 'event' = e5::text) = now()
      then 'PASS' else 'FAIL' end || ' an event moved close to now emails at once');
    v_text := public.mod_cancel_event(modr, e5);
    res := res || (case when v_text = 'ok'
      and (select count(*) from public.email_outbox where kind = 'event_change' and status = 'queued' and payload ->> 'event' = e5::text) = 1
      and (select payload ->> 'change' from public.email_outbox where kind = 'event_change' and status = 'queued' and payload ->> 'event' = e5::text) = 'cancelled'
      and (select user_id from public.email_outbox where kind = 'event_change' and status = 'queued' and payload ->> 'event' = e5::text) = y1
      and (select send_after from public.email_outbox where kind = 'event_change' and status = 'queued' and payload ->> 'event' = e5::text) <= now()
      then 'PASS' else 'FAIL' end || ' cancelling replaces the waiting change email with one cancel email per Ja answer');
    res := res || (case when exists (select 1 from public.event_change_email(y1, e5, 'cancelled'))
      and not exists (select 1 from public.event_change_email(y1, e5, 'changed'))
      then 'PASS' else 'FAIL' end || ' a change email is not sent for a cancelled event, the cancel email is');
    perform public.save_notification_prefs(y1, true, false, false);
    res := res || (case when not exists (select 1 from public.event_change_email(y1, e5, 'cancelled'))
      then 'PASS' else 'FAIL' end || ' turning event emails off means the waiting email is not sent');
    perform public.save_notification_prefs(y1, true, false, true);
    begin
      perform public.queue_event_change(e5, 'maybe', now());
      res := res || 'FAIL queue_event_change accepts an unknown change'::text;
    exception when invalid_parameter_value then
      res := res || 'PASS queue_event_change refuses an unknown change'::text;
    end;

    -- Started events (plan Q2-6) -----------------------------------------------------------------------
    v_json := public.mod_save_event(modr, null, jsonb_build_object('idea', ia, 'title', 'Bowling, tredje', 'starts_at', v_start));
    e4 := (v_json ->> 'id')::uuid;
    select token into v_token from public.invite_tokens where event_id = e4 and user_id = y5;
    update public.events set starts_at = now() - interval '1 hour', ends_at = null where id = e4;
    res := res || (case when public.rsvp_set(y4, e4, 'yes') = 'closed' and public.rsvp_by_token(v_token, 'yes') = 'expired'
      and (select state from public.invite_lookup(v_token)) = 'expired'
      then 'PASS' else 'FAIL' end || ' a started event takes no answers, in the app or by link');
    res := res || (case when public.mod_save_event(modr, e4, jsonb_build_object('title', 'X', 'starts_at', v_start)) ->> 'result' = 'closed'
      and public.mod_cancel_event(modr, e4) = 'closed'
      then 'PASS' else 'FAIL' end || ' a started event cannot be edited or cancelled');

    -- Klar with the outcome text (decision Q13, plan Q1-4) -----------------------------------------------
    res := res || (case when public.mod_set_status(modr, ic, 'planned', null, null) = 'invalid'
      then 'PASS' else 'FAIL' end || ' Planerad cannot be set by hand');
    res := res || (case when public.mod_set_status(modr, ic, 'done', null, null) = 'invalid'
      and public.mod_set_status(modr, ic, 'done', null, null, 17, 'Europe/Stockholm', '   ', 'x') = 'invalid'
      and public.mod_set_status(modr, ic, 'done', null, null, 17, 'Europe/Stockholm', repeat('o', 281), null) = 'invalid'
      then 'PASS' else 'FAIL' end || ' Klar needs an outcome text of at most 280 characters');
    res := res || (case when public.mod_set_status(modr, ib, 'done', null, null, 17, 'Europe/Stockholm', 'Det blev av', null) = 'invalid'
      then 'PASS' else 'FAIL' end || ' only Antagen, Planerad or Klar ideas can be marked Klar');
    v_text := public.mod_set_status(modr, ic, 'done', null, null, 17, 'Europe/Stockholm', ' Filmkvällen blev av i november. ', 'Movie night happened.');
    res := res || (case when v_text = 'ok'
      and (select status from public.ideas where id = ic) = 'done'
      and (select outcome from public.ideas where id = ic) = 'Filmkvällen blev av i november.'
      and (select outcome_en from public.ideas where id = ic) = 'Movie night happened.'
      and exists (select 1 from public.public_ideas where id = ic and status = 'done' and outcome is not null)
      then 'PASS' else 'FAIL' end || ' Klar saves the outcome text, shown on the public idea');
    v_text := public.mod_set_status(modr, ic, 'done', null, null, 17, 'Europe/Stockholm', 'Ny text', null);
    res := res || (case when v_text = 'ok' and (select outcome from public.ideas where id = ic) = 'Ny text'
      and (select outcome_en from public.ideas where id = ic) is null
      and public.mod_set_status(modr, ic, 'done', null, null, 17, 'Europe/Stockholm', 'Ny text', null) = 'unchanged'
      then 'PASS' else 'FAIL' end || ' the outcome of a Klar idea can be edited');
    v_text := public.mod_set_status(modr, ic, 'accepted', null, null, 17, 'Europe/Stockholm', 'ignored', null);
    res := res || (case when v_text = 'ok' and (select outcome from public.ideas where id = ic) is null
      then 'PASS' else 'FAIL' end || ' leaving Klar clears the outcome');
    v_text := public.mod_set_status(modr, ia, 'done', null, null, 17, 'Europe/Stockholm', 'Bowlingen blev av.', null);
    res := res || (case when v_text = 'ok' and (select status from public.ideas where id = ia) = 'done'
      then 'PASS' else 'FAIL' end || ' an idea with an event can be marked Klar');
    begin
      v_text := public.mod_set_status(modr, ib, 'accepted', null, null);
      res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' the phase 9 way of calling still works');
    exception when others then
      res := res || ('FAIL the phase 9 way of calling stopped working: ' || sqlerrm);
    end;

    -- Switches and unsubscribing -----------------------------------------------------------------------
    v_json := public.mod_save_event(modr, null, jsonb_build_object('idea', ib, 'title', 'Ny idé, event', 'starts_at', v_start));
    res := res || (case when (v_json ->> 'invited')::int = 0
      then 'PASS' else 'FAIL' end || ' an idea without followers who want invites sends none');
    perform public.save_notification_prefs(y5, false, false, false);
    res := res || (case when not exists (select 1 from public.email_outbox where user_id = y5 and kind = 'event_invite' and status = 'queued')
      then 'PASS' else 'FAIL' end || ' turning invites off cancels queued invites');
    perform public.unsubscribe_by_token((select unsubscribe_token from public.notification_prefs where user_id = y2));
    res := res || (case when not exists (select 1 from public.email_outbox where user_id = y2 and kind = 'event_invite' and status = 'queued')
      then 'PASS' else 'FAIL' end || ' unsubscribing cancels queued invites');

    -- Own answers and deleted accounts -----------------------------------------------------------------
    v_json := public.mod_save_event(modr, null, jsonb_build_object('title', 'Öppet hus', 'starts_at', v_start));
    perform public.rsvp_set(y6, (v_json ->> 'id')::uuid, 'yes');
    perform public.rsvp_set(y4, (v_json ->> 'id')::uuid, 'no');
    perform set_config('request.jwt.claim.sub', y6::text, true);
    select count(*) into v_int from public.my_rsvps;
    res := res || (case when v_int = (select count(*) from public.rsvps where user_id = y6)
      and not exists (select 1 from public.my_rsvps m where m.answer = 'no')
      then 'PASS' else 'FAIL' end || ' my_rsvps shows only the person''s own answers');
    perform set_config('request.jwt.claim.sub', '', true);
    delete from auth.users where id = y1;
    res := res || (case when not exists (select 1 from public.rsvps where user_id = y1)
      and not exists (select 1 from public.invite_tokens where user_id = y1)
      then 'PASS' else 'FAIL' end || ' a deleted account takes its answers and links with it');

    -- Table rules ----------------------------------------------------------------------------------------
    begin
      insert into public.events (title, starts_at, ends_at) values ('Baklänges', now() + interval '2 days', now() + interval '1 day');
      res := res || 'FAIL the table accepts an end before the start'::text;
    exception when check_violation then
      res := res || 'PASS the table refuses an end before the start'::text;
    end;
    begin
      update public.ideas set outcome = repeat('o', 281) where id = ic;
      res := res || 'FAIL the table accepts an outcome over 280 characters'::text;
    exception when check_violation then
      res := res || 'PASS the table refuses an outcome over 280 characters'::text;
    end;
    begin
      insert into public.invite_tokens (event_id, user_id, expires_at) values (e3, y6, now() + interval '1 day');
      insert into public.invite_tokens (event_id, user_id, expires_at) values (e3, y6, now() + interval '1 day');
      res := res || 'FAIL two links for the same person and event'::text;
    exception when unique_violation then
      res := res || 'PASS one link per person and event'::text;
    end;

    -- Grants ------------------------------------------------------------------------------------------
    for r in
      select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'mod_set_status', 'mod_save_event', 'mod_cancel_event', 'mod_event_list', 'rsvp_set', 'invite_lookup',
        'rsvp_by_token', 'invite_email', 'queue_event_change', 'event_change_email')
    loop
      if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then
        res := res || ('FAIL ' || r.proname || ' can be called by anon or authenticated');
      end if;
    end loop;
    res := res || 'PASS grant check finished (any FAIL rows above name a function)'::text;
    res := res || (case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'mod_set_status') = 1
      and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'mod_save_event') = 1
      then 'PASS' else 'FAIL' end || ' only one version of mod_set_status and mod_save_event exists');
    res := res || (case when not has_table_privilege('anon', 'public.rsvps', 'select')
      and not has_table_privilege('authenticated', 'public.rsvps', 'select')
      and not has_table_privilege('anon', 'public.invite_tokens', 'select')
      and not has_table_privilege('authenticated', 'public.invite_tokens', 'select')
      then 'PASS' else 'FAIL' end || ' answers and links cannot be read from the browser roles');

    raise exception 'phase10-rollback';
  exception when others then
    if sqlerrm <> 'phase10-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase10_checks();
