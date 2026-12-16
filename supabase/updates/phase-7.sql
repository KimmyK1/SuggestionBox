-- Phase 7 (merging duplicate ideas). Run once in the SQL editor if schema.sql was applied before phase 7.
-- New projects get this from schema.sql and do not need this file. Safe to run again.
-- Rules and edge cases: docs/plan.md, section N.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- merge_suggestions keeps one row per merge (status confirmed, later undone) and one row per dismissed
-- group (status dismissed). Suggestions themselves are computed when the Dubbletter tab opens.
alter table public.merge_suggestions add column if not exists undone_by uuid references public.profiles (id) on delete set null;
alter table public.merge_suggestions add column if not exists undone_at timestamptz;
create index if not exists merge_suggestions_status_idx on public.merge_suggestions (status, decided_at);

-- Every idea a merge changed, with where it pointed before, so undo restores exactly.
create table if not exists public.merge_members (
  merge_id uuid not null references public.merge_suggestions (id) on delete cascade,
  idea_id uuid not null references public.ideas (id) on delete cascade,
  previous_merged_into uuid references public.ideas (id) on delete set null,
  primary key (merge_id, idea_id)
);

-- Every follower row a merge added, so undo removes only those.
create table if not exists public.merge_followers (
  merge_id uuid not null references public.merge_suggestions (id) on delete cascade,
  idea_id uuid not null references public.ideas (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (merge_id, user_id)
);
create index if not exists merge_members_idea_idx on public.merge_members (idea_id);
create index if not exists merge_followers_user_idx on public.merge_followers (user_id);

alter table public.merge_members enable row level security;
alter table public.merge_followers enable row level security;
revoke all on public.merge_members, public.merge_followers from anon, authenticated;
grant all on public.merge_members, public.merge_followers to service_role;

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------

-- Votes on an idea that was merged are reported under the kept idea, once, so the deck skips it and
-- the detail shows Röstat (plan N1-3).
create or replace view public.my_votes with (security_barrier) as
  select coalesce(i.merged_into, v.idea_id) as idea_id, min(v.created_at) as created_at
  from public.votes v
  join public.ideas i on i.id = v.idea_id
  where v.user_id = auth.uid()
  group by coalesce(i.merged_into, v.idea_id);

-- Mina idéer: the author of a merged idea keeps their card and sees the kept idea's link, status and
-- combined count (plan N1-19). Nothing about the kept idea's author. The kept_* columns are empty
-- when the kept idea is not public.
create or replace view public.my_ideas with (security_barrier) as
  select
    i.id, i.short_id, i.title, i.description, i.category, i.place, i.wants_to_help, i.status,
    i.status_reason, i.status_reason_en, i.visibility, i.removed_reason, i.council_reply, i.council_reply_en,
    i.merged_into, i.created_at,
    i.outcome, i.outcome_en, i.status_changed_at, i.published_at, i.is_seed,
    (
      select count(distinct coalesce(v.user_id::text, 'deleted-' || v.id))
      from public.idea_family f
      join public.votes v on v.idea_id = f.member_id
      where f.idea_id = i.id
    )::int as total_votes,
    k.short_id as kept_short_id,
    k.status as kept_status,
    (
      select count(distinct coalesce(v.user_id::text, 'deleted-' || v.id))
      from public.idea_family f
      join public.votes v on v.idea_id = f.member_id
      where f.idea_id = k.id
    )::int as kept_total_votes
  from public.ideas i
  left join public.ideas k on k.id = i.merged_into and k.visibility = 'public' and k.merged_into is null
  where i.author_id = auth.uid();

-- ---------------------------------------------------------------------------
-- Similarity (brief 5.9). The synonym groups come from src/config/app.ts as a JSON array of arrays;
-- every word of a group is replaced by the group's first word on both sides (plan N1-24).
-- ---------------------------------------------------------------------------

create or replace function public.search_norm(p_text text, p_synonyms jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(string_agg(coalesce(s.canon, w.word), ' ' order by w.n), '')
  from regexp_split_to_table(
    translate(lower(coalesce(p_text, '')), 'ÅÄÖÉÜ', 'åäöéü'),
    '[^a-z0-9åäöéüæø-]+'
  ) with ordinality as w(word, n)
  left join lateral (
    select g ->> 0 as canon
    from jsonb_array_elements(coalesce(p_synonyms, '[]'::jsonb)) g
    where jsonb_typeof(g) = 'array' and g ? w.word
    limit 1
  ) s on true
  where trim(both '-' from w.word) <> '';
$$;

-- Score between a text and an idea: the best of title against title-like text and full text against full text.
create or replace function public.idea_text_score(p_query text, p_title text, p_full text)
returns real
language sql
immutable
set search_path = ''
as $$
  select greatest(extensions.similarity(p_title, p_query), extensions.similarity(p_full, p_query));
$$;

-- The old version (phase 1) took text that the server had to prepare itself. Replaced.
drop function if exists public.similar_ideas(text, real, int, uuid);

-- Ideas similar to a text. Used by the duplicate hint (p_only_new, p_exclude_author) and by the
-- Slå ihop dialog (p_exclude_idea). Only public ideas that are not merged.
create or replace function public.similar_ideas(
  p_text text,
  p_synonyms jsonb,
  p_threshold real,
  p_limit int,
  p_only_new boolean default false,
  p_exclude_idea uuid default null,
  p_exclude_author uuid default null
)
returns table (idea_id uuid, similarity real)
language sql
stable
security definer
set search_path = ''
as $$
  with q as (select public.search_norm(p_text, p_synonyms) as t),
  scored as (
    select
      i.id,
      public.idea_text_score(
        q.t,
        public.search_norm(i.title, p_synonyms),
        public.search_norm(i.title || ' ' || coalesce(i.description, ''), p_synonyms)
      ) as score
    from public.ideas i, q
    where i.visibility = 'public'
      and i.merged_into is null
      and (not p_only_new or i.status = 'new')
      and (p_exclude_idea is null or i.id <> p_exclude_idea)
      and (p_exclude_author is null or i.author_id is distinct from p_exclude_author)
      and q.t <> ''
  )
  select s.id, s.score from scored s
  where s.score >= p_threshold
  order by s.score desc, s.id
  limit greatest(p_limit, 0);
$$;

-- Pairs of ideas that look like duplicates, for the Dubbletter tab (plan N1-25 to N1-28).
-- Both public and not merged, at least one of them Ny, and never a pair a moderator dismissed
-- (in the same dismissed group). The server groups the pairs.
create or replace function public.merge_candidate_pairs(p_synonyms jsonb, p_threshold real, p_limit int)
returns table (first_idea uuid, second_idea uuid, similarity real)
language sql
stable
security definer
set search_path = ''
as $$
  with c as materialized (
    select
      i.id,
      i.status,
      public.search_norm(i.title, p_synonyms) as t,
      public.search_norm(i.title || ' ' || coalesce(i.description, ''), p_synonyms) as f
    from public.ideas i
    where i.visibility = 'public' and i.merged_into is null
  ),
  scored as (
    select
      a.id as idea_a,
      b.id as idea_b,
      greatest(
        extensions.similarity(a.t, b.t),
        extensions.similarity(a.f, b.f)
      ) as score
    from c a
    join c b on a.id < b.id
    where (a.status = 'new' or b.status = 'new') and a.t <> '' and b.t <> ''
  )
  select s.idea_a, s.idea_b, s.score
  from scored s
  where s.score >= p_threshold
    and not exists (
      select 1 from public.merge_suggestions d
      where d.status = 'dismissed'
        and array[s.idea_a, s.idea_b] <@ (array[d.main_idea_id] || d.idea_ids)
    )
  order by s.score desc, s.idea_a, s.idea_b
  limit greatest(p_limit, 0);
$$;

-- Distinct voters across a set of ideas and everything merged into them (the combined count
-- in the Dubbletter tab, without counting anyone twice).
create or replace function public.combined_votes(p_ideas uuid[])
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct coalesce(v.user_id::text, 'deleted-' || v.id))::int
  from public.idea_family f
  join public.votes v on v.idea_id = f.member_id
  where f.idea_id = any (p_ideas);
$$;

-- ---------------------------------------------------------------------------
-- Votes inside a family (plan N1-3, N1-4)
-- ---------------------------------------------------------------------------

create or replace function public.cast_vote(p_user uuid, p_idea uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not exists (select 1 from public.profiles where id = p_user and role = 'youth' and active) then
    return 'not_allowed';
  end if;
  if not exists (
    select 1 from public.ideas
    where id = p_idea and visibility = 'public' and merged_into is null and status = 'new'
  ) then
    return 'closed';
  end if;
  -- A vote on an idea merged into this one already counts here.
  if exists (
    select 1 from public.votes v
    join public.ideas m on m.id = v.idea_id
    where v.user_id = p_user and m.merged_into = p_idea
  ) then
    return 'already';
  end if;

  insert into public.votes (idea_id, user_id) values (p_idea, p_user)
  on conflict (idea_id, user_id) do nothing
  returning id into v_id;
  if v_id is null then
    return 'already';
  end if;

  insert into public.idea_followers (idea_id, user_id, reason) values (p_idea, p_user, 'voter')
  on conflict do nothing;
  return 'ok';
end;
$$;

-- Takes the person's vote back from the idea and from every idea merged into it.
-- Stops following unless the person wrote one of those ideas.
create or replace function public.remove_vote(p_user uuid, p_idea uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if not exists (select 1 from public.profiles where id = p_user and role = 'youth' and active) then
    return 'not_allowed';
  end if;
  if not exists (
    select 1 from public.ideas
    where id = p_idea and visibility = 'public' and merged_into is null and status = 'new'
  ) then
    return 'closed';
  end if;

  delete from public.votes v
  where v.user_id = p_user
    and v.idea_id in (select f.member_id from public.idea_family f where f.idea_id = p_idea);
  get diagnostics v_count = row_count;
  if v_count = 0 then
    return 'not_voted';
  end if;
  delete from public.idea_followers fo
  where fo.idea_id = p_idea and fo.user_id = p_user and fo.reason in ('voter', 'merged')
    and not exists (
      select 1 from public.idea_family f
      join public.ideas i on i.id = f.member_id
      where f.idea_id = p_idea and i.author_id = p_user
    );
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- Links (brief 5.4, plan N1-23). Only the kept idea's short id leaves this function.
-- kind: 'idea' (open as usual), 'merged' (redirect to short_id), 'removed', or no row (unknown or held).
-- ---------------------------------------------------------------------------

create or replace function public.resolve_idea_link(p_short_id text)
returns table (kind text, short_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    case
      when i.merged_into is null and i.visibility = 'public' then 'idea'
      when i.merged_into is null and i.visibility = 'removed' then 'removed'
      when i.merged_into is not null and k.visibility = 'public' and i.visibility <> 'held' then 'merged'
      when i.merged_into is not null and i.visibility <> 'held' then 'removed'
    end,
    case
      when i.merged_into is null then i.short_id
      when k.visibility = 'public' then k.short_id
    end
  from public.ideas i
  left join public.ideas k on k.id = i.merged_into
  where i.short_id = p_short_id and i.visibility <> 'held';
$$;

-- ---------------------------------------------------------------------------
-- Merging (brief 5.9, plan N1). Server code (secret key) only. Each function checks the actor again,
-- does every change and writes the moderation log row in one transaction.
-- ---------------------------------------------------------------------------

-- True while a month has closed but its top 5 is not prepared yet (plan N1-10).
create or replace function public.cycle_is_closing(p_now timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.cycles c where c.closes_at <= p_now and c.prepared_at is null);
$$;

-- Slå ihop: p_others are merged into p_main. With p_title set, the kept idea's text is changed too
-- (same as Redigera, original kept in the log). Ideas already merged into p_others move to p_main
-- (merges stay one level deep). Authors and voters of the merged ideas follow p_main.
-- Result: 'ok', 'invalid', 'stale' (something changed, nothing done) or 'cycle_closing'.
create or replace function public.mod_merge(
  p_actor uuid,
  p_main uuid,
  p_others uuid[],
  p_title text default null,
  p_description text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_merge uuid;
  v_others uuid[];
  v_ok int;
  v_title text;
  v_description text;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select array_agg(distinct x) into v_others from unnest(p_others) x where x is not null;
  if p_main is null or v_others is null or p_main = any (v_others)
    or (p_title is not null and char_length(p_title) not between 1 and 60)
    or (p_description is not null and char_length(p_description) > 280) then
    return 'invalid';
  end if;

  -- One at a time with the cycle job, so a month never closes halfway through a merge.
  perform pg_advisory_xact_lock(hashtextextended('run_cycle_jobs', 0));
  if public.cycle_is_closing() then
    return 'cycle_closing';
  end if;

  -- Lock every idea involved in id order (two merges at once cannot deadlock), then check again.
  perform 1 from public.ideas i
  where i.id = p_main or i.id = any (v_others) or i.merged_into = any (v_others)
  order by i.id
  for update;

  if not exists (
    select 1 from public.ideas where id = p_main and visibility = 'public' and merged_into is null
  ) then
    return 'stale';
  end if;
  select count(*) into v_ok from public.ideas
  where id = any (v_others) and visibility = 'public' and merged_into is null and status = 'new';
  if v_ok <> cardinality(v_others) then
    return 'stale';
  end if;

  insert into public.merge_suggestions (main_idea_id, idea_ids, status, decided_by, decided_at)
  values (p_main, v_others, 'confirmed', p_actor, now())
  returning id into v_merge;

  insert into public.merge_members (merge_id, idea_id, previous_merged_into)
  select v_merge, i.id, i.merged_into
  from public.ideas i
  where i.id = any (v_others) or i.merged_into = any (v_others);

  update public.ideas i
  set merged_into = p_main
  where i.id in (select m.idea_id from public.merge_members m where m.merge_id = v_merge);

  -- The moderator has just looked at the merged ideas: mark them reviewed and close their reports.
  update public.ideas
  set reviewed_at = now(), reviewed_by = p_actor
  where id = any (v_others) and reviewed_at is null;
  update public.reports
  set resolved_at = now(), resolved_by = p_actor
  where idea_id in (select m.idea_id from public.merge_members m where m.merge_id = v_merge)
    and resolved_at is null;

  -- Authors and voters of the merged ideas follow the kept idea. Rows that exist are left alone.
  with people as (
    select i.author_id as user_id
    from public.merge_members m join public.ideas i on i.id = m.idea_id
    where m.merge_id = v_merge and i.author_id is not null
    union
    select v.user_id
    from public.merge_members m join public.votes v on v.idea_id = m.idea_id
    where m.merge_id = v_merge and v.user_id is not null
  ),
  added as (
    insert into public.idea_followers (idea_id, user_id, reason)
    select p_main, p.user_id, 'merged' from people p
    on conflict do nothing
    returning user_id
  )
  insert into public.merge_followers (merge_id, idea_id, user_id)
  select v_merge, p_main, a.user_id from added a;

  -- Optional new text for the kept idea, logged like Redigera.
  if p_title is not null then
    select title, description into v_title, v_description from public.ideas where id = p_main;
    if v_title <> p_title or v_description is distinct from p_description then
      update public.ideas set title = p_title, description = p_description where id = p_main;
      insert into public.moderation_log (actor_id, action, target_type, target_id, before_text)
      values (
        p_actor, 'edit', 'idea', p_main,
        jsonb_build_object('title', v_title, 'description', v_description)::text
      );
    end if;
  end if;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'merge', 'merge', v_merge);
  return 'ok';
end;
$$;

-- Avfärda: the ideas are never suggested together again (plan N1-27). Result: 'ok' or 'invalid'.
create or replace function public.mod_dismiss_merge(p_actor uuid, p_ideas uuid[])
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ideas uuid[];
  v_row uuid;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select array_agg(i.id order by i.id) into v_ideas
  from public.ideas i where i.id = any (p_ideas);
  if v_ideas is null or cardinality(v_ideas) < 2 then
    return 'invalid';
  end if;

  insert into public.merge_suggestions (main_idea_id, idea_ids, status, decided_by, decided_at)
  values (v_ideas[1], v_ideas[2:], 'dismissed', p_actor, now())
  returning id into v_row;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'dismiss_merge', 'merge', v_row);
  return 'ok';
end;
$$;

-- Ångra (admin only, within p_days days, brief 5.9). Puts every idea back where it pointed before the
-- merge and removes the follower rows the merge added, unless the person still has a reason to follow.
-- Votes were never moved, so the counts are right at once. The text is not changed back.
-- Result: 'ok', 'gone' (not a confirmed merge), 'expired', 'later_merge' or 'cycle_closing'.
create or replace function public.mod_undo_merge(p_actor uuid, p_merge uuid, p_days int)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_main uuid;
  v_status text;
  v_decided timestamptz;
begin
  if not public.is_active_admin(p_actor) then
    raise exception 'not_admin' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('run_cycle_jobs', 0));

  select s.main_idea_id, s.status, s.decided_at into v_main, v_status, v_decided
  from public.merge_suggestions s where s.id = p_merge
  for update;
  if not found or v_status <> 'confirmed' then
    return 'gone';
  end if;
  if v_decided <= now() - make_interval(days => p_days) then
    return 'expired';
  end if;
  if public.cycle_is_closing() then
    return 'cycle_closing';
  end if;

  perform 1 from public.ideas i
  where i.id = v_main or i.id in (select m.idea_id from public.merge_members m where m.merge_id = p_merge)
  order by i.id
  for update;

  -- A later merge changed these ideas: that one has to be undone first (plan N1-14).
  if exists (select 1 from public.ideas where id = v_main and merged_into is not null)
    or exists (
      select 1 from public.merge_members m join public.ideas i on i.id = m.idea_id
      where m.merge_id = p_merge and i.merged_into is distinct from v_main
    ) then
    return 'later_merge';
  end if;

  update public.ideas i
  set merged_into = m.previous_merged_into
  from public.merge_members m
  where m.merge_id = p_merge and i.id = m.idea_id;

  delete from public.idea_followers fo
  using public.merge_followers mf
  where mf.merge_id = p_merge
    and fo.idea_id = mf.idea_id and fo.user_id = mf.user_id
    and fo.reason = 'merged'
    and not exists (
      select 1 from public.idea_family f
      join public.ideas i on i.id = f.member_id
      where f.idea_id = mf.idea_id and i.author_id = mf.user_id
    )
    and not exists (
      select 1 from public.idea_family f
      join public.votes v on v.idea_id = f.member_id
      where f.idea_id = mf.idea_id and v.user_id = mf.user_id
    );

  update public.merge_suggestions
  set status = 'undone', undone_by = p_actor, undone_at = now()
  where id = p_merge;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'undo_merge', 'merge', p_merge);
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: server code only
-- ---------------------------------------------------------------------------
revoke all on function public.search_norm(text, jsonb) from public, anon, authenticated;
revoke all on function public.idea_text_score(text, text, text) from public, anon, authenticated;
revoke all on function public.similar_ideas(text, jsonb, real, int, boolean, uuid, uuid) from public, anon, authenticated;
revoke all on function public.merge_candidate_pairs(jsonb, real, int) from public, anon, authenticated;
revoke all on function public.combined_votes(uuid[]) from public, anon, authenticated;
revoke all on function public.cast_vote(uuid, uuid) from public, anon, authenticated;
revoke all on function public.remove_vote(uuid, uuid) from public, anon, authenticated;
revoke all on function public.resolve_idea_link(text) from public, anon, authenticated;
revoke all on function public.cycle_is_closing(timestamptz) from public, anon, authenticated;
revoke all on function public.mod_merge(uuid, uuid, uuid[], text, text) from public, anon, authenticated;
revoke all on function public.mod_dismiss_merge(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.mod_undo_merge(uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.search_norm(text, jsonb) to service_role;
grant execute on function public.idea_text_score(text, text, text) to service_role;
grant execute on function public.similar_ideas(text, jsonb, real, int, boolean, uuid, uuid) to service_role;
grant execute on function public.merge_candidate_pairs(jsonb, real, int) to service_role;
grant execute on function public.combined_votes(uuid[]) to service_role;
grant execute on function public.cast_vote(uuid, uuid) to service_role;
grant execute on function public.remove_vote(uuid, uuid) to service_role;
grant execute on function public.resolve_idea_link(text) to service_role;
grant execute on function public.cycle_is_closing(timestamptz) to service_role;
grant execute on function public.mod_merge(uuid, uuid, uuid[], text, text) to service_role;
grant execute on function public.mod_dismiss_merge(uuid, uuid[]) to service_role;
grant execute on function public.mod_undo_merge(uuid, uuid, int) to service_role;

grant select on public.my_votes, public.my_ideas to authenticated;
grant select on public.my_votes to anon;
