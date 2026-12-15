-- Checks for voting, the ranking and the monthly cycle (phase 5). Run in the SQL editor after phase-5.sql.
-- Everything happens in the year 2030 with fixed dates, so no real month has to pass, and all of it is
-- rolled back at the end: nothing stays in the database. The result is one row per check, PASS or FAIL.
-- Uses the settings from src/config/app.ts: 3 month window, 10 votes minimum, top 5.

create or replace function pg_temp.add_votes(p_idea uuid, p_users uuid[], p_from int, p_to int, p_base timestamptz)
returns void
language sql
as $$
  insert into public.votes (idea_id, user_id, created_at)
  select p_idea, p_users[g], p_base + (g - p_from + 1) * interval '1 minute'
  from generate_series(p_from, p_to) g;
$$;

create or replace function pg_temp.new_idea(p_title text, p_status text default 'new')
returns uuid
language sql
as $$
  insert into public.ideas (title, category, status, visibility, published_at)
  values (p_title, 'annat', p_status, 'public', '2030-01-01 12:00+01')
  returning id;
$$;

create or replace function pg_temp.phase5_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  u uuid[];
  w constant interval := interval '3 months';
  at_check constant timestamptz := '2030-11-20 12:00+01';
  e1 uuid; e2 uuid; e3 uuid; e4 uuid; e5 uuid; e6 uuid; n9 uuid;
  old uuid; edge uuid; main uuid; child uuid; gone uuid; sent uuid; review uuid; late uuid;
  r record;
  v_text text;
  v_int int;
  v_ts timestamptz;
  v_cycle uuid;
begin
  begin
    -- Cycles that exist already are marked prepared here (rolled back), so only the test months are closed.
    update public.cycles set prepared_at = coalesce(prepared_at, now());

    -- 12 test accounts (the sign-up trigger gives each a youth profile).
    with made as (
      insert into auth.users (id, email, aud, role)
      select gen_random_uuid(), 'phase5-check-' || g || '@example.invalid', 'authenticated', 'authenticated'
      from generate_series(1, 12) g
      returning id, email
    )
    select array_agg(id) into u from made;

    e1 := pg_temp.new_idea('Check e1'); e2 := pg_temp.new_idea('Check e2'); e3 := pg_temp.new_idea('Check e3');
    e4 := pg_temp.new_idea('Check e4'); e5 := pg_temp.new_idea('Check e5'); e6 := pg_temp.new_idea('Check e6');
    n9 := pg_temp.new_idea('Check n9'); old := pg_temp.new_idea('Check old'); edge := pg_temp.new_idea('Check edge');
    main := pg_temp.new_idea('Check main'); child := pg_temp.new_idea('Check child'); gone := pg_temp.new_idea('Check gone');
    sent := pg_temp.new_idea('Check sent', 'sent_to_council'); review := pg_temp.new_idea('Check review', 'under_review');
    late := pg_temp.new_idea('Check late');

    perform pg_temp.add_votes(e1, u, 1, 12, '2030-11-01 10:00+01');
    perform pg_temp.add_votes(e2, u, 1, 11, '2030-11-01 10:00+01');
    perform pg_temp.add_votes(e3, u, 1, 10, '2030-11-03 10:00+01'); -- reached 10 on 3 Nov
    perform pg_temp.add_votes(e4, u, 1, 10, '2030-11-02 10:00+01'); -- reached 10 on 2 Nov (first)
    perform pg_temp.add_votes(e5, u, 1, 10, '2030-11-04 10:00+01'); -- reached 10 on 4 Nov
    perform pg_temp.add_votes(e6, u, 1, 10, '2030-11-05 10:00+01'); -- reached 10 on 5 Nov (last)
    perform pg_temp.add_votes(n9, u, 1, 9, '2030-11-01 10:00+01');
    perform pg_temp.add_votes(old, u, 1, 10, '2030-08-01 10:00+02'); -- older than 3 months on 20 Nov
    perform pg_temp.add_votes(old, u, 11, 12, '2030-11-10 10:00+01');
    perform pg_temp.add_votes(sent, u, 1, 12, '2030-11-01 10:00+01');
    perform pg_temp.add_votes(review, u, 1, 12, '2030-11-01 10:00+01');
    -- Exactly 3 months before at_check (no longer counts) and one second later (counts).
    insert into public.votes (idea_id, user_id, created_at) values
      (edge, u[1], at_check - w),
      (edge, u[2], at_check - w + interval '1 second');
    -- Merged: child points at main. Voters 4 and 5 voted on both and count once.
    perform pg_temp.add_votes(main, u, 1, 5, '2030-11-01 10:00+01');
    perform pg_temp.add_votes(child, u, 4, 8, '2030-11-01 10:00+01');
    update public.ideas set merged_into = main where id = child;
    -- Votes of deleted accounts (user set to null) still count, once each.
    insert into public.votes (idea_id, user_id, created_at)
    select gone, null, '2030-11-01 10:00+01'::timestamptz + g * interval '1 minute' from generate_series(1, 3) g;
    -- 9 votes before the November cycle closes, 3 more just after: not eligible at the close.
    perform pg_temp.add_votes(late, u, 1, 9, '2030-11-30 20:00+01');
    perform pg_temp.add_votes(late, u, 10, 12, '2030-12-01 00:01+01');

    -- Ranking on 20 November ------------------------------------------------------------------
    select * into r from public.cycle_ranking(w, 10, at_check) where idea_id = e1;
    res := res || (case when r.rank = 1 and r.counted_votes = 12 and r.eligible then 'PASS' else 'FAIL' end
      || ' most votes ranks first (rank ' || coalesce(r.rank::text, '-') || ', ' || coalesce(r.counted_votes::text, '-') || ' votes)');

    select string_agg(i.title, ', ' order by c.rank) into v_text
    from public.cycle_ranking(w, 10, at_check) c join public.ideas i on i.id = c.idea_id
    where c.idea_id in (e1, e2, e3, e4, e5, e6);
    res := res || (case when v_text = 'Check e1, Check e2, Check e4, Check e3, Check e5, Check e6' then 'PASS' else 'FAIL' end
      || ' tie rule (Q17): equal counts ordered by who reached the count first: ' || coalesce(v_text, '-'));

    select * into r from public.cycle_ranking(w, 10, at_check) where idea_id = n9;
    res := res || (case when r.counted_votes = 9 and not r.eligible then 'PASS' else 'FAIL' end
      || ' 9 votes is not eligible');
    select count(*) into v_int from public.cycle_ranking(w, 10, at_check) a, public.cycle_ranking(w, 10, at_check) b
    where a.idea_id = n9 and b.eligible and b.rank > a.rank;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' ideas under the minimum rank after every eligible idea');

    select * into r from public.cycle_ranking(w, 10, at_check) where idea_id = e3;
    res := res || (case when r.counted_votes = 10 and r.eligible then 'PASS' else 'FAIL' end || ' exactly 10 votes is eligible');

    select * into r from public.cycle_ranking(w, 10, at_check) where idea_id = old;
    res := res || (case when r.counted_votes = 2 and not r.eligible then 'PASS' else 'FAIL' end
      || ' 3 month window: August votes no longer count on 20 Nov (' || coalesce(r.counted_votes::text, '-') || ')');
    select * into r from public.cycle_ranking(w, 10, '2030-08-02 12:00+02') where idea_id = old;
    res := res || (case when r.counted_votes = 10 and r.eligible then 'PASS' else 'FAIL' end
      || ' 3 month window: the same votes counted on 2 Aug (' || coalesce(r.counted_votes::text, '-') || ')');
    select * into r from public.cycle_ranking(w, 10, '2030-07-31 12:00+02') where idea_id = old;
    res := res || (case when r.counted_votes = 0 then 'PASS' else 'FAIL' end || ' votes cast later than the ranking moment do not count');

    select * into r from public.cycle_ranking(w, 10, at_check) where idea_id = edge;
    res := res || (case when r.counted_votes = 1 then 'PASS' else 'FAIL' end
      || ' a vote exactly 3 months old has expired, one second younger still counts');

    select * into r from public.cycle_ranking(w, 10, at_check) where idea_id = main;
    res := res || (case when r.counted_votes = 8 then 'PASS' else 'FAIL' end
      || ' merged ideas: distinct voters across both (' || coalesce(r.counted_votes::text, '-') || ')');
    select count(*) into v_int from public.cycle_ranking(w, 10, at_check) where idea_id = child;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' a merged idea is not ranked itself');

    select * into r from public.cycle_ranking(w, 10, at_check) where idea_id = gone;
    res := res || (case when r.counted_votes = 3 then 'PASS' else 'FAIL' end || ' votes of deleted accounts still count');

    select count(*) into v_int from public.cycle_ranking(w, 10, at_check) where idea_id in (sent, review);
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end
      || ' ideas sent to the council or under review leave the ranking (Q15)');

    -- Votes: one per person, unvote -----------------------------------------------------------
    begin
      insert into public.votes (idea_id, user_id) values (e1, u[1]);
      res := res || 'FAIL a second vote by the same person was stored'::text;
    exception when unique_violation then
      res := res || 'PASS the database refuses a second vote by the same person'::text;
    end;

    v_text := public.cast_vote(u[12], n9);
    res := res || (case when v_text = 'ok' then 'PASS' else 'FAIL' end || ' cast_vote saves a vote (' || v_text || ')');
    res := res || (case when exists (select 1 from public.idea_followers where idea_id = n9 and user_id = u[12] and reason = 'voter')
      then 'PASS' else 'FAIL' end || ' the voter follows the idea');
    v_text := public.cast_vote(u[12], n9);
    select count(*) into v_int from public.votes where idea_id = n9 and user_id = u[12];
    res := res || (case when v_text = 'already' and v_int = 1 then 'PASS' else 'FAIL' end
      || ' voting twice keeps one vote (' || v_text || ')');
    v_text := public.remove_vote(u[12], n9);
    select count(*) into v_int from public.votes where idea_id = n9 and user_id = u[12];
    res := res || (case when v_text = 'ok' and v_int = 0 then 'PASS' else 'FAIL' end || ' remove_vote takes the vote back');
    res := res || (case when not exists (select 1 from public.idea_followers where idea_id = n9 and user_id = u[12])
      then 'PASS' else 'FAIL' end || ' unvoting stops following');
    v_text := public.remove_vote(u[12], n9);
    res := res || (case when v_text = 'not_voted' then 'PASS' else 'FAIL' end || ' unvoting twice is harmless (' || v_text || ')');
    v_text := public.cast_vote(u[12], sent);
    res := res || (case when v_text = 'closed' then 'PASS' else 'FAIL' end || ' no votes on an idea sent to the council (' || v_text || ')');
    v_text := public.cast_vote(u[12], child);
    res := res || (case when v_text = 'closed' then 'PASS' else 'FAIL' end || ' no votes on a merged idea (' || v_text || ')');
    update public.profiles set role = 'moderator' where id = u[11];
    v_text := public.cast_vote(u[11], n9);
    res := res || (case when v_text = 'not_allowed' then 'PASS' else 'FAIL' end || ' staff cannot vote (' || v_text || ')');

    -- Monthly cycle ---------------------------------------------------------------------------
    v_int := public.run_cycle_jobs(w, 10, 5, 'Europe/Stockholm', '2030-11-15 12:00+01');
    select id, closes_at into v_cycle, v_ts from public.cycles where month = '2030-11-01';
    res := res || (case when v_int = 0 and v_ts = '2030-12-01 00:00+01'::timestamptz then 'PASS' else 'FAIL' end
      || ' the November cycle opens and closes at midnight on 1 Dec, Stockholm time (' || coalesce(v_ts::text, '-') || ')');

    v_int := public.run_cycle_jobs(w, 10, 5, 'Europe/Stockholm', '2030-11-30 23:59:59+01');
    res := res || (case when v_int = 0 and not exists (select 1 from public.cycle_entries where cycle_id = v_cycle)
      then 'PASS' else 'FAIL' end || ' nothing is prepared before the cycle closes');

    v_int := public.run_cycle_jobs(w, 10, 5, 'Europe/Stockholm', '2030-12-01 00:07+01');
    select string_agg(i.title || ':' || e.rank || ':' || e.votes_at_close, ', ' order by e.rank) into v_text
    from public.cycle_entries e join public.ideas i on i.id = e.idea_id where e.cycle_id = v_cycle;
    res := res || (case when v_int = 1 and v_text = 'Check e1:1:12, Check e2:2:11, Check e4:3:10, Check e3:4:10, Check e5:5:10'
      then 'PASS' else 'FAIL' end || ' top 5 prepared at the close, tie for 5th to the first to reach it: ' || coalesce(v_text, '-'));

    select count(*) into v_int from public.ideas where id in (e1, e2, e3, e4, e5) and status = 'under_review';
    res := res || (case when v_int = 5 and (select status from public.ideas where id = e6) = 'new'
      then 'PASS' else 'FAIL' end || ' the top 5 are Under granskning (Q3), number 6 stays Ny');
    res := res || (case when not exists (select 1 from public.cycle_entries where idea_id = late)
      then 'PASS' else 'FAIL' end || ' votes cast after the close do not count for that cycle');
    res := res || (case when (select prepared_at from public.cycles where id = v_cycle) is not null
      and exists (select 1 from public.cycles where month = '2030-12-01' and prepared_at is null)
      then 'PASS' else 'FAIL' end || ' the cycle is marked prepared and December opens');

    v_int := public.run_cycle_jobs(w, 10, 5, 'Europe/Stockholm', '2030-12-01 01:07+01');
    res := res || (case when v_int = 0 and (select count(*) from public.cycle_entries where cycle_id = v_cycle) = 5
      then 'PASS' else 'FAIL' end || ' running the job again changes nothing');

    select count(*) into v_int from public.cycle_ranking(w, 10, '2030-12-02 12:00+01') where idea_id in (e1, e2, e3, e4, e5);
    res := res || (case when v_int = 0 and exists (select 1 from public.cycle_ranking(w, 10, '2030-12-02 12:00+01') where idea_id = e6)
      then 'PASS' else 'FAIL' end || ' the prepared ideas leave the next ranking, number 6 competes again');

    -- A late run after a pause: the December row closes, only the current month opens (no empty months between).
    v_int := public.run_cycle_jobs(w, 10, 5, 'Europe/Stockholm', '2031-03-10 12:00+01');
    res := res || (case when v_int = 1
      and (select prepared_at from public.cycles where month = '2030-12-01') is not null
      and not exists (select 1 from public.cycles where month = '2031-01-01')
      and exists (select 1 from public.cycles where month = '2031-03-01' and prepared_at is null)
      then 'PASS' else 'FAIL' end || ' a late run catches up on closed cycles and opens the current month');

    -- A month in summer time closes at midnight too (UTC+2).
    perform public.run_cycle_jobs(w, 10, 5, 'Europe/Stockholm', '2031-06-15 12:00+02');
    select closes_at into v_ts from public.cycles where month = '2031-06-01';
    res := res || (case when v_ts = '2031-07-01 00:00+02'::timestamptz then 'PASS' else 'FAIL' end
      || ' a June cycle closes at midnight summer time (' || coalesce(v_ts::text, '-') || ')');

    raise exception 'phase5-rollback';
  exception when others then
    if sqlerrm <> 'phase5-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase5_checks();
