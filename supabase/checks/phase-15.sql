-- Checks for phase 15 (responsible department). Run in the SQL editor after phase-15.sql.
-- Safe for your real data: the checks only add their own test accounts and ideas, and everything is rolled back at
-- the end, so nothing stays in the database. The result is one row per check, PASS or FAIL.
-- Rules: docs/plan.md, section W.

create or replace function pg_temp.phase15_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  u uuid[];
  modr uuid; author uuid;
  idea uuid; planned_idea uuid; accepted_idea uuid;
  v_text text;
  v_int int;
  v_logs int;
  v_mail int;
  v_json jsonb;
  v_sample_idea uuid; v_real_idea uuid;
  v_s_eligible boolean; v_r_eligible boolean;
  v_s_rank int; v_r_rank int;
  r record;
begin
  begin
    -- The column and its rule --------------------------------------------------------------------------
    select count(*) into v_int from information_schema.columns
    where table_schema = 'public' and table_name = 'ideas' and column_name = 'handled_by';
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' ideas has the handled_by column');

    with made as (
      insert into auth.users (id, email, aud, role)
      select gen_random_uuid(), 'phase15-check-' || g || '@example.invalid', 'authenticated', 'authenticated'
      from generate_series(1, 2) g
      returning id
    )
    select array_agg(id) into u from made;
    modr := u[1]; author := u[2];
    update public.profiles set role = 'moderator', display_name = 'Check Mod' where id = modr;

    insert into public.ideas (author_id, title, category, status, visibility, published_at)
    values (author, 'Phase 15 check idea', 'sport', 'under_review', 'public', now())
    returning id into idea;
    insert into public.ideas (author_id, title, category, status, visibility, published_at)
    values (author, 'Phase 15 planned idea', 'sport', 'planned', 'public', now())
    returning id into planned_idea;
    insert into public.ideas (author_id, title, category, status, visibility, published_at)
    values (author, 'Phase 15 accepted idea', 'sport', 'accepted', 'public', now())
    returning id into accepted_idea;

    begin
      update public.ideas set handled_by = 'Park avdelning!' where id = idea;
      res := res || 'FAIL a malformed department key is stored'::text;
    exception when check_violation then
      res := res || 'PASS a malformed department key is refused by the table'::text;
    end;

    -- Setting the department with a status ------------------------------------------------------------
    if public.cycle_is_closing() then
      res := res || 'FAIL the month is closing right now, so status changes are paused; run the checks again in a few minutes'::text;
    else
      select count(*) into v_mail from public.email_outbox;
      v_text := public.mod_set_status(modr, idea, 'sent_to_council', null, null, 17, 'Europe/Stockholm', null, null, 'parkavdelningen');
      select handled_by into r from public.ideas where id = idea;
      res := res || (case when v_text = 'ok' and r.handled_by = 'parkavdelningen' then 'PASS' else 'FAIL' end
        || ' Skickad till ungdomsrådet stores the department');
      select count(*) into v_int from public.moderation_log where target_id = idea and action in ('status', 'handler');
      res := res || (case when v_int = 2 then 'PASS' else 'FAIL' end || ' the status and the department are logged as two rows');
      select reason into v_text from public.moderation_log where target_id = idea and action = 'handler';
      res := res || (case when v_text = 'parkavdelningen' then 'PASS' else 'FAIL' end || ' the department log row names the department');

      -- Only the department changes: logged, no status row, no email.
      select count(*) into v_mail from public.email_outbox;
      select count(*) into v_logs from public.moderation_log where target_id = idea and action = 'status';
      v_text := public.mod_set_status(modr, idea, 'sent_to_council', null, null, 17, 'Europe/Stockholm', null, null, 'faltassistenterna');
      select count(*) into v_int from public.moderation_log where target_id = idea and action = 'status';
      res := res || (case when v_text = 'ok' and v_int = v_logs then 'PASS' else 'FAIL' end
        || ' changing only the department adds no status log row');
      select count(*) into v_int from public.moderation_log where target_id = idea and action = 'handler';
      res := res || (case when v_int = 2 then 'PASS' else 'FAIL' end || ' changing only the department is logged');
      select count(*) into v_int from public.email_outbox;
      res := res || (case when v_int = v_mail then 'PASS' else 'FAIL' end || ' changing only the department queues no email');

      v_text := public.mod_set_status(modr, idea, 'sent_to_council', null, null, 17, 'Europe/Stockholm', null, null, 'faltassistenterna');
      res := res || (case when v_text = 'unchanged' then 'PASS' else 'FAIL' end || ' saving the same department again changes nothing');

      v_text := public.mod_set_status(modr, idea, 'accepted', null, null, 17, 'Europe/Stockholm', null, null, 'faltassistenterna');
      select handled_by into v_text from public.ideas where id = idea;
      res := res || (case when v_text = 'faltassistenterna' then 'PASS' else 'FAIL' end || ' the department stays with a later status');

      v_text := public.mod_set_status(modr, idea, 'accepted', null, null, 17, 'Europe/Stockholm', null, null, 'Park!');
      res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' a malformed department key is refused');

      -- Back to Under granskning clears it.
      v_text := public.mod_set_status(modr, idea, 'under_review', null, null, 17, 'Europe/Stockholm', null, null, 'parkavdelningen');
      select handled_by into r from public.ideas where id = idea;
      res := res || (case when v_text = 'ok' and r.handled_by is null then 'PASS' else 'FAIL' end
        || ' Under granskning clears the department');
      select count(*) into v_int from public.moderation_log where target_id = idea and action = 'handler_remove';
      res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' clearing the department is logged');

      -- Planerad keeps its status and can change the department; other ideas cannot become Planerad here.
      v_text := public.mod_set_status(modr, planned_idea, 'planned', null, null, 17, 'Europe/Stockholm', null, null, 'stadsdelsnamnden');
      select handled_by into r from public.ideas where id = planned_idea;
      res := res || (case when v_text = 'ok' and r.handled_by = 'stadsdelsnamnden' then 'PASS' else 'FAIL' end
        || ' a Planerad idea can change its department');
      v_text := public.mod_set_status(modr, accepted_idea, 'planned', null, null, 17, 'Europe/Stockholm', null, null, null);
      res := res || (case when v_text = 'invalid' then 'PASS' else 'FAIL' end || ' Planerad cannot be set by hand');

      -- The old calls without the department still work and keep nothing.
      v_text := public.mod_set_status(modr, accepted_idea, 'sent_to_council', null, null);
      select handled_by into r from public.ideas where id = accepted_idea;
      res := res || (case when v_text = 'ok' and r.handled_by is null then 'PASS' else 'FAIL' end
        || ' a status change without a department leaves it empty (shown as Ungdomsrådet)');
    end if;

    -- What youth and moderators can read ----------------------------------------------------------------
    select count(*) into v_int from information_schema.columns
    where table_schema = 'public' and table_name in ('public_ideas', 'my_ideas') and column_name = 'handled_by';
    res := res || (case when v_int = 2 then 'PASS' else 'FAIL' end || ' public_ideas and my_ideas show the department');
    select handled_by into v_text from public.public_ideas where id = planned_idea;
    res := res || (case when v_text = 'stadsdelsnamnden' then 'PASS' else 'FAIL' end || ' public_ideas returns the department');

    -- Sample content (demo-content.sql) ---------------------------------------------------------------------
    -- A sample idea with many votes and a real idea with a few: the sample one is never eligible and comes after.
    insert into public.ideas (title, category, status, visibility, published_at, is_seed)
    values ('Phase 15 sample idea', 'sport', 'new', 'public', now() - interval '2 days', true)
    returning id into v_sample_idea;
    insert into public.ideas (title, category, status, visibility, published_at)
    values ('Phase 15 real idea', 'sport', 'new', 'public', now() - interval '2 days')
    returning id into v_real_idea;
    insert into public.votes (idea_id, created_at) select v_sample_idea, now() - interval '1 hour' from generate_series(1, 500);
    insert into public.votes (idea_id, created_at) select v_real_idea, now() - interval '1 hour' from generate_series(1, 3);
    select cr.eligible, cr.rank into v_s_eligible, v_s_rank from public.cycle_ranking(interval '3 months', 1) cr where cr.idea_id = v_sample_idea;
    select cr.eligible, cr.rank into v_r_eligible, v_r_rank from public.cycle_ranking(interval '3 months', 1) cr where cr.idea_id = v_real_idea;
    res := res || (case when v_s_eligible is false then 'PASS' else 'FAIL' end || ' a sample idea is never eligible for the monthly top 5');
    res := res || (case when v_r_eligible and v_s_rank > v_r_rank then 'PASS' else 'FAIL' end
      || ' a sample idea is listed after real ideas, even with more votes');
    select max(cr.rank) into v_int from public.cycle_ranking(interval '3 months', 1) cr
    join public.ideas i on i.id = cr.idea_id where not i.is_seed;
    select min(cr.rank) into v_logs from public.cycle_ranking(interval '3 months', 1) cr
    join public.ideas i on i.id = cr.idea_id where i.is_seed;
    res := res || (case when v_logs > v_int then 'PASS' else 'FAIL' end || ' every sample idea comes after every real idea');

    -- A sample account gets no email, whatever queues it; a real account still does.
    update public.profiles set is_seed = true where id = author;
    insert into public.email_outbox (user_id, kind) values (author, 'inactivity_notice');
    select count(*) into v_int from public.email_outbox where user_id = author;
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' an email for a sample account is never stored');
    insert into public.email_outbox (user_id, kind) values (modr, 'inactivity_notice');
    select count(*) into v_int from public.email_outbox where user_id = modr;
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' an email for a real account is still stored');

    -- The cleanup leaves sample accounts alone: the dry run counts one fewer unfinished account with the flag on.
    -- The test account looks like a sign-up that was never finished two days ago.
    update public.profiles set privacy_consent_at = null, created_at = now() - interval '2 days', last_active_at = null where id = author;
    update auth.users set created_at = now() - interval '2 days', last_sign_in_at = null where id = author;
    v_json := public.run_retention(p_dry_run => true, p_max_accounts => 100000);
    v_int := (v_json ->> 'unfinished_accounts')::int + (v_json ->> 'unfinished_waiting')::int;
    update public.profiles set is_seed = false where id = author;
    v_json := public.run_retention(p_dry_run => true, p_max_accounts => 100000);
    v_logs := (v_json ->> 'unfinished_accounts')::int + (v_json ->> 'unfinished_waiting')::int;
    res := res || (case when v_logs = v_int + 1 then 'PASS' else 'FAIL' end || ' the cleanup never counts a sample account');

    select count(*) into v_int from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_seed';
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' profiles has the is_seed column');

    -- Grants ----------------------------------------------------------------------------------------------
    select count(*) into v_int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'mod_set_status';
    res := res || (case when v_int = 1 then 'PASS' else 'FAIL' end || ' there is exactly one mod_set_status (the old version is gone)');
    for r in
      select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'mod_set_status'
    loop
      res := res || (case when not has_function_privilege('anon', r.oid, 'execute')
        and not has_function_privilege('authenticated', r.oid, 'execute')
        and has_function_privilege('service_role', r.oid, 'execute')
        then 'PASS' else 'FAIL' end || ' only server code can call mod_set_status');
    end loop;
    res := res || (case when has_table_privilege('anon', 'public.public_ideas', 'select')
      and has_table_privilege('authenticated', 'public.my_ideas', 'select')
      and not has_table_privilege('anon', 'public.my_ideas', 'select')
      and not has_table_privilege('authenticated', 'public.ideas', 'select')
      then 'PASS' else 'FAIL' end || ' the views keep their grants');

    raise exception 'phase15-rollback';
  exception when others then
    if sqlerrm <> 'phase15-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase15_checks();
