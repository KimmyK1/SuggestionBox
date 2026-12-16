-- Checks for statistics (phase 11). Run in the SQL editor after phase-11.sql.
-- Everything happens in the year 2031 with fixed dates, so your real data is outside the periods counted here,
-- and all of it is rolled back at the end: nothing stays in the database. The result is one row per check,
-- PASS or FAIL. Rules: docs/plan.md, section R.

create or replace function pg_temp.phase11_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  u uuid[];
  modr uuid; gone_mod uuid; y1 uuid; y2 uuid; y3 uuid; y4 uuid; y5 uuid; y6 uuid; y7 uuid;
  -- Wednesday 9 April 2031, summer time. The current week starts on Monday 7 April, the one before on
  -- Monday 31 March, the day after the switch to summer time.
  at_now constant timestamptz := '2031-04-09 12:00+02';
  this_week constant timestamptz := '2031-04-07 10:00+02';
  last_week constant timestamptz := '2031-04-01 10:00+02';
  ia uuid; ib uuid; ic uuid; im uuid; ih uuid; ir uuid; iold uuid; iseed uuid; idone uuid;
  pc uuid; pt uuid; pd uuid; pold uuid;
  e1 uuid; e2 uuid; e3 uuid;
  s jsonb;
  m jsonb;
  v_json jsonb;
  v_int int;
  r record;
begin
  begin
    with made as (
      insert into auth.users (id, email, aud, role, email_confirmed_at)
      select gen_random_uuid(), 'phase11-check-' || g || '@example.invalid', 'authenticated', 'authenticated', now()
      from generate_series(1, 9) g
      returning id
    )
    select array_agg(id) into u from made;
    modr := u[1]; gone_mod := u[2]; y1 := u[3]; y2 := u[4]; y3 := u[5]; y4 := u[6]; y5 := u[7]; y6 := u[8]; y7 := u[9];
    update public.profiles set role = 'moderator', display_name = 'Check Mod' where id = modr;
    update public.profiles set role = 'moderator', active = false where id = gone_mod;

    -- Ideas. ia and ib this week, ic last week (Sunday night is still last week in Stockholm time), im merged
    -- into ia, ih held, ir removed, iold before the period, iseed example content, idone marked Klar.
    insert into public.ideas (title, category, author_id, published_at, created_at)
      values ('Statistik A', 'sport', y1, this_week, this_week) returning id into ia;
    insert into public.ideas (title, category, author_id, published_at, created_at)
      values ('Statistik B', 'sport', y2, '2031-04-07 00:30+02', '2031-04-07 00:30+02') returning id into ib;
    insert into public.ideas (title, category, author_id, published_at, created_at)
      values ('Statistik C', 'kultur', y3, '2031-04-06 23:30+02', '2031-04-06 23:30+02') returning id into ic;
    insert into public.ideas (title, category, author_id, published_at, created_at, merged_into)
      values ('Statistik M', 'sport', y4, last_week, last_week, ia) returning id into im;
    insert into public.ideas (title, category, author_id, visibility, held_rule, created_at)
      values ('Statistik H', 'ute', y5, 'held', 'phone', this_week) returning id into ih;
    insert into public.ideas (title, category, author_id, visibility, removed_reason, published_at, created_at)
      values ('Statistik R', 'ute', y6, 'removed', 'other', this_week, this_week) returning id into ir;
    insert into public.ideas (title, category, author_id, published_at, created_at)
      values ('Statistik gammal', 'annat', y6, '2030-06-01 12:00+02', '2030-06-01 12:00+02') returning id into iold;
    insert into public.ideas (title, category, published_at, created_at, is_seed)
      values ('Statistik exempel', 'annat', this_week, this_week, true) returning id into iseed;
    insert into public.ideas (title, category, author_id, published_at, created_at, status, status_changed_at, outcome)
      values ('Statistik klar', 'kultur', y7, '2030-06-01 12:00+02', '2030-06-01 12:00+02', 'done', last_week, 'Det blev av')
      returning id into idone;

    -- Votes. ia: y2, y3 this week. im (merged into ia): y3 again and y5 last week. ic: y2, y3, y4 last week,
    -- y5 on Sunday night. ir (removed): y6. iold: y7 long before the period. iseed: y2 this week.
    insert into public.votes (idea_id, user_id, created_at) values
      (ia, y2, this_week), (ia, y3, this_week),
      (im, y3, last_week), (im, y5, last_week),
      (ic, y2, last_week), (ic, y3, last_week), (ic, y4, last_week), (ic, y5, '2031-04-06 23:30+02'),
      (ir, y6, this_week),
      (iold, y7, '2030-06-02 12:00+02'),
      (iseed, y2, this_week);

    -- Polls: a choice poll answered by 6 people, a text poll answered by 2, a draft and a poll closed before the period.
    insert into public.posts (kind, source, title, answer_type, options, status, opens_at, closes_at, created_at)
      values ('poll', 'fg', 'Statistik val', 'choice', '["Ja", "Nej", "Kanske"]'::jsonb, 'published', last_week, '2031-04-20 12:00+02', last_week)
      returning id into pc;
    insert into public.posts (kind, source, title, answer_type, status, opens_at, created_at)
      values ('poll', 'fg', 'Statistik text', 'text', 'published', last_week, last_week) returning id into pt;
    insert into public.posts (kind, source, title, answer_type, options, status, created_at)
      values ('poll', 'fg', 'Statistik utkast', 'choice', '["A", "B"]'::jsonb, 'draft', last_week) returning id into pd;
    insert into public.posts (kind, source, title, answer_type, options, status, opens_at, closes_at, created_at)
      values ('poll', 'fg', 'Statistik stängd', 'choice', '["A", "B"]'::jsonb, 'closed', '2030-05-01 12:00+02', '2030-05-10 12:00+02', '2030-05-01 12:00+02')
      returning id into pold;
    insert into public.answers (post_id, user_id, choice_index, created_at) values
      (pc, y1, 0, this_week), (pc, y2, 0, this_week), (pc, y3, 0, this_week), (pc, y4, 1, this_week),
      (pc, y5, 1, last_week), (pc, y6, 2, last_week);
    insert into public.answers (post_id, user_id, text_answer, created_at) values
      (pt, y1, 'Mer musik', this_week), (pt, y2, 'Fler kvällar', this_week);

    -- Events: one held last week with answers, one cancelled, one in the future.
    insert into public.events (title, starts_at) values ('Statistik event', last_week) returning id into e1;
    insert into public.events (title, starts_at, cancelled_at) values ('Statistik inställt', last_week, now()) returning id into e2;
    insert into public.events (title, starts_at) values ('Statistik framtid', '2031-05-01 18:00+02') returning id into e3;
    insert into public.rsvps (event_id, user_id, answer) values (e1, y1, 'yes'), (e1, y2, 'yes'), (e1, y3, 'no');

    -- Who may read statistics ----------------------------------------------------------------------------
    begin
      perform public.mod_stats(y1, 'week', 12, 'Europe/Stockholm', 10, 20, 30, at_now);
      res := res || 'FAIL a youth account can read statistics'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot read statistics'::text;
    end;
    begin
      perform public.mod_stats(gone_mod, 'week', 12, 'Europe/Stockholm', 10, 20, 30, at_now);
      res := res || 'FAIL a deactivated moderator can read statistics'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a deactivated moderator cannot read statistics'::text;
    end;
    begin
      perform public.mod_stats(modr, 'year', 12, 'Europe/Stockholm', 10, 20, 30, at_now);
      res := res || 'FAIL an unknown period unit is accepted'::text;
    exception when invalid_parameter_value then
      res := res || 'PASS an unknown period unit is refused'::text;
    end;
    begin
      perform public.mod_stats(modr, 'week', 0, 'Europe/Stockholm', 10, 20, 30, at_now);
      res := res || 'FAIL a period of 0 weeks is accepted'::text;
    exception when invalid_parameter_value then
      res := res || 'PASS a period of 0 weeks is refused'::text;
    end;

    s := public.mod_stats(modr, 'week', 12, 'Europe/Stockholm', 10, 20, 30, at_now);
    m := public.mod_stats(modr, 'month', 12, 'Europe/Stockholm', 10, 20, 30, at_now);

    -- Periods and buckets ----------------------------------------------------------------------------------
    res := res || (case when jsonb_array_length(s -> 'buckets') = 12
      and s -> 'buckets' -> 11 ->> 'start' = '2031-04-07' and s -> 'buckets' -> 10 ->> 'start' = '2031-03-31'
      and s -> 'buckets' -> 0 ->> 'start' = '2031-01-20'
      then 'PASS' else 'FAIL' end || ' 12 weeks, Monday to Monday, ending with the current week');
    res := res || (case when jsonb_array_length(m -> 'buckets') = 12
      and m -> 'buckets' -> 0 ->> 'start' = '2030-05-01' and m -> 'buckets' -> 11 ->> 'start' = '2031-04-01'
      then 'PASS' else 'FAIL' end || ' 12 months, ending with the current month');
    res := res || (case when (s ->> 'from')::timestamptz = '2031-01-20 00:00+01'
      and (m ->> 'from')::timestamptz = '2030-05-01 00:00+02'
      then 'PASS' else 'FAIL' end || ' the period starts at midnight Stockholm time');
    res := res || (case when jsonb_array_length(s -> 'weeks') = 12 and jsonb_array_length(m -> 'weeks') = 50
      and m -> 'weeks' -> 0 ->> 'start' = '2030-04-29'
      then 'PASS' else 'FAIL' end || ' participation is always per week, also in the 12 month view');

    -- Ideas -----------------------------------------------------------------------------------------------
    -- This week: ia, ib (Monday 00:30), ih, ir. Last week: ic (Sunday 23:30), im.
    res := res || (case when (s -> 'buckets' -> 11 ->> 'ideas')::int = 4 and (s -> 'buckets' -> 10 ->> 'ideas')::int = 2
      then 'PASS' else 'FAIL' end || ' ideas are counted in their Stockholm week (Sunday night and Monday morning)');
    res := res || (case when (s -> 'totals' ->> 'ideas')::int = 6
      then 'PASS' else 'FAIL' end || ' ideas posted count held, removed and merged ideas, not older ones or example content');
    res := res || (case when (m -> 'totals' ->> 'ideas')::int = 8 and (m -> 'buckets' -> 1 ->> 'ideas')::int = 2
      then 'PASS' else 'FAIL' end || ' the 12 month view also counts the ideas from June 2030');
    select coalesce(jsonb_object_agg(x ->> 'key', (x ->> 'count')::int), '{}'::jsonb) into v_json
      from jsonb_array_elements(s -> 'categories') x;
    res := res || (case when v_json = '{"sport": 3, "kultur": 1, "ute": 2}'::jsonb
      then 'PASS' else 'FAIL' end || ' ideas by category');
    select coalesce(jsonb_object_agg(x ->> 'key', (x ->> 'count')::int), '{}'::jsonb) into v_json
      from jsonb_array_elements(s -> 'statuses') x;
    res := res || (case when v_json = '{"new": 3}'::jsonb
      then 'PASS' else 'FAIL' end || ' ideas by status leave out held, removed and merged ideas');
    res := res || (case when (s -> 'totals' ->> 'done')::int = 1
      then 'PASS' else 'FAIL' end || ' ideas marked Klar in the period are counted');

    -- Votes and voters ------------------------------------------------------------------------------------
    -- This week: ia y2, ia y3, ir y6 (iseed left out). Last week: im y3, im y5, ic y2, y3, y4, ic y5 Sunday night.
    res := res || (case when (s -> 'buckets' -> 11 ->> 'votes')::int = 3 and (s -> 'buckets' -> 10 ->> 'votes')::int = 6
      and (s -> 'totals' ->> 'votes')::int = 9
      then 'PASS' else 'FAIL' end || ' votes per week and in total, without example content');
    res := res || (case when (s -> 'weeks' -> 11 ->> 'voters')::int = 3 and (s -> 'weeks' -> 10 ->> 'voters')::int = 4
      and (s -> 'totals' ->> 'voters')::int = 5
      then 'PASS' else 'FAIL' end || ' active voters count each person once per week');

    -- Top ideas: ia has y2, y3 and through im y3 (again) and y5: 3 people. ic has 4. The removed idea is left out.
    res := res || (case when jsonb_array_length(s -> 'top') = 2
      and s -> 'top' -> 0 ->> 'title' = 'Statistik C' and (s -> 'top' -> 0 ->> 'votes')::int = 4
      and s -> 'top' -> 1 ->> 'title' = 'Statistik A' and (s -> 'top' -> 1 ->> 'votes')::int = 3
      then 'PASS' else 'FAIL' end || ' top ideas: merged votes count in the kept idea, each person once, removed ideas left out');
    res := res || (case when jsonb_array_length(public.mod_stats(modr, 'week', 12, 'Europe/Stockholm', 1, 20, 30, at_now) -> 'top') = 1
      then 'PASS' else 'FAIL' end || ' top ideas follow the limit');

    -- Account deletion: the vote stays a vote, the person is no longer an active voter.
    delete from auth.users where id = y4;
    s := public.mod_stats(modr, 'week', 12, 'Europe/Stockholm', 10, 20, 30, at_now);
    res := res || (case when (s -> 'totals' ->> 'votes')::int = 9 and (s -> 'totals' ->> 'voters')::int = 4
      and (s -> 'weeks' -> 10 ->> 'voters')::int = 3
      then 'PASS' else 'FAIL' end || ' a deleted account''s vote still counts, but not as an active voter');

    -- A vote taken back is not counted.
    delete from public.votes where idea_id = ia and user_id = y2;
    s := public.mod_stats(modr, 'week', 12, 'Europe/Stockholm', 10, 20, 30, at_now);
    res := res || (case when (s -> 'buckets' -> 11 ->> 'votes')::int = 2
      then 'PASS' else 'FAIL' end || ' a vote taken back is not counted');

    -- Polls -----------------------------------------------------------------------------------------------
    select x into v_json from jsonb_array_elements(s -> 'polls') x where x ->> 'id' = pc::text;
    res := res || (case when v_json is not null and (v_json ->> 'answers')::int = 6
      and v_json -> 'counts' = '[{"value": 0, "count": 3}, {"value": 1, "count": 2}, {"value": 2, "count": 1}]'::jsonb
      then 'PASS' else 'FAIL' end || ' a choice poll shows its answers per option (a deleted account''s answer stays)');
    select x into v_json from jsonb_array_elements(s -> 'polls') x where x ->> 'id' = pt::text;
    res := res || (case when v_json is not null and (v_json ->> 'answers')::int = 2 and v_json -> 'counts' = '[]'::jsonb
      then 'PASS' else 'FAIL' end || ' a text poll shows only how many answered, never the texts');
    res := res || (case when not exists (select 1 from jsonb_array_elements(s -> 'polls') x where x ->> 'id' in (pd::text, pold::text))
      then 'PASS' else 'FAIL' end || ' drafts and polls closed before the period are left out');
    res := res || (case when (s -> 'totals' ->> 'answers')::int = 8 and (s -> 'buckets' -> 11 ->> 'answers')::int = 6
      and (s -> 'totals' ->> 'answerers')::int = 5
      then 'PASS' else 'FAIL' end || ' poll answers per week and the people who answered');

    -- Events ----------------------------------------------------------------------------------------------
    res := res || (case when jsonb_array_length(s -> 'events') = 1 and (s -> 'totals' ->> 'events')::int = 1
      and s -> 'events' -> 0 ->> 'id' = e1::text
      and (s -> 'events' -> 0 ->> 'yes')::int = 2 and (s -> 'events' -> 0 ->> 'no')::int = 1
      then 'PASS' else 'FAIL' end || ' events held count Ja and Nej; cancelled and future events are left out');

    -- Nothing personal in the result ------------------------------------------------------------------------
    v_int := 0;
    for r in select unnest(u) as id loop
      if s::text like '%' || r.id::text || '%' or m::text like '%' || r.id::text || '%' then v_int := v_int + 1; end if;
    end loop;
    res := res || (case when v_int = 0 and s::text not like '%@%'
      then 'PASS' else 'FAIL' end || ' the result has no account ids or addresses');

    -- Grants ------------------------------------------------------------------------------------------------
    for r in
      select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'mod_stats'
    loop
      if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then
        res := res || ('FAIL ' || r.proname || ' can be called by anon or authenticated');
      end if;
    end loop;
    res := res || (case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'mod_stats') = 1
      then 'PASS' else 'FAIL' end || ' only one version of mod_stats exists and the browser roles cannot call it');
    res := res || (case when exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'votes_created_idx')
      and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'answers_created_idx')
      then 'PASS' else 'FAIL' end || ' the new indexes exist');

    raise exception 'phase11-rollback';
  exception when others then
    if sqlerrm <> 'phase11-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase11_checks();
