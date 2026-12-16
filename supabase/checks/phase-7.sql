-- Checks for merging duplicate ideas (phase 7). Run in the SQL editor after phase-7.sql.
-- Everything is rolled back at the end: nothing stays in the database. The result is one row per check,
-- PASS or FAIL. Uses the settings from src/config/app.ts: synonym groups, similarity 0.35, undo within
-- 7 days, votes counted for 3 months, at least 10 votes. Rules: docs/plan.md, section N.

create or replace function pg_temp.phase7_checks()
returns table (result text)
language plpgsql
as $$
declare
  res text[] := '{}';
  syn jsonb := '[["bowla","bowling","bowlingkväll"],["gaming","gamingturnering","spel","tv-spel","esport","e-sport"],["fritidsgård","fritidsgården","fritis","gården"],["film","filmkväll","bio","utomhusbio"]]';
  u uuid[];
  modr uuid; adm uuid; youth uuid; gone_mod uuid;
  auth_a uuid; auth_b uuid; auth_c uuid;
  v1 uuid; v2 uuid; v3 uuid; v4 uuid; v5 uuid;
  idea_a uuid; idea_b uuid; idea_c uuid; idea_d uuid; idea_e uuid; idea_f uuid;
  idea_held uuid; idea_rev uuid; idea_g uuid; idea_h uuid;
  short_a text; short_b text; short_held text; short_c text;
  merge1 uuid; merge2 uuid; merge3 uuid;
  v_text text;
  v_int int;
  v_int2 int;
  v_bool boolean;
  v_ts timestamptz;
  r record;
begin
  begin
    -- A month that closed and was not prepared yet would block merges (plan N1-10). In the checks
    -- every past month counts as prepared, inside the rollback.
    update public.cycles set prepared_at = coalesce(prepared_at, now()) where closes_at <= now();

    with made as (
      insert into auth.users (id, email, aud, role)
      select gen_random_uuid(), 'phase7-check-' || g || '@example.invalid', 'authenticated', 'authenticated'
      from generate_series(1, 13) g
      returning id
    )
    select array_agg(id) into u from made;
    modr := u[1]; adm := u[2]; youth := u[3]; gone_mod := u[4];
    auth_a := u[5]; auth_b := u[6]; auth_c := u[7];
    v1 := u[8]; v2 := u[9]; v3 := u[10]; v4 := u[11]; v5 := u[12];
    update public.profiles set role = 'moderator', display_name = 'Check Mod' where id = modr;
    update public.profiles set role = 'admin', display_name = 'Check Admin' where id = adm;
    update public.profiles set role = 'moderator', active = false where id = gone_mod;

    insert into public.ideas (author_id, title, description, category, visibility, published_at, created_at)
    values (auth_a, 'Bowling med kvällsfika varje fredag', 'Hyr banor i Brommaplan', 'annat', 'public', now() - interval '6 months', now() - interval '6 months')
    returning id, short_id into idea_a, short_a;
    insert into public.ideas (author_id, title, category, visibility, published_at)
    values (auth_b, 'Bowla med kvällsfika på fredagar', 'annat', 'public', now())
    returning id, short_id into idea_b, short_b;
    insert into public.ideas (author_id, title, category, visibility, published_at)
    values (auth_c, 'Bowlingkväll med kvällsfika en fredag', 'annat', 'public', now())
    returning id, short_id into idea_c, short_c;
    insert into public.ideas (author_id, title, category, visibility, published_at)
    values (auth_c, 'Schackklubb på torsdagar för nybörjare', 'annat', 'public', now()) returning id into idea_d;
    insert into public.ideas (author_id, title, category, visibility, published_at, status, status_changed_at)
    values (auth_a, 'Schackklubb på torsdagar för alla', 'annat', 'public', now(), 'under_review', now()) returning id into idea_e;
    insert into public.ideas (author_id, title, category, visibility, published_at, status, status_changed_at)
    values (auth_a, 'Schackklubb torsdagar nybörjare gratis', 'annat', 'public', now(), 'sent_to_council', now()) returning id into idea_f;
    insert into public.ideas (author_id, title, description, category, visibility, held_rule, held_at)
    values (auth_b, 'Bowla med kvällsfika fredag', 'Ring 070 123 45 67', 'annat', 'held', 'phone', now())
    returning id, short_id into idea_held, short_held;
    insert into public.ideas (author_id, title, category, visibility, removed_reason)
    values (auth_b, 'Bowling med kvällsfika fredagar nu', 'annat', 'removed', 'other') returning id into idea_rev;
    insert into public.ideas (author_id, title, category, visibility, published_at)
    values (auth_c, 'Filmkväll utomhus i parken på sommaren', 'annat', 'public', now()) returning id into idea_g;
    insert into public.ideas (author_id, title, category, visibility, published_at)
    values (auth_c, 'Utomhusbio i parken på sommaren', 'annat', 'public', now()) returning id into idea_h;

    -- Votes: v1 votes A (1 month ago) and B (2 months ago), v2 only A, v3 only B,
    -- v4 voted B 4 months ago (outside the 3-month window), auth_a votes B.
    insert into public.votes (idea_id, user_id, created_at) values
      (idea_a, v1, now() - interval '1 month'),
      (idea_b, v1, now() - interval '2 months'),
      (idea_a, v2, now() - interval '10 days'),
      (idea_b, v3, now() - interval '5 days'),
      (idea_b, v4, now() - interval '4 months'),
      (idea_b, auth_a, now() - interval '3 days');
    insert into public.idea_followers (idea_id, user_id, reason) values
      (idea_a, auth_a, 'author'), (idea_b, auth_b, 'author'), (idea_c, auth_c, 'author'),
      (idea_a, v1, 'voter'), (idea_a, v2, 'voter'), (idea_b, v1, 'voter'), (idea_b, v3, 'voter'),
      (idea_b, v4, 'voter'), (idea_b, auth_a, 'voter');
    insert into public.reports (idea_id, user_id, reason) values (idea_b, v2, 'other');

    -- Text normalising and similarity
    res := res || (case when public.search_norm('Bowling, på FREDAG!', syn) = 'bowla på fredag'
      and public.search_norm('Fritis på Åkeshov', syn) = 'fritidsgård på åkeshov'
      and public.search_norm('TV-spel och e-sport', syn) = 'gaming och gaming'
      and public.search_norm('', syn) = '' and public.search_norm(null, syn) = ''
      then 'PASS' else 'FAIL' end || ' search_norm: lower case, punctuation, synonyms, Å (got "'
      || public.search_norm('Bowling, på FREDAG!', syn) || '")');

    select array_agg(s.idea_id) into u from public.similar_ideas('bowla med kvällsfika fredagar', syn, 0.35, 50) s;
    res := res || (case when idea_a = any (u) and idea_b = any (u) and idea_c = any (u)
      and not (idea_held = any (u)) and not (idea_rev = any (u)) and not (idea_d = any (u))
      then 'PASS' else 'FAIL' end || ' similar_ideas finds synonyms, never held, removed or unrelated ideas');
    select array_agg(s.idea_id) into u from public.similar_ideas('Utomhusbio i parken', syn, 0.35, 50) s;
    res := res || (case when idea_g = any (u) and idea_h = any (u)
      then 'PASS' else 'FAIL' end || ' similar_ideas: filmkväll and utomhusbio are the same word');
    select array_agg(s.idea_id) into u from public.similar_ideas('Schackklubb på torsdagar', syn, 0.35, 50, true) s;
    res := res || (case when idea_d = any (u) and not (idea_e = any (u)) and not (idea_f = any (u))
      then 'PASS' else 'FAIL' end || ' similar_ideas with only Ny ideas (duplicate hint)');
    select array_agg(s.idea_id) into u from public.similar_ideas('bowla med kvällsfika fredagar', syn, 0.35, 50, true, idea_b, auth_c) s;
    res := res || (case when idea_a = any (u) and not (idea_b = any (u)) and not (idea_c = any (u))
      then 'PASS' else 'FAIL' end || ' similar_ideas leaves out one idea and one author''s ideas');
    select count(*) into v_int from public.similar_ideas('   ', syn, 0.0, 50);
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' similar_ideas with empty text finds nothing');

    select count(*) into v_int from public.merge_candidate_pairs(syn, 0.35, 10000) p
    where (p.first_idea, p.second_idea) in ((least(idea_a, idea_b), greatest(idea_a, idea_b)));
    select count(*) into v_int2 from public.merge_candidate_pairs(syn, 0.35, 10000) p
    where (p.first_idea, p.second_idea) in ((least(idea_e, idea_f), greatest(idea_e, idea_f)));
    res := res || (case when v_int = 1 and v_int2 = 0 then 'PASS' else 'FAIL' end
      || ' candidate pairs: Ny duplicates yes, two ideas that both left the cycle no');
    select count(*) into v_int from public.merge_candidate_pairs(syn, 0.35, 10000) p
    where idea_held in (p.first_idea, p.second_idea) or idea_rev in (p.first_idea, p.second_idea);
    res := res || (case when v_int = 0 then 'PASS' else 'FAIL' end || ' candidate pairs never include held or removed ideas');

    -- Combined count without counting anyone twice: A has v1, v2; B has v1, v3, v4, auth_a.
    res := res || (case when public.combined_votes(array[idea_a, idea_b]) = 5
      then 'PASS' else 'FAIL' end || ' combined count counts a shared voter once ('
      || public.combined_votes(array[idea_a, idea_b]) || ')');

    -- Access
    begin
      perform public.mod_merge(youth, idea_a, array[idea_b]);
      res := res || 'FAIL a youth account could merge'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot merge'::text;
    end;
    begin
      perform public.mod_merge(gone_mod, idea_a, array[idea_b]);
      res := res || 'FAIL a deactivated moderator could merge'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a deactivated moderator cannot merge'::text;
    end;
    begin
      perform public.mod_dismiss_merge(youth, array[idea_a, idea_b]);
      res := res || 'FAIL a youth account could dismiss a suggestion'::text;
    exception when insufficient_privilege then
      res := res || 'PASS a youth account cannot dismiss suggestions'::text;
    end;
    res := res || (case when (select merged_into from public.ideas where id = idea_b) is null
      then 'PASS' else 'FAIL' end || ' refused calls changed nothing');

    -- Rules for what can be merged
    res := res || (case when public.mod_merge(modr, idea_a, array[idea_a, idea_b]) = 'invalid'
      and public.mod_merge(modr, idea_a, array[]::uuid[]) = 'invalid'
      and public.mod_merge(modr, idea_a, array[idea_b], '', null) = 'invalid'
      then 'PASS' else 'FAIL' end || ' merging an idea into itself, nothing, or an empty title is refused');
    res := res || (case when public.mod_merge(modr, idea_d, array[idea_e]) = 'stale'
      and public.mod_merge(modr, idea_d, array[idea_f]) = 'stale'
      then 'PASS' else 'FAIL' end || ' ideas Under granskning or Hos rådet cannot be merged away');
    res := res || (case when public.mod_merge(modr, idea_a, array[idea_held]) = 'stale'
      and public.mod_merge(modr, idea_held, array[idea_b]) = 'stale'
      and public.mod_merge(modr, idea_rev, array[idea_b]) = 'stale'
      and public.mod_merge(modr, idea_a, array[idea_rev]) = 'stale'
      then 'PASS' else 'FAIL' end || ' held and removed ideas cannot be merged either way');

    -- While a month is closing (plan N1-10)
    insert into public.cycles (month, closes_at) values ('2001-01-01', now() - interval '5 minutes');
    res := res || (case when public.mod_merge(modr, idea_a, array[idea_b]) = 'cycle_closing'
      and (select merged_into from public.ideas where id = idea_b) is null
      then 'PASS' else 'FAIL' end || ' no merge while a closed month waits for its top 5');
    delete from public.cycles where month = '2001-01-01';

    -- Counted votes before the merge, for comparison
    select count(*) into v_int from public.votes where idea_id in (idea_a, idea_b);

    -- The merge: B into A
    res := res || (case when public.mod_merge(modr, idea_a, array[idea_b]) = 'ok'
      then 'PASS' else 'FAIL' end || ' moderator merges B into A');
    select id into merge1 from public.merge_suggestions where main_idea_id = idea_a and status = 'confirmed';
    res := res || (case when (select merged_into from public.ideas where id = idea_b) = idea_a
      and not exists (select 1 from public.public_ideas where id = idea_b)
      then 'PASS' else 'FAIL' end || ' B points at A and leaves the public lists');
    res := res || (case when (select count(*) from public.votes where idea_id in (idea_a, idea_b)) = v_int
      and (select created_at from public.votes where idea_id = idea_b and user_id = v4) < now() - interval '119 days'
      then 'PASS' else 'FAIL' end || ' no vote row was copied, moved or re-dated');
    res := res || (case when (select total_votes from public.public_ideas where id = idea_a) = 5
      then 'PASS' else 'FAIL' end || ' A shows 5 voters: v1 once, v2, v3, v4, author of A ('
      || (select total_votes from public.public_ideas where id = idea_a) || ')');
    select cr.counted_votes into v_int from public.cycle_ranking(interval '3 months', 10) cr where cr.idea_id = idea_a;
    res := res || (case when v_int = 4
      then 'PASS' else 'FAIL' end || ' ranking counts 4: the 4-month-old vote stays outside the window, v1 once (' || v_int || ')');
    select cr.reached_at into v_ts from public.cycle_ranking(interval '3 months', 10) cr where cr.idea_id = idea_a;
    res := res || (case when v_ts > now() - interval '4 days' and v_ts < now() - interval '2 days'
      then 'PASS' else 'FAIL' end || ' tie time uses the original vote dates');
    res := res || (case when public.combined_votes(array[idea_a]) = 5
      then 'PASS' else 'FAIL' end || ' combined count of the kept idea after the merge');

    res := res || (case when (select reason from public.idea_followers where idea_id = idea_a and user_id = auth_b) = 'merged'
      and (select reason from public.idea_followers where idea_id = idea_a and user_id = v3) = 'merged'
      and (select reason from public.idea_followers where idea_id = idea_a and user_id = v4) = 'merged'
      and (select reason from public.idea_followers where idea_id = idea_a and user_id = v1) = 'voter'
      and (select reason from public.idea_followers where idea_id = idea_a and user_id = auth_a) = 'author'
      then 'PASS' else 'FAIL' end || ' author and voters of B follow A; existing rows kept');
    res := res || (case when (select count(*) from public.merge_followers where merge_id = merge1) = 3
      then 'PASS' else 'FAIL' end || ' the merge stored exactly the 3 follower rows it added');
    res := res || (case when (select resolved_by from public.reports where idea_id = idea_b) = modr
      and (select reviewed_by from public.ideas where id = idea_b) = modr
      then 'PASS' else 'FAIL' end || ' reports on B closed and B marked reviewed');
    res := res || (case when exists (
        select 1 from public.moderation_log where actor_id = modr and action = 'merge' and target_type = 'merge' and target_id = merge1)
      then 'PASS' else 'FAIL' end || ' merge logged in Logg');
    res := res || (case when public.mod_merge(modr, idea_c, array[idea_b]) = 'stale'
      then 'PASS' else 'FAIL' end || ' an idea already merged cannot be merged again');

    -- Votes after the merge
    res := res || (case when public.cast_vote(v3, idea_a) = 'already'
      and not exists (select 1 from public.votes where idea_id = idea_a and user_id = v3)
      then 'PASS' else 'FAIL' end || ' a voter of B gets "already" on A, no second vote');
    res := res || (case when public.cast_vote(v3, idea_b) = 'closed'
      then 'PASS' else 'FAIL' end || ' the merged idea takes no votes');
    perform set_config('request.jwt.claim.sub', v3::text, true);
    res := res || (case when (select array_agg(idea_id) from public.my_votes) = array[idea_a]
      then 'PASS' else 'FAIL' end || ' my_votes shows the vote on B under A');
    perform set_config('request.jwt.claim.sub', v1::text, true);
    res := res || (case when (select count(*) from public.my_votes where idea_id = idea_a) = 1
      and (select count(*) from public.my_votes) = 1
      then 'PASS' else 'FAIL' end || ' my_votes lists A once for someone who voted both');
    perform set_config('request.jwt.claim.sub', '', true);
    v_text := public.remove_vote(v3, idea_a);
    res := res || (case when v_text = 'ok'
      and not exists (select 1 from public.votes where user_id = v3)
      and not exists (select 1 from public.idea_followers where idea_id = idea_a and user_id = v3)
      then 'PASS' else 'FAIL' end || ' unvoting A removes the vote on B and the follow');
    res := res || (case when public.cast_vote(v5, idea_a) = 'ok'
      then 'PASS' else 'FAIL' end || ' a new voter can still vote on A');

    -- Mina idéer and links
    perform set_config('request.jwt.claim.sub', auth_b::text, true);
    select * into r from public.my_ideas where id = idea_b;
    res := res || (case when r.kept_short_id = short_a and r.kept_status = 'new'
      and r.kept_total_votes = (select total_votes from public.public_ideas where id = idea_a)
      and r.title = 'Bowla med kvällsfika på fredagar'
      then 'PASS' else 'FAIL' end || ' Mina idéer: B''s author keeps the card with A''s link, status and count');
    perform set_config('request.jwt.claim.sub', auth_a::text, true);
    res := res || (case when (select kept_short_id from public.my_ideas where id = idea_a) is null
      and (select count(*) from public.my_ideas where id = idea_b) = 0
      then 'PASS' else 'FAIL' end || ' Mina idéer: A''s author sees only A, never B''s card');
    perform set_config('request.jwt.claim.sub', '', true);
    res := res || (case when not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name in ('my_ideas', 'public_ideas') and column_name in ('author_id', 'reviewed_by'))
      then 'PASS' else 'FAIL' end || ' no author or staff column in the youth views');

    select kind, short_id into r from public.resolve_idea_link(short_b);
    res := res || (case when r.kind = 'merged' and r.short_id = short_a
      then 'PASS' else 'FAIL' end || ' link to B redirects to A');
    select kind, short_id into r from public.resolve_idea_link(short_a);
    res := res || (case when r.kind = 'idea' and r.short_id = short_a
      then 'PASS' else 'FAIL' end || ' link to A opens A');
    res := res || (case when not exists (select 1 from public.resolve_idea_link(short_held))
      and not exists (select 1 from public.resolve_idea_link('nope-not-an-id'))
      then 'PASS' else 'FAIL' end || ' held and unknown links give nothing (404)');
    select kind into v_text from public.resolve_idea_link((select short_id from public.ideas where id = idea_rev));
    res := res || (case when v_text = 'removed' then 'PASS' else 'FAIL' end || ' removed idea link says removed');

    -- The author cannot delete a merged idea or a kept idea with merged ideas
    res := res || (case when not public.delete_own_idea(auth_b, idea_b) and not public.delete_own_idea(auth_a, idea_a)
      then 'PASS' else 'FAIL' end || ' merged and kept ideas cannot be deleted by their authors');

    -- Second merge: A (with B) into C, with a new text for C. B must move to C as well.
    res := res || (case when public.mod_merge(modr, idea_c, array[idea_a], 'Bowling med kvällsfika på fredagar', 'Hyr banor') = 'ok'
      then 'PASS' else 'FAIL' end || ' moderator merges A (which has B) into C with new text');
    select id into merge2 from public.merge_suggestions where main_idea_id = idea_c and status = 'confirmed';
    res := res || (case when (select merged_into from public.ideas where id = idea_a) = idea_c
      and (select merged_into from public.ideas where id = idea_b) = idea_c
      then 'PASS' else 'FAIL' end || ' merges stay one level deep: B now points at C');
    res := res || (case when (select title from public.ideas where id = idea_c) = 'Bowling med kvällsfika på fredagar'
      and exists (select 1 from public.moderation_log where action = 'edit' and target_id = idea_c
        and before_text like '%Bowlingkväll med kvällsfika en fredag%')
      then 'PASS' else 'FAIL' end || ' new text saved, original kept in the log');
    select kind, short_id into r from public.resolve_idea_link(short_b);
    res := res || (case when r.kind = 'merged' and r.short_id = short_c
      then 'PASS' else 'FAIL' end || ' link to B now goes straight to C (one hop)');
    res := res || (case when (select total_votes from public.public_ideas where id = idea_c) = 5
      then 'PASS' else 'FAIL' end || ' C counts all distinct voters of A, B and C ('
      || (select total_votes from public.public_ideas where id = idea_c) || ')');

    -- Undo
    begin
      perform public.mod_undo_merge(modr, merge2, 7);
      res := res || 'FAIL a moderator could undo a merge'::text;
    exception when insufficient_privilege then
      res := res || 'PASS only an admin can undo a merge'::text;
    end;
    res := res || (case when public.mod_undo_merge(adm, merge1, 7) = 'later_merge'
      then 'PASS' else 'FAIL' end || ' the older merge cannot be undone before the later one');
    insert into public.cycles (month, closes_at) values ('2001-01-01', now() - interval '5 minutes');
    res := res || (case when public.mod_undo_merge(adm, merge2, 7) = 'cycle_closing'
      then 'PASS' else 'FAIL' end || ' no undo while a closed month waits for its top 5');
    delete from public.cycles where month = '2001-01-01';

    v_text := public.mod_undo_merge(adm, merge2, 7);
    res := res || (case when v_text = 'ok'
      and (select merged_into from public.ideas where id = idea_a) is null
      and (select merged_into from public.ideas where id = idea_b) = idea_a
      then 'PASS' else 'FAIL' end || ' undo of the later merge puts A back and B back under A');
    res := res || (case when (select status from public.merge_suggestions where id = merge2) = 'undone'
      and (select undone_by from public.merge_suggestions where id = merge2) = adm
      and exists (select 1 from public.moderation_log where action = 'undo_merge' and target_id = merge2 and actor_id = adm)
      then 'PASS' else 'FAIL' end || ' undo saved and logged');
    res := res || (case when not exists (
        select 1 from public.idea_followers f join public.merge_followers mf on mf.user_id = f.user_id and mf.idea_id = f.idea_id
        where mf.merge_id = merge2)
      then 'PASS' else 'FAIL' end || ' follower rows added by the later merge are gone');
    res := res || (case when public.mod_undo_merge(adm, merge2, 7) = 'gone'
      then 'PASS' else 'FAIL' end || ' undoing twice does nothing');

    v_text := public.mod_undo_merge(adm, merge1, 7);
    res := res || (case when v_text = 'ok'
      and (select merged_into from public.ideas where id = idea_b) is null
      and exists (select 1 from public.public_ideas where id = idea_b)
      then 'PASS' else 'FAIL' end || ' undo of the first merge brings B back');
    res := res || (case when not exists (select 1 from public.idea_followers where idea_id = idea_a and user_id in (auth_b, v4))
      and (select reason from public.idea_followers where idea_id = idea_a and user_id = v1) = 'voter'
      and (select reason from public.idea_followers where idea_id = idea_a and user_id = auth_a) = 'author'
      then 'PASS' else 'FAIL' end || ' undo removes only the follows the merge added');
    res := res || (case when (select total_votes from public.public_ideas where id = idea_b) = 3
      and (select total_votes from public.public_ideas where id = idea_a) = 3
      then 'PASS' else 'FAIL' end || ' counts are right at once after undo (A 3, B 3)');
    select kind, short_id into r from public.resolve_idea_link(short_b);
    res := res || (case when r.kind = 'idea' and r.short_id = short_b
      then 'PASS' else 'FAIL' end || ' link to B opens B again after undo');

    -- Undo window
    res := res || (case when public.mod_merge(modr, idea_g, array[idea_h]) = 'ok'
      then 'PASS' else 'FAIL' end || ' merge of the film ideas');
    select id into merge3 from public.merge_suggestions where main_idea_id = idea_g and status = 'confirmed';
    update public.merge_suggestions set decided_at = now() - interval '7 days 1 minute' where id = merge3;
    res := res || (case when public.mod_undo_merge(adm, merge3, 7) = 'expired'
      and (select merged_into from public.ideas where id = idea_h) = idea_g
      then 'PASS' else 'FAIL' end || ' no undo after 7 days');

    -- A kept idea may have any status; a new duplicate can join an idea that is Under granskning.
    res := res || (case when public.mod_merge(modr, idea_e, array[idea_d]) = 'ok'
      and (select status from public.ideas where id = idea_e) = 'under_review'
      then 'PASS' else 'FAIL' end || ' a Ny idea can be merged into one Under granskning; its status is kept');

    -- Dismiss
    res := res || (case when public.mod_dismiss_merge(modr, array[idea_a]) = 'invalid'
      then 'PASS' else 'FAIL' end || ' dismissing needs at least two ideas');
    v_text := public.mod_dismiss_merge(modr, array[idea_a, idea_b, idea_c]);
    res := res || (case when v_text = 'ok'
      and not exists (
        select 1 from public.merge_candidate_pairs(syn, 0.35, 10000) p
        where p.first_idea in (idea_a, idea_b, idea_c) and p.second_idea in (idea_a, idea_b, idea_c))
      and exists (select 1 from public.moderation_log where action = 'dismiss_merge' and actor_id = modr)
      then 'PASS' else 'FAIL' end || ' a dismissed group is never suggested again, and it is logged');
    res := res || (case when public.mod_merge(modr, idea_a, array[idea_b]) = 'ok'
      then 'PASS' else 'FAIL' end || ' a dismissed pair can still be merged by hand');

    -- Grants
    for r in
      select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'search_norm', 'idea_text_score', 'similar_ideas', 'merge_candidate_pairs', 'combined_votes',
        'cast_vote', 'remove_vote', 'resolve_idea_link', 'cycle_is_closing', 'mod_merge',
        'mod_dismiss_merge', 'mod_undo_merge')
    loop
      if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then
        res := res || ('FAIL ' || r.proname || ' can be called by anon or authenticated');
      end if;
    end loop;
    res := res || 'PASS grant check finished (any FAIL rows above name a function)'::text;
    res := res || (case when not has_table_privilege('authenticated', 'public.merge_members', 'select')
      and not has_table_privilege('authenticated', 'public.merge_followers', 'select')
      and not has_table_privilege('authenticated', 'public.merge_suggestions', 'select')
      and not has_table_privilege('anon', 'public.merge_suggestions', 'select')
      then 'PASS' else 'FAIL' end || ' no direct access to merge tables');

    raise exception 'phase7-rollback';
  exception when others then
    if sqlerrm <> 'phase7-rollback' then
      res := res || ('FAIL the checks stopped with an error: ' || sqlerrm);
    end if;
  end;
  return query select unnest(res);
end;
$$;

select * from pg_temp.phase7_checks();
