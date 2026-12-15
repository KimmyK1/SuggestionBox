-- Checks for the moderator area (phase 6). Run in the SQL editor after phase-6.sql.
-- Everything is rolled back at the end: nothing stays in the database. The result is one row per check,
-- PASS or FAIL. Uses the settings from src/config/app.ts: 10 reports per person per day.

create or replace function pg_temp.phase6_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  u uuid[];
  youth uuid; youth2 uuid; author uuid; modr uuid; adm uuid; gone_mod uuid;
  pub1 uuid; pub2 uuid; pub3 uuid; held1 uuid; rep1 uuid;
  v_text text;
  v_int int;
  v_bool boolean;
  r record;
begin
  begin
    -- 16 test accounts (the sign-up trigger gives each a youth profile).
    with made as (
      insert into auth.users (id, email, aud, role)
      select gen_random_uuid(), 'phase6-check-' || g || '@example.invalid', 'authenticated', 'authenticated'
      from generate_series(1, 16) g
      returning id
    )
    select array_agg(id) into u from made;
    youth := u[1]; youth2 := u[2]; author := u[3]; modr := u[4]; adm := u[5]; gone_mod := u[6];
    update public.profiles set role = 'moderator', display_name = 'Check Mod' where id = modr;
    update public.profiles set role = 'admin', display_name = 'Check Admin' where id = adm;
    update public.profiles set role = 'moderator', active = false where id = gone_mod;

    insert into public.ideas (author_id, title, category, visibility, published_at)
    values (author, 'Check public 1', 'annat', 'public', now()) returning id into pub1;
    insert into public.ideas (author_id, title, category, visibility, published_at)
    values (author, 'Check public 2', 'annat', 'public', now()) returning id into pub2;
    insert into public.ideas (author_id, title, category, visibility, published_at)
    values (author, 'Check public 3', 'annat', 'public', now()) returning id into pub3;
    insert into public.ideas (author_id, title, description, category, visibility, held_rule, held_at)
    values (author, 'Check held', 'Ring 070 123 45 67', 'annat', 'held', 'phone', now()) returning id into held1;
    insert into public.ideas (author_id, title, category, visibility, published_at)
    values (author, 'Check reported', 'annat', 'public', now()) returning id into rep1;

    -- Roles
    res := res || (case when public.is_active_staff(modr) and public.is_active_staff(adm)
      and not public.is_active_staff(youth) and not public.is_active_staff(gone_mod)
      then 'PASS' else 'FAIL' end || ' is_active_staff: moderator and admin yes, youth and deactivated no');
    res := res || (case when public.is_active_admin(adm) and not public.is_active_admin(modr)
      then 'PASS' else 'FAIL' end || ' is_active_admin: only the admin');

    -- Youth and deactivated staff cannot run moderator functions.
    begin
      perform public.mod_mark_reviewed(youth, array[pub1], false);
      res := res || 'FAIL a youth account could mark an idea as reviewed'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot mark ideas as reviewed'::text;
    end;
    begin
      perform public.mod_remove(gone_mod, pub1, 'other', null);
      res := res || 'FAIL a deactivated moderator could remove an idea'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a deactivated moderator cannot remove ideas'::text;
    end;
    begin
      perform public.mod_approve(youth, held1);
      res := res || 'FAIL a youth account could approve a held idea'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot approve held ideas'::text;
    end;
    res := res || (case when (select visibility from public.ideas where id = held1) = 'held'
      and (select reviewed_at from public.ideas where id = pub1) is null
      then 'PASS' else 'FAIL' end || ' refused calls changed nothing');

    -- Markera som granskad, in bulk, with the log
    v_int := public.mod_mark_reviewed(modr, array[pub1, pub2, held1], false);
    res := res || (case when v_int = 2
      and (select count(*) from public.ideas where id in (pub1, pub2) and reviewed_by = modr and reviewed_at is not null) = 2
      and (select reviewed_at from public.ideas where id = held1) is null
      then 'PASS' else 'FAIL' end || ' bulk mark reviewed marks public ideas only (' || v_int || ')');
    res := res || (case when (select count(*) from public.moderation_log where actor_id = modr and action = 'mark_reviewed' and target_id in (pub1, pub2)) = 2
      then 'PASS' else 'FAIL' end || ' every reviewed idea has a log row');
    v_int := public.mod_mark_reviewed(modr, array[pub1], false);
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' marking an already reviewed idea again does nothing');

    -- Reports (decision Q8)
    res := res || (case when public.report_idea(youth, rep1, 'mean', 10) = 'ok' then 'PASS' else 'FAIL' end || ' a youth can report an idea');
    res := res || (case when public.report_idea(youth, rep1, null, 10) = 'already' then 'PASS' else 'FAIL' end || ' only one report per person per idea');
    res := res || (case when public.report_idea(author, rep1, null, 10) = 'own' then 'PASS' else 'FAIL' end || ' nobody reports their own idea');
    res := res || (case when public.report_idea(modr, rep1, null, 10) = 'not_allowed' then 'PASS' else 'FAIL' end || ' staff cannot report');
    res := res || (case when public.report_idea(youth, held1, null, 10) = 'closed' then 'PASS' else 'FAIL' end || ' held ideas cannot be reported');
    v_text := public.report_idea(youth2, rep1, null, 1);
    res := res || (case when v_text = 'ok'
      and public.report_idea(youth2, pub3, null, 1) = 'too_many'
      then 'PASS' else 'FAIL' end || ' the daily report limit holds');
    res := res || (case when (select visibility from public.ideas where id = rep1) = 'public'
      then 'PASS' else 'FAIL' end || ' a reported idea stays public');

    -- Anmälda: Markera som granskad closes the reports and keeps the idea
    v_int := public.mod_mark_reviewed(modr, array[rep1], true);
    res := res || (case when v_int = 1
      and not exists (select 1 from public.reports where idea_id = rep1 and resolved_at is null)
      and (select count(*) from public.reports where idea_id = rep1 and resolved_by = modr) = 2
      and (select visibility from public.ideas where id = rep1) = 'public'
      and exists (select 1 from public.moderation_log where target_id = rep1 and action = 'reports_dismissed')
      then 'PASS' else 'FAIL' end || ' closing reports keeps the idea public and logs it');

    -- Godkänn
    -- The function runs first: Postgres does not promise left-to-right order inside one expression.
    v_text := public.mod_approve(modr, held1);
    res := res || (case when v_text = 'ok'
      and (select visibility = 'public' and published_at is not null and reviewed_by = modr from public.ideas where id = held1)
      and exists (select 1 from public.moderation_log where target_id = held1 and action = 'approve' and reason = 'phone')
      then 'PASS' else 'FAIL' end || ' approve publishes a held idea and logs the rule');
    res := res || (case when public.mod_approve(modr, held1) = 'gone' then 'PASS' else 'FAIL' end || ' approving twice says gone');

    -- Redigera
    perform public.report_idea(youth, pub3, 'personal_details', 10);
    res := res || (case when public.mod_edit(modr, pub3, 'Check public 3', null) = 'unchanged' then 'PASS' else 'FAIL' end || ' an edit without changes is not logged');
    v_text := public.mod_edit(modr, pub3, 'Check edited', 'Ny text');
    res := res || (case when v_text = 'ok'
      and (select title = 'Check edited' and description = 'Ny text' and reviewed_by = modr from public.ideas where id = pub3)
      and not exists (select 1 from public.reports where idea_id = pub3 and resolved_at is null)
      then 'PASS' else 'FAIL' end || ' edit changes both fields, counts as reviewed and closes reports');
    select before_text into v_text from public.moderation_log where target_id = pub3 and action = 'edit';
    res := res || (case when (v_text::jsonb ->> 'title') = 'Check public 3' and (v_text::jsonb -> 'description') = 'null'::jsonb
      then 'PASS' else 'FAIL' end || ' the original is kept in the log');
    begin
      perform public.mod_edit(modr, pub3, '', null);
      res := res || 'FAIL an empty title was saved'::text;
    exception when check_violation then
      res := res || 'PASS the database refuses an empty title'::text;
    end;

    -- Ta bort
    perform public.report_idea(youth, pub2, null, 10);
    v_text := public.mod_remove(modr, pub2, 'bullying', 'Namn på en elev');
    res := res || (case when v_text = 'ok'
      and (select visibility = 'removed' and removed_reason = 'bullying' and removed_note = 'Namn på en elev' from public.ideas where id = pub2)
      and not exists (select 1 from public.reports where idea_id = pub2 and resolved_at is null)
      and exists (select 1 from public.moderation_log where target_id = pub2 and action = 'remove' and reason = 'bullying: Namn på en elev')
      then 'PASS' else 'FAIL' end || ' remove hides the idea, keeps reason and note, closes reports, logs it');
    res := res || (case when public.mod_remove(modr, pub2, 'other', null) = 'gone' then 'PASS' else 'FAIL' end || ' removing twice says gone');
    res := res || (case when not exists (select 1 from public.public_ideas where id = pub2)
      then 'PASS' else 'FAIL' end || ' a removed idea leaves the public view');

    -- The author sees Borttagen with the reason category, never the note (my_ideas has no note column).
    select count(*) into v_int from information_schema.columns
    where table_schema = 'public' and table_name = 'my_ideas' and column_name in ('removed_note', 'author_id', 'reviewed_by');
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' my_ideas shows no moderator note and no staff ids');

    -- Staff
    res := res || (case when public.make_moderator(modr, u[7], 'Ny') = 'not_allowed' then 'PASS' else 'FAIL' end || ' a moderator cannot make moderators');
    v_text := public.make_moderator(adm, u[7], 'Ny Moderator');
    res := res || (case when v_text = 'ok'
      and (select role = 'moderator' and display_name = 'Ny Moderator' from public.profiles where id = u[7])
      and exists (select 1 from public.moderation_log where target_id = u[7] and action = 'invite' and actor_id = adm)
      then 'PASS' else 'FAIL' end || ' an admin makes a new account a moderator, logged');
    update public.profiles set age_confirmed_at = now(), privacy_consent_at = now() where id = u[8];
    res := res || (case when public.make_moderator(adm, u[8], 'X') = 'not_new'
      and (select role from public.profiles where id = u[8]) = 'youth'
      then 'PASS' else 'FAIL' end || ' a used youth account is never turned into staff');
    res := res || (case when public.set_staff_active(adm, adm, false) = 'self' then 'PASS' else 'FAIL' end || ' an admin cannot deactivate themselves');
    res := res || (case when public.set_staff_active(modr, u[7], false) = 'not_allowed' then 'PASS' else 'FAIL' end || ' a moderator cannot deactivate anyone');
    res := res || (case when public.set_staff_active(adm, youth, false) = 'gone'
      and (select active from public.profiles where id = youth)
      then 'PASS' else 'FAIL' end || ' set_staff_active never touches youth accounts');
    v_text := public.set_staff_active(adm, u[7], false);
    v_bool := public.is_active_staff(u[7]);
    res := res || (case when v_text = 'ok' and not v_bool
      and public.set_staff_active(adm, u[7], true) = 'ok'
      then 'PASS' else 'FAIL' end || ' deactivate works and reactivate works');
    res := res || (case when public.is_active_staff(u[7])
      and (select count(*) from public.moderation_log where target_id = u[7] and action in ('deactivate', 'reactivate')) = 2
      then 'PASS' else 'FAIL' end || ' reactivated again, both changes logged');

    -- Skicka ny inbjudan: admin only, active moderators whose link is unused, logged only when asked.
    res := res || (case when public.mod_reinvite(modr, u[7], false) = 'not_allowed'
      and public.mod_reinvite(adm, adm, false) = 'self'
      and public.mod_reinvite(adm, youth, false) = 'gone'
      and public.mod_reinvite(adm, gone_mod, false) = 'gone'
      then 'PASS' else 'FAIL' end || ' only an admin can resend, never to themselves, youth or deactivated staff');
    v_text := public.mod_reinvite(adm, u[7], false);
    res := res || (case when v_text = 'ok'
      and not exists (select 1 from public.moderation_log where target_id = u[7] and action = 'reinvite')
      then 'PASS' else 'FAIL' end || ' the check call allows an unused invitation and logs nothing');
    v_text := public.mod_reinvite(adm, u[7], true);
    res := res || (case when v_text = 'ok'
      and (select count(*) from public.moderation_log where target_id = u[7] and action = 'reinvite' and actor_id = adm) = 1
      then 'PASS' else 'FAIL' end || ' the log call writes one reinvite row');
    update auth.users set email_confirmed_at = now() where id = u[7];
    res := res || (case when public.mod_reinvite(adm, u[7], false) = 'used'
      then 'PASS' else 'FAIL' end || ' no new invitation once the link was used');

    select count(*) into v_int from public.staff_list() s where s.id = any (u);
    select bool_and(s.role in ('moderator', 'admin')) into v_bool from public.staff_list() s;
    res := res || (case when v_int = 4 and v_bool then 'PASS' else 'FAIL' end || ' staff_list returns staff only, never youth (' || v_int || ')');

    -- Retention: original text cleared after 30 days, rows deleted after 12 months
    update public.moderation_log set created_at = now() - interval '31 days' where target_id = pub3 and action = 'edit';
    insert into public.moderation_log (actor_id, action, target_type, target_id, created_at)
    values (modr, 'mark_reviewed', 'idea', pub1, now() - interval '13 months');
    perform public.purge_moderation_log(30, 12);
    res := res || (case when (select before_text from public.moderation_log where target_id = pub3 and action = 'edit') is null
      and exists (select 1 from public.moderation_log where target_id = pub3 and action = 'edit')
      and not exists (select 1 from public.moderation_log where created_at < now() - interval '12 months')
      and exists (select 1 from public.moderation_log where target_id = pub1 and action = 'mark_reviewed')
      then 'PASS' else 'FAIL' end || ' log retention clears old originals and deletes old rows only');

    -- Grants: none of the new functions can be called by anon or signed-in users directly.
    for r in
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'is_active_staff', 'is_active_admin', 'mod_mark_reviewed', 'mod_approve', 'mod_edit', 'mod_remove',
        'report_idea', 'staff_list', 'make_moderator', 'set_staff_active', 'mod_reinvite', 'purge_moderation_log')
    loop
      if has_function_privilege('anon', (select p2.oid from pg_proc p2 join pg_namespace n2 on n2.oid = p2.pronamespace where n2.nspname = 'public' and p2.proname = r.proname limit 1), 'execute')
        or has_function_privilege('authenticated', (select p2.oid from pg_proc p2 join pg_namespace n2 on n2.oid = p2.pronamespace where n2.nspname = 'public' and p2.proname = r.proname limit 1), 'execute') then
        res := res || ('FAIL ' || r.proname || ' can be called by anon or authenticated');
      end if;
    end loop;
    res := res || 'PASS grant check finished (any FAIL rows above name a function)'::text;

    -- Signed-in users cannot read or change roles, reports or the log directly.
    res := res || (case when not has_table_privilege('authenticated', 'public.profiles', 'update')
      and not has_table_privilege('authenticated', 'public.reports', 'select')
      and not has_table_privilege('authenticated', 'public.reports', 'insert')
      and not has_table_privilege('authenticated', 'public.moderation_log', 'select')
      and not has_table_privilege('anon', 'public.moderation_log', 'select')
      then 'PASS' else 'FAIL' end || ' no direct access to roles, reports or the log');

    raise exception 'phase6-rollback';
  exception when others then
    if sqlerrm <> 'phase6-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase6_checks();
