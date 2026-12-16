-- Checks for phase 14 (dark mode default and multiple-choice polls). Run in the SQL editor after phase-14.sql.
-- Safe for your real data: the checks only add their own test accounts and posts, and everything is rolled back at
-- the end, so nothing stays in the database. The result is one row per check, PASS or FAIL.
-- Rules: docs/plan.md, section U.

create or replace function pg_temp.phase14_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  u uuid[];
  modr uuid; y1 uuid; y2 uuid; y3 uuid; y4 uuid; y5 uuid; y6 uuid;
  p_multi uuid; p_choice uuid;
  v_json jsonb;
  v_text text;
  v_int int;
  v_arr int[];
  r record;
  base jsonb := jsonb_build_object('source', 'kom', 'title', 'Vad vill du göra på fritidsgården?');
  opts jsonb := '[{"sv":"Måla","en":"Paint"},{"sv":"Spela musik","en":"Play music"},{"sv":"Laga mat","en":"Cook"},{"sv":"Gaming","en":"Gaming"}]'::jsonb;
begin
  begin
    -- Dark mode default ------------------------------------------------------------------------------
    select column_default into v_text from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'theme';
    res := res || (case when v_text like '''dark''%' then 'PASS' else 'FAIL' end || ' new accounts get dark mode by default');

    with made as (
      insert into auth.users (id, email, aud, role)
      select gen_random_uuid(), 'phase14-check-' || g || '@example.invalid', 'authenticated', 'authenticated'
      from generate_series(1, 7) g
      returning id
    )
    select array_agg(id) into u from made;
    modr := u[1]; y1 := u[2]; y2 := u[3]; y3 := u[4]; y4 := u[5]; y5 := u[6]; y6 := u[7];
    update public.profiles set role = 'moderator', display_name = 'Check Mod' where id = modr;
    select theme into v_text from public.profiles where id = y1;
    res := res || (case when v_text = 'dark' then 'PASS' else 'FAIL' end || ' a new profile starts in dark mode');

    -- Creating a multiple-choice poll --------------------------------------------------------------------
    v_json := public.mod_save_post(modr, null, base || jsonb_build_object(
      'kind', 'poll', 'answer_type', 'multi', 'closes_at', (now() + interval '5 days')::text, 'options', opts));
    p_multi := (v_json ->> 'id')::uuid;
    select answer_type into v_text from public.posts where id = p_multi;
    res := res || (case when v_json ->> 'result' = 'ok' and v_text = 'multi' then 'PASS' else 'FAIL' end || ' a multiple-choice poll is saved');
    select jsonb_array_length(options) into v_int from public.posts where id = p_multi;
    res := res || (case when v_int = 4 then 'PASS' else 'FAIL' end || ' a multiple-choice poll keeps its options');

    begin
      v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'poll', 'answer_type', 'multi',
        'options', '["Bara en"]'::jsonb));
      res := res || 'FAIL a multiple-choice poll with one option is stored'::text;
    exception when check_violation then
      res := res || 'PASS a multiple-choice poll needs at least 2 options'::text;
    end;
    begin
      v_json := public.mod_save_post(modr, null, base || jsonb_build_object('kind', 'poll', 'answer_type', 'multi',
        'options', '["1","2","3","4","5","6","7"]'::jsonb));
      res := res || 'FAIL a multiple-choice poll with 7 options is stored'::text;
    exception when check_violation then
      res := res || 'PASS a multiple-choice poll has at most 6 options'::text;
    end;
    begin
      insert into public.posts (kind, source, title, answer_type) values ('poll', 'kom', 'Okänd typ', 'ranking');
      res := res || 'FAIL an unknown answer type is stored'::text;
    exception when check_violation then
      res := res || 'PASS an unknown answer type is refused'::text;
    end;

    v_text := public.mod_publish_post(modr, p_multi);
    res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' a multiple-choice poll can be published');

    -- Answering -----------------------------------------------------------------------------------------
    v_text := public.answer_post(y1, p_multi, null, null, null, null, array[2, 0, 2]);
    select choice_indexes into v_arr from public.answers where post_id = p_multi and user_id = y1;
    res := res || (case when v_text = 'ok' and v_arr = array[0, 2] then 'PASS' else 'FAIL' end
      || ' several options are stored sorted, each once');
    v_text := public.answer_post(y1, p_multi, null, null, null, null, array[1]);
    select choice_indexes into v_arr from public.answers where post_id = p_multi and user_id = y1;
    res := res || (case when v_text = 'already' and v_arr = array[0, 2] then 'PASS' else 'FAIL' end
      || ' a second answer is refused and the first is kept (locked once answered)');
    v_text := public.answer_post(y2, p_multi, null, null, null, null, '{}'::int[]);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' picking nothing is refused');
    v_text := public.answer_post(y2, p_multi, null, null, null, null, array[0, 4]);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' an option that does not exist is refused');
    v_text := public.answer_post(y2, p_multi, null, null, null, null, array[-1, 1]);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a negative option is refused');
    v_text := public.answer_post(y2, p_multi, null, null, null, null, array[1, null]);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' an empty option is refused');
    v_text := public.answer_post(y2, p_multi, 1, null, null, null, null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a single-choice answer to a multiple-choice poll is refused');
    v_text := public.answer_post(y2, p_multi, null, null, 'Måla', null, null);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a text answer to a multiple-choice poll is refused');
    v_text := public.answer_post(modr, p_multi, null, null, null, null, array[0]);
    res := res || (case when v_text = 'not_allowed' then 'PASS' else 'FAIL' end || ' staff cannot answer');
    v_text := public.answer_post(y2, p_multi, null, null, null, null, array[0, 1, 2, 3]);
    res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' all options may be picked');

    -- Other answer types still refuse a list of options
    v_json := public.mod_save_post(modr, null, base || jsonb_build_object(
      'kind', 'poll', 'answer_type', 'choice', 'closes_at', (now() + interval '5 days')::text, 'options', opts));
    p_choice := (v_json ->> 'id')::uuid;
    v_text := public.mod_publish_post(modr, p_choice);
    v_text := public.answer_post(y1, p_choice, null, null, null, null, array[0, 1]);
    res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a single-choice poll refuses several options');
    v_text := public.answer_post(y1, p_choice, 1, null, null, null);
    res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' a single-choice answer still works without the new argument');

    -- Results: counts per option and the number of people ---------------------------------------------
    perform public.answer_post(y3, p_multi, null, null, null, null, array[0]);
    perform public.answer_post(y4, p_multi, null, null, null, null, array[0, 3]);
    -- 4 people so far: option 0 picked by y1, y2, y3, y4; option 1 by y2; option 2 by y1, y2; option 3 by y2, y4.
    select coalesce(sum(answers), 0) into v_int from public.mod_poll_counts(p_multi) where value = 0;
    res := res || (case when v_int = 4 then 'PASS' else 'FAIL' end || ' moderators get the number of people per option');
    select coalesce(sum(answers), 0) into v_int from public.mod_poll_counts(p_multi);
    res := res || (case when v_int = 9 then 'PASS' else 'FAIL' end || ' every picked option is counted');

    perform set_config('request.jwt.claim.sub', y1::text, true);
    select max(respondents) into v_int from public.public_poll_results where post_id = p_multi;
    res := res || (case when v_int = 4 then 'PASS' else 'FAIL' end || ' the public results give the number of people who answered');
    select answers into v_int from public.public_poll_results where post_id = p_multi and value = 3;
    res := res || (case when v_int = 2 then 'PASS' else 'FAIL' end || ' the public results give the people per option');
    select count(*) into v_int from public.public_poll_results where post_id = p_multi;
    res := res || (case when v_int = 4 then 'PASS' else 'FAIL' end || ' one result row per picked option');
    select max(respondents) into v_int from public.public_poll_results where post_id = p_choice;
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' single-choice results give the number of people too');
    select count(*) into v_int from public.my_answers where post_id = p_multi and choice_indexes = array[0, 2];
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' the person sees their own options');

    perform set_config('request.jwt.claim.sub', y5::text, true);
    select count(*) into v_int from public.public_poll_results where post_id = p_multi;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' someone who did not answer sees no counts of an open poll');
    select count(*) into v_int from public.my_answers;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' nobody sees another person''s options');
    perform set_config('request.jwt.claim.sub', '', true);
    select count(*) into v_int from public.public_poll_results where post_id = p_multi;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' signed out, an open multiple-choice poll shows no counts');

    v_text := public.mod_close_post(modr, p_multi);
    select count(*) into v_int from public.public_poll_results where post_id = p_multi;
    res := res || (case when v_int = 4 then 'PASS' else 'FAIL' end || ' once closed, everyone sees the counts');
    v_text := public.answer_post(y6, p_multi, null, null, null, null, array[1]);
    res := res || (case when v_text = 'closed' then 'PASS' else 'FAIL' end || ' a closed multiple-choice poll takes no answers');

    -- Editing after answers ---------------------------------------------------------------------------------
    update public.posts set status = 'published', closes_at = now() + interval '2 days' where id = p_multi;
    v_json := public.mod_save_post(modr, p_multi, base || jsonb_build_object('kind', 'poll', 'answer_type', 'multi',
      'closes_at', (now() + interval '5 days')::text,
      'options', '[{"sv":"Spela musik"},{"sv":"Måla"},{"sv":"Laga mat"},{"sv":"Gaming"}]'::jsonb));
    res := res || (case when v_json ->> 'result' = 'locked' then 'PASS' else 'FAIL' end || ' answered options cannot be reordered');
    v_json := public.mod_save_post(modr, p_multi, base || jsonb_build_object('kind', 'poll', 'answer_type', 'choice',
      'closes_at', (now() + interval '5 days')::text, 'options', opts));
    res := res || (case when v_json ->> 'result' = 'locked' then 'PASS' else 'FAIL' end || ' the answer type cannot change after publishing');

    -- Statistics count every picked option ------------------------------------------------------------------
    select (p ->> 'answers')::int as answers, (select sum((c ->> 'count')::int) from jsonb_array_elements(p -> 'counts') c)::int as total
      into r
      from jsonb_array_elements(public.mod_stats(modr, 'month', 2) -> 'polls') p
      where p ->> 'id' = p_multi::text;
    res := res || (case when r.answers = 4 and r.total = 9 then 'PASS' else 'FAIL' end
      || ' statistics give the people and every picked option');

    -- Grants ---------------------------------------------------------------------------------------------
    for r in
      select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('answer_post', 'mod_poll_counts', 'mod_save_post', 'mod_stats')
    loop
      if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then
        res := res || ('FAIL ' || r.proname || ' can be called by anon or authenticated');
      end if;
    end loop;
    res := res || 'PASS grant check finished (any FAIL rows above name a function)'::text;
    select count(*) into v_int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'answer_post';
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' there is exactly one answer_post (the old version is gone)');
    res := res || (case when has_table_privilege('anon', 'public.public_poll_results', 'select')
      and has_table_privilege('authenticated', 'public.my_answers', 'select')
      and not has_table_privilege('anon', 'public.my_answers', 'select')
      and not has_table_privilege('authenticated', 'public.answers', 'select')
      then 'PASS' else 'FAIL' end || ' the views keep their grants');

    raise exception 'phase14-rollback';
  exception when others then
    if sqlerrm <> 'phase14-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase14_checks();
