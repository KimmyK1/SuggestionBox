-- Checks for questions, polls and info posts (phase 8). Run in the SQL editor after phase-8.sql.
-- Everything is rolled back at the end: nothing stays in the database. The result is one row per check,
-- PASS or FAIL. Rules: docs/plan.md, section O.

create or replace function pg_temp.phase8_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  u uuid[];
  modr uuid; gone_mod uuid; y1 uuid; y2 uuid; y3 uuid;
  p_choice uuid; p_scale uuid; p_text uuid; p_info uuid; p_council uuid; p_sched uuid; p_draft uuid;
  v_json jsonb;
  v_text text;
  v_int int;
  v_bool boolean;
  v_ts timestamptz;
  r record;
  base jsonb := jsonb_build_object('source', 'kom', 'title', 'Vad tycker du om parken?');
begin
  begin
    with made as (
      insert into auth.users (id, email, aud, role)
      select gen_random_uuid(), 'phase8-check-' || g || '@example.invalid', 'authenticated', 'authenticated'
      from generate_series(1, 5) g
      returning id
    )
    select array_agg(id) into u from made;
    modr := u[1]; gone_mod := u[2]; y1 := u[3]; y2 := u[4]; y3 := u[5];
    update public.profiles set role = 'moderator', display_name = 'Check Mod' where id = modr;
    update public.profiles set role = 'moderator', active = false where id = gone_mod;

    -- Creating -----------------------------------------------------------------------------------------
    v_json := public.mod_save_post(modr, null, base || jsonb_build_object(
      'kind', 'poll', 'answer_type', 'choice', 'closes_at', (now() + interval '5 days')::text,
      'options', '[{"sv":"Ja","en":"Yes"},{"sv":"Nej","en":null},{"sv":"Vet inte","en":null}]'::jsonb));
    p_choice := (v_json ->> 'id')::uuid;
    select status into v_text from public.posts where id = p_choice;
    res := res || (case when v_json ->> 'result' = 'ok' and v_text = 'draft' then 'PASS' else 'FAIL' end || ' a new post is a draft');
    res := res || (case when exists (select 1 from public.moderation_log where action = 'post_create' and target_id = p_choice and actor_id = modr)
      then 'PASS' else 'FAIL' end || ' creating is logged');
    res := res || (case when not exists (select 1 from public.public_posts where id = p_choice)
      then 'PASS' else 'FAIL' end || ' a draft is not public');

    begin
      v_json := public.mod_save_post(gone_mod, null, base || '{"kind":"info"}'::jsonb);
      res := res || 'FAIL a deactivated moderator can create a post'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a deactivated moderator cannot create a post'::text;
    end;
    begin
      v_json := public.mod_save_post(y1, null, base || '{"kind":"info"}'::jsonb);
      res := res || 'FAIL a youth account can create a post'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot create a post'::text;
    end;

    v_json := public.mod_save_post(modr, null, base || '{"kind":"nonsense"}'::jsonb);
    res := res || (case when v_json ->> 'result' = 'invalid' then 'PASS' else 'FAIL' end || ' an unknown kind is refused');
    v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'poll', 'answer_type', 'scale',
      'opens_at', (now() + interval '2 days')::text, 'closes_at', (now() + interval '1 day')::text));
    res := res || (case when v_json ->> 'result' = 'invalid' then 'PASS' else 'FAIL' end || ' a deadline before the opening is refused');

    begin
      v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'poll', 'answer_type', 'choice',
        'options', '["Bara en"]'::jsonb));
      res := res || 'FAIL a choice poll with one option is stored'::text;
    exception when check_violation then
      res := res || 'PASS a choice poll needs at least 2 options'::text;
    end;
    begin
      v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'poll', 'answer_type', 'choice',
        'options', '["1","2","3","4","5","6","7"]'::jsonb));
      res := res || 'FAIL a choice poll with 7 options is stored'::text;
    exception when check_violation then
      res := res || 'PASS a choice poll has at most 6 options'::text;
    end;
    begin
      v_json := public.mod_save_post(modr, null, jsonb_build_object('kind', 'info', 'source', 'kom', 'title', repeat('a', 141)));
      res := res || 'FAIL a title over 140 characters is stored'::text;
    exception when check_violation then
      res := res || 'PASS a title is at most 140 characters'::text;
    end;
    v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'info', 'answer_type', 'text',
      'options', '["a","b"]'::jsonb, 'body', 'Fritidsgården har stängt på juldagen.', 'closes_at', (now() + interval '3 days')::text));
    p_info := (v_json ->> 'id')::uuid;
    select answer_type is null and options is null into v_bool from public.posts where id = p_info;
    res := res || (case when v_bool then 'PASS' else 'FAIL' end || ' an info post never stores an answer type or options');

    -- Publishing -------------------------------------------------------------------------------------
    v_text := public.mod_publish_post(modr, p_choice);
    select status, opens_at into v_text, v_ts from public.posts where id = p_choice;
    res := res || (case when v_text = 'published' and v_ts is not null and v_ts <= now() then 'PASS' else 'FAIL' end
      || ' publishing without an opening time opens it now');
    res := res || (case when exists (select 1 from public.public_posts where id = p_choice) then 'PASS' else 'FAIL' end || ' a published post is public');
    v_text := public.mod_publish_post(modr, p_choice);
    res := res || (case when v_text = 'gone' then 'PASS' else 'FAIL' end || ' publishing twice is refused');

    v_json := public.mod_save_post(modr, null, base || '{"kind":"poll","answer_type":"text"}'::jsonb);
    p_text := (v_json ->> 'id')::uuid;
    v_text := public.mod_publish_post(modr, p_text);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' publishing without a deadline is refused');
    update public.posts set closes_at = now() + interval '4 days' where id = p_text;
    v_text := public.mod_publish_post(modr, p_text);
    res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' a text poll with a deadline is published');

    v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'poll', 'answer_type', 'scale',
      'scale_low', 'Inte alls', 'scale_high', 'Jättemycket', 'scale_low_en', 'Not at all',
      'closes_at', (now() + interval '6 days')::text));
    p_scale := (v_json ->> 'id')::uuid;
    v_text := public.mod_publish_post(modr, p_scale);
    v_text := public.mod_publish_post(modr, p_info);

    v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'poll', 'answer_type', 'scale',
      'opens_at', (now() + interval '2 days')::text, 'closes_at', (now() + interval '9 days')::text));
    p_sched := (v_json ->> 'id')::uuid;
    v_text := public.mod_publish_post(modr, p_sched);
    select opens_at > now() into v_bool from public.posts where id = p_sched;
    res := res || (case when v_text = 'ok' and v_bool and not exists (select 1 from public.public_posts where id = p_sched)
      then 'PASS' else 'FAIL' end || ' a scheduled post is not public before it opens');

    v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'poll', 'answer_type', 'scale',
      'opens_at', (now() - interval '3 days')::text, 'closes_at', (now() - interval '1 day')::text));
    p_draft := (v_json ->> 'id')::uuid;
    v_text := public.mod_publish_post(modr, p_draft);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a post whose deadline passed cannot be published');

    -- Answering --------------------------------------------------------------------------------------
    v_text := public.answer_post(y1, p_choice, 1, null, null, null);
    res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' a youth account answers a choice poll');
    v_text := public.answer_post(y1, p_choice, 0, null, null, null);
    select choice_index into v_int from public.answers where post_id = p_choice and user_id = y1;
    res := res || (case when v_text = 'already' and v_int = 1 then 'PASS' else 'FAIL' end || ' a second answer is refused and the first stays (Q7)');
    v_text := public.answer_post(y2, p_choice, 3, null, null, null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' an option number past the last option is refused');
    v_text := public.answer_post(y2, p_choice, -1, null, null, null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a negative option number is refused');
    v_text := public.answer_post(y2, p_choice, null, 3, null, null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a scale value on a choice poll is refused');
    v_text := public.answer_post(y2, p_scale, null, 6, null, null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a scale value of 6 is refused');
    v_text := public.answer_post(y2, p_scale, null, 0, null, null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a scale value of 0 is refused');
    v_text := public.answer_post(y2, p_scale, null, 4, null, null);
    res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' a scale answer of 4 is stored');
    v_text := public.answer_post(y2, p_text, null, null, '   ', null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' an empty text answer is refused');
    v_text := public.answer_post(y2, p_text, null, null, repeat('a', 301), null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a text answer over 300 characters is refused');
    v_text := public.answer_post(y2, p_text, null, null, 'Ring mig på 070 123 45 67', 'phone');
    select matched_rule into v_text from public.answers where post_id = p_text and user_id = y2;
    res := res || (case when v_text = 'phone' then 'PASS' else 'FAIL' end || ' a text answer keeps the hold rule mark');
    v_text := public.answer_post(y3, p_choice, 0, null, null, 'phone');
    select matched_rule into v_text from public.answers where post_id = p_choice and user_id = y3;
    res := res || (case when v_text is null then 'PASS' else 'FAIL' end || ' only text answers carry a hold rule mark');
    v_text := public.answer_post(modr, p_choice, 0, null, null, null);
    res := res || (case when v_text = 'not_allowed' then 'PASS' else 'FAIL' end || ' staff cannot answer');
    update public.profiles set active = false where id = y3;
    v_text := public.answer_post(y3, p_scale, null, 2, null, null);
    res := res || (case when v_text = 'not_allowed' then 'PASS' else 'FAIL' end || ' an inactive account cannot answer');
    update public.profiles set active = true where id = y3;
    v_text := public.answer_post(y1, p_info, null, null, 'Hej', null);
    res := res || (case when v_text = 'closed' then 'PASS' else 'FAIL' end || ' an info post cannot be answered');
    v_text := public.answer_post(y1, p_sched, null, 3, null, null);
    res := res || (case when v_text = 'closed' then 'PASS' else 'FAIL' end || ' a scheduled poll cannot be answered before it opens');
    v_text := public.answer_post(y1, p_draft, null, 3, null, null);
    res := res || (case when v_text = 'closed' then 'PASS' else 'FAIL' end || ' a draft cannot be answered');
    v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'council_question', 'closes_at', (now() + interval '5 days')::text));
    p_council := (v_json ->> 'id')::uuid;
    v_text := public.mod_publish_post(modr, p_council);
    v_text := public.answer_post(y1, p_council, null, null, 'Hej', null);
    res := res || (case when v_text = 'closed' then 'PASS' else 'FAIL' end || ' a council question is answered with an idea, not here');

    -- Results visibility (plan O1-18) ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', y1::text, true);
    select coalesce(sum(answers), 0) into v_int from public.public_poll_results where post_id = p_choice;
    res := res || (case when v_int = 2 then 'PASS' else 'FAIL' end || ' someone who answered sees the counts of an open poll');
    select coalesce(sum(answers), 0) into v_int from public.public_poll_results where post_id = p_scale;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' someone who did not answer sees no counts of an open poll');
    perform set_config('request.jwt.claim.sub', '', true);
    select coalesce(sum(answers), 0) into v_int from public.public_poll_results where post_id = p_choice;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' signed out, an open poll shows no counts');
    select count(*) into v_int from public.public_poll_results where post_id = p_text;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' text answers are never in the public results');
    select coalesce(sum(answers), 0) into v_int from public.mod_poll_counts(p_choice);
    res := res || (case when v_int = 2 then 'PASS' else 'FAIL' end || ' moderators get the counts of an open poll');

    -- Editing after publishing -----------------------------------------------------------------------
    v_json := public.mod_save_post(modr, p_choice, base || jsonb_build_object('kind', 'poll', 'answer_type', 'choice',
      'closes_at', (now() + interval '5 days')::text,
      'options', '[{"sv":"Nej","en":null},{"sv":"Ja","en":null},{"sv":"Vet inte","en":null}]'::jsonb));
    res := res || (case when v_json ->> 'result' = 'locked' then 'PASS' else 'FAIL' end || ' answered options cannot be reordered');
    v_json := public.mod_save_post(modr, p_choice, base || jsonb_build_object('kind', 'poll', 'answer_type', 'choice',
      'closes_at', (now() + interval '5 days')::text,
      'options', '[{"sv":"Ja","en":"Yes"},{"sv":"Nej","en":"No"},{"sv":"Vet inte","en":"Not sure"}]'::jsonb));
    select options -> 1 ->> 'en' into v_text from public.posts where id = p_choice;
    res := res || (case when v_json ->> 'result' = 'ok' and v_text = 'No' then 'PASS' else 'FAIL' end || ' English option texts can be added after answers');
    v_json := public.mod_save_post(modr, p_choice, base || jsonb_build_object('kind', 'poll', 'answer_type', 'scale',
      'closes_at', (now() + interval '5 days')::text));
    res := res || (case when v_json ->> 'result' = 'locked' then 'PASS' else 'FAIL' end || ' the answer type cannot change after publishing');
    v_json := public.mod_save_post(modr, p_choice, base || jsonb_build_object('kind', 'info', 'closes_at', (now() + interval '5 days')::text));
    res := res || (case when v_json ->> 'result' = 'locked' then 'PASS' else 'FAIL' end || ' the kind cannot change after publishing');
    select opens_at into v_ts from public.posts where id = p_choice;
    v_json := public.mod_save_post(modr, p_choice, base || jsonb_build_object('kind', 'poll', 'answer_type', 'choice',
      'title', 'Vad tycker du om parken nu?', 'opens_at', (now() + interval '1 day')::text, 'closes_at', (now() + interval '8 days')::text,
      'options', '[{"sv":"Ja","en":"Yes"},{"sv":"Nej","en":"No"},{"sv":"Vet inte","en":"Not sure"}]'::jsonb));
    select opens_at = v_ts and closes_at > now() + interval '7 days' and title = 'Vad tycker du om parken nu?' into v_bool
    from public.posts where id = p_choice;
    res := res || (case when v_json ->> 'result' = 'ok' and v_bool then 'PASS' else 'FAIL' end
      || ' an open post keeps its opening time; the deadline and title can change');
    v_json := public.mod_save_post(modr, p_choice, base || jsonb_build_object('kind', 'poll', 'answer_type', 'choice',
      'closes_at', (now() - interval '1 hour')::text,
      'options', '[{"sv":"Ja","en":"Yes"},{"sv":"Nej","en":"No"},{"sv":"Vet inte","en":"Not sure"}]'::jsonb));
    res := res || (case when v_json ->> 'result' = 'invalid' then 'PASS' else 'FAIL' end || ' an open post cannot get a deadline in the past');
    res := res || (case when exists (select 1 from public.moderation_log where action = 'post_edit' and target_id = p_choice)
      then 'PASS' else 'FAIL' end || ' editing is logged');

    -- Closing ----------------------------------------------------------------------------------------
    v_text := public.mod_close_post(modr, p_sched);
    select status into v_text from public.posts where id = p_sched;
    res := res || (case when v_text = 'draft' then 'PASS' else 'FAIL' end || ' closing a scheduled post makes it a draft again');
    v_text := public.mod_close_post(modr, p_choice);
    select status, closes_at into v_text, v_ts from public.posts where id = p_choice;
    res := res || (case when v_text = 'closed' and v_ts <= now() then 'PASS' else 'FAIL' end || ' closing sets the status and moves the deadline to now');
    v_text := public.mod_close_post(modr, p_choice);
    res := res || (case when v_text = 'gone' then 'PASS' else 'FAIL' end || ' closing twice is refused');
    v_text := public.answer_post(y2, p_choice, 0, null, null, null);
    res := res || (case when v_text = 'closed' then 'PASS' else 'FAIL' end || ' a closed poll cannot be answered');
    perform set_config('request.jwt.claim.sub', '', true);
    select coalesce(sum(answers), 0) into v_int from public.public_poll_results where post_id = p_choice;
    res := res || (case when v_int = 2 then 'PASS' else 'FAIL' end || ' signed out, a closed poll shows its counts');
    v_json := public.mod_save_post(modr, p_choice, base || jsonb_build_object('kind', 'poll', 'answer_type', 'choice',
      'what_next', 'Det blev ja.', 'opens_at', (now() - interval '9 days')::text, 'closes_at', (now() + interval '9 days')::text,
      'options', '[{"sv":"Ja","en":"Yes"},{"sv":"Nej","en":"No"},{"sv":"Vet inte","en":"Not sure"}]'::jsonb));
    select closes_at <= now() and what_next = 'Det blev ja.' and status = 'closed' into v_bool from public.posts where id = p_choice;
    res := res || (case when v_json ->> 'result' = 'ok' and v_bool then 'PASS' else 'FAIL' end
      || ' a closed post keeps its dates; "Vad händer sen?" can still change');

    -- A poll whose deadline passed without closing by hand
    update public.posts set opens_at = now() - interval '3 days', closes_at = now() - interval '1 minute' where id = p_scale;
    v_text := public.answer_post(y3, p_scale, null, 2, null, null);
    res := res || (case when v_text = 'closed' then 'PASS' else 'FAIL' end || ' a poll past its deadline cannot be answered');
    perform set_config('request.jwt.claim.sub', '', true);
    select coalesce(sum(answers), 0) into v_int from public.public_poll_results where post_id = p_scale;
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' a poll past its deadline shows its counts to everyone');

    -- Deleting ---------------------------------------------------------------------------------------
    v_text := public.mod_delete_post(modr, p_choice);
    res := res || (case when v_text = 'in_use' and exists (select 1 from public.posts where id = p_choice)
      then 'PASS' else 'FAIL' end || ' a post with answers cannot be deleted');
    insert into public.ideas (author_id, title, category, visibility, published_at, prompt_id)
    values (y1, 'Mer att göra på helgerna', 'annat', 'public', now(), p_council);
    v_text := public.mod_delete_post(modr, p_council);
    res := res || (case when v_text = 'in_use' then 'PASS' else 'FAIL' end || ' a council question with linked ideas cannot be deleted');
    v_text := public.mod_delete_post(modr, p_info);
    res := res || (case when v_text = 'ok' and not exists (select 1 from public.posts where id = p_info) then 'PASS' else 'FAIL' end
      || ' a published post without answers can be deleted');
    select before_text into v_text from public.moderation_log where action = 'post_delete' and target_id = p_info;
    res := res || (case when v_text::jsonb ->> 'title' = 'Vad tycker du om parken?' then 'PASS' else 'FAIL' end || ' deleting is logged with the title');
    v_text := public.mod_delete_post(modr, p_sched);
    res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' a draft can be deleted');
    v_text := public.mod_delete_post(modr, p_sched);
    res := res || (case when v_text = 'gone' then 'PASS' else 'FAIL' end || ' deleting twice is refused');

    -- Hiding text answers (plan O4-3) ----------------------------------------------------------------
    v_text := public.mod_hide_answer(modr, (select id from public.answers where post_id = p_text and text_answer like 'Ring mig%'), 'nonsense', null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' an unknown hide reason is refused');
    begin
      v_text := public.mod_hide_answer(gone_mod, (select id from public.answers where post_id = p_text and text_answer like 'Ring mig%'), 'other', null);
      res := res || 'FAIL a deactivated moderator can hide an answer'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a deactivated moderator cannot hide an answer'::text;
    end;
    begin
      v_text := public.mod_hide_answer(y1, (select id from public.answers where post_id = p_text and text_answer like 'Ring mig%'), 'other', null);
      res := res || 'FAIL a youth account can hide an answer'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot hide an answer'::text;
    end;
    v_text := public.mod_hide_answer(modr, (select id from public.answers where post_id = p_text and text_answer like 'Ring mig%'), 'personal_details', '  Telefonnummer  ');
    select hidden_at is not null and hidden_by = modr and hidden_reason = 'personal_details' and hidden_note = 'Telefonnummer'
      into v_bool from public.answers where post_id = p_text and text_answer like 'Ring mig%';
    res := res || (case when v_text = 'ok' and v_bool then 'PASS' else 'FAIL' end || ' a text answer is hidden with its reason and note');
    select count(*) into v_int from public.moderation_log
      where action = 'answer_hide' and target_type = 'post' and target_id = p_text and actor_id = modr
        and reason = 'personal_details: Telefonnummer';
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' hiding is logged against the post with the reason');
    v_text := public.mod_hide_answer(modr, (select id from public.answers where post_id = p_text and text_answer like 'Ring mig%'), 'other', null);
    res := res || (case when v_text = 'gone' then 'PASS' else 'FAIL' end || ' hiding twice is refused');
    v_text := public.mod_hide_answer(modr, (select id from public.answers where post_id = p_choice limit 1), 'other', null);
    res := res || (case when v_text = 'gone' then 'PASS' else 'FAIL' end || ' only text answers can be hidden');
    begin
      update public.answers set hidden_at = null where post_id = p_text and text_answer like 'Ring mig%';
      res := res || 'FAIL a hidden answer can lose its time but keep its reason'::text;
    exception when check_violation then
      res := res || 'PASS a hidden answer always has both time and reason'::text;
    end;

    -- Visa igen, admins only (plan O4-3) ------------------------------------------------------------
    begin
      v_text := public.mod_unhide_answer(modr, (select id from public.answers where post_id = p_text and text_answer like 'Ring mig%'));
      res := res || 'FAIL a moderator can show a hidden answer again'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a moderator cannot show a hidden answer again'::text;
    end;
    update public.profiles set role = 'admin' where id = modr;
    v_text := public.mod_unhide_answer(modr, (select id from public.answers where post_id = p_text and text_answer like 'Ring mig%'));
    select hidden_at is null and hidden_by is null and hidden_reason is null and hidden_note is null
      into v_bool from public.answers where post_id = p_text and text_answer like 'Ring mig%';
    res := res || (case when v_text = 'ok' and v_bool then 'PASS' else 'FAIL' end || ' an admin can show a hidden answer again');
    select count(*) into v_int from public.moderation_log
      where action = 'answer_unhide' and target_type = 'post' and target_id = p_text and actor_id = modr;
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' showing again is logged against the post');
    select count(*) into v_int from public.moderation_log where action = 'answer_hide' and target_id = p_text;
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' the hide row stays in the log');
    v_text := public.mod_unhide_answer(modr, (select id from public.answers where post_id = p_text and text_answer like 'Ring mig%'));
    res := res || (case when v_text = 'gone' then 'PASS' else 'FAIL' end || ' showing an answer that is not hidden is refused');
    v_text := public.mod_hide_answer(modr, (select id from public.answers where post_id = p_text and text_answer like 'Ring mig%'), 'other', null);
    res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' an answer shown again can be hidden again');
    update public.profiles set role = 'moderator' where id = modr;

    -- Deleted accounts --------------------------------------------------------------------------------
    delete from auth.users where id = y2;
    select count(*) into v_int from public.answers where post_id = p_text and user_id is null and text_answer like 'Ring mig%';
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' answers stay, unlinked, when an account is deleted');

    -- Grants -----------------------------------------------------------------------------------------
    for r in
      select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'post_option_texts', 'mod_save_post', 'mod_publish_post', 'mod_close_post', 'mod_delete_post',
        'mod_poll_counts', 'answer_post', 'mod_hide_answer', 'mod_unhide_answer')
    loop
      if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then
        res := res || ('FAIL ' || r.proname || ' can be called by anon or authenticated');
      end if;
    end loop;
    res := res || 'PASS grant check finished (any FAIL rows above name a function)'::text;
    res := res || (case when not has_table_privilege('authenticated', 'public.answers', 'select')
      and not has_table_privilege('anon', 'public.answers', 'select')
      and not has_table_privilege('authenticated', 'public.posts', 'select')
      and has_table_privilege('anon', 'public.public_poll_results', 'select')
      then 'PASS' else 'FAIL' end || ' answers and posts are only reached through the views');

    raise exception 'phase8-rollback';
  exception when others then
    if sqlerrm <> 'phase8-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase8_checks();
