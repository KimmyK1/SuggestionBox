-- Phase 14 (feedback round): dark mode as the default theme and multiple-choice polls (flervalsfråga).
-- Run once in the SQL editor if schema.sql was applied before phase 14, after phase-12.sql. New projects get this
-- from schema.sql and do not need this file. Safe to run again. Nothing here deletes or changes existing answers.
-- Rules: docs/plan.md, section U.

-- ---------------------------------------------------------------------------
-- Dark mode is the default for new accounts (owner, phase 14). Existing accounts keep their saved choice.
-- ---------------------------------------------------------------------------
alter table public.profiles alter column theme set default 'dark';

-- ---------------------------------------------------------------------------
-- Multiple-choice polls: a new answer type 'multi' with the options of a choice poll (2 to 6).
-- ---------------------------------------------------------------------------
alter table public.posts drop constraint if exists posts_answer_type_check;
alter table public.posts add constraint posts_answer_type_check
  check (answer_type in ('choice', 'multi', 'scale', 'text'));

alter table public.posts drop constraint if exists posts_options_shape;
alter table public.posts add constraint posts_options_shape check (
  case
    when answer_type in ('choice', 'multi') then
      case when jsonb_typeof(options) = 'array' then jsonb_array_length(options) between 2 and 6 else false end
    else options is null
  end
);

-- The picked options of a multiple-choice answer, 0 based, sorted, each once, at least one.
alter table public.answers add column if not exists choice_indexes int[];
alter table public.answers drop constraint if exists answers_choice_indexes_shape;
alter table public.answers add constraint answers_choice_indexes_shape check (
  choice_indexes is null
  or (cardinality(choice_indexes) between 1 and 20 and 0 <= all (choice_indexes) and array_position(choice_indexes, null) is null)
);

-- ---------------------------------------------------------------------------
-- Views (new columns are added at the end, so the views can be replaced in place and keep their grants)
-- ---------------------------------------------------------------------------
-- Aggregated poll results. Only for choice, multiple-choice and scale polls; text answers are never public.
-- Counts of an open poll are only shown to someone who answered it; once closed, to everyone (plan O1-18).
-- answers: how many picked this value. respondents: how many answered the poll at all; for a multiple-choice
-- poll the shares are answers / respondents, since one person can pick several options (phase 14).
create or replace view public.public_poll_results with (security_barrier) as
  select
    v.post_id,
    v.value,
    count(*)::int as answers,
    (select count(*) from public.answers r where r.post_id = v.post_id)::int as respondents
  from (
    select a.post_id, coalesce(a.choice_index, a.scale_value) as value
    from public.answers a
    join public.posts p on p.id = a.post_id
    where p.answer_type in ('choice', 'scale')
      and p.status in ('published', 'closed')
      and (p.opens_at is null or p.opens_at <= now())
      and (
        p.status = 'closed'
        or (p.closes_at is not null and p.closes_at <= now())
        or exists (select 1 from public.answers mine where mine.post_id = p.id and mine.user_id = auth.uid())
      )
    union all
    select a.post_id, picked.value
    from public.answers a
    join public.posts p on p.id = a.post_id
    cross join lateral unnest(a.choice_indexes) as picked(value)
    where p.answer_type = 'multi'
      and p.status in ('published', 'closed')
      and (p.opens_at is null or p.opens_at <= now())
      and (
        p.status = 'closed'
        or (p.closes_at is not null and p.closes_at <= now())
        or exists (select 1 from public.answers mine where mine.post_id = p.id and mine.user_id = auth.uid())
      )
  ) v
  where v.value is not null
  group by v.post_id, v.value;

create or replace view public.my_answers with (security_barrier) as
  select a.post_id, a.choice_index, a.scale_value, a.created_at, a.choice_indexes from public.answers a where a.user_id = auth.uid();

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------
-- Creates (p_post null) or changes a post (plan O1-10 to O1-12). p_data holds the fields, already checked
-- and cleaned by the server. Result: { "result": 'ok' | 'gone' | 'locked' | 'invalid', "id": uuid }.
-- 'locked': the kind or answer type changed after publishing, or the options changed once answered.
-- The opening time of an opened post and both dates of a closed post are kept as they are.
create or replace function public.mod_save_post(p_actor uuid, p_post uuid, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old public.posts;
  v_id uuid;
  v_kind text := p_data ->> 'kind';
  v_type text := nullif(p_data ->> 'answer_type', '');
  v_options jsonb := case when jsonb_typeof(p_data -> 'options') = 'array' then p_data -> 'options' else null end;
  v_opens timestamptz := nullif(p_data ->> 'opens_at', '')::timestamptz;
  v_closes timestamptz := nullif(p_data ->> 'closes_at', '')::timestamptz;
  v_answered boolean;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if v_kind is null or v_kind not in ('council_question', 'poll', 'info') then
    return jsonb_build_object('result', 'invalid');
  end if;
  if v_kind <> 'poll' then
    v_type := null;
  end if;
  if v_type is null or v_type not in ('choice', 'multi') then
    v_options := null;
  end if;
  if v_closes is not null and v_opens is not null and v_closes <= v_opens then
    return jsonb_build_object('result', 'invalid');
  end if;

  if p_post is null then
    insert into public.posts (
      kind, source, title, title_en, body, body_en, answer_type, options, scale_low, scale_low_en,
      scale_high, scale_high_en, what_next, what_next_en, est_seconds, opens_at, closes_at, created_by, status
    ) values (
      v_kind, p_data ->> 'source', p_data ->> 'title', nullif(p_data ->> 'title_en', ''),
      nullif(p_data ->> 'body', ''), nullif(p_data ->> 'body_en', ''), v_type, v_options,
      nullif(p_data ->> 'scale_low', ''), nullif(p_data ->> 'scale_low_en', ''),
      nullif(p_data ->> 'scale_high', ''), nullif(p_data ->> 'scale_high_en', ''),
      nullif(p_data ->> 'what_next', ''), nullif(p_data ->> 'what_next_en', ''),
      nullif(p_data ->> 'est_seconds', '')::int, v_opens, v_closes, p_actor, 'draft'
    )
    returning id into v_id;
    insert into public.moderation_log (actor_id, action, target_type, target_id)
    values (p_actor, 'post_create', 'post', v_id);
    return jsonb_build_object('result', 'ok', 'id', v_id);
  end if;

  select * into v_old from public.posts where id = p_post for update;
  if not found then
    return jsonb_build_object('result', 'gone');
  end if;

  if v_old.status <> 'draft' then
    if v_kind <> v_old.kind or v_type is distinct from v_old.answer_type then
      return jsonb_build_object('result', 'locked', 'id', p_post);
    end if;
    v_answered := exists (select 1 from public.answers where post_id = p_post);
    if v_answered and v_type in ('choice', 'multi')
       and public.post_option_texts(v_options) is distinct from public.post_option_texts(v_old.options) then
      return jsonb_build_object('result', 'locked', 'id', p_post);
    end if;
    -- Dates that may no longer change are kept as they are, whatever the form sent.
    if v_old.status = 'closed' or (v_old.closes_at is not null and v_old.closes_at <= now()) then
      v_opens := v_old.opens_at;
      v_closes := v_old.closes_at;
    else
      if v_old.opens_at is not null and v_old.opens_at <= now() then
        v_opens := v_old.opens_at;
      end if;
      if v_closes is null or v_closes <= greatest(now(), coalesce(v_opens, now())) then
        return jsonb_build_object('result', 'invalid', 'id', p_post);
      end if;
    end if;
  end if;

  update public.posts set
    kind = v_kind,
    source = p_data ->> 'source',
    title = p_data ->> 'title',
    title_en = nullif(p_data ->> 'title_en', ''),
    body = nullif(p_data ->> 'body', ''),
    body_en = nullif(p_data ->> 'body_en', ''),
    answer_type = v_type,
    options = v_options,
    scale_low = nullif(p_data ->> 'scale_low', ''),
    scale_low_en = nullif(p_data ->> 'scale_low_en', ''),
    scale_high = nullif(p_data ->> 'scale_high', ''),
    scale_high_en = nullif(p_data ->> 'scale_high_en', ''),
    what_next = nullif(p_data ->> 'what_next', ''),
    what_next_en = nullif(p_data ->> 'what_next_en', ''),
    est_seconds = nullif(p_data ->> 'est_seconds', '')::int,
    opens_at = v_opens,
    closes_at = v_closes
  where id = p_post;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'post_edit', 'post', p_post);
  return jsonb_build_object('result', 'ok', 'id', p_post);
end;
$$;

-- Counts per option (choice and multiple choice, 0 based) or per value 1 to 5 (scale) for the moderator results
-- page. A multiple-choice answer counts once for every option it picked. Unlike public_poll_results this does not
-- depend on who is asking.
create or replace function public.mod_poll_counts(p_post uuid)
returns table (value int, answers int)
language sql
stable
security definer
set search_path = ''
as $$
  select v.value, count(*)::int as answers
  from (
    select coalesce(a.choice_index, a.scale_value) as value from public.answers a where a.post_id = p_post
    union all
    select picked.value from public.answers a cross join lateral unnest(a.choice_indexes) as picked(value)
    where a.post_id = p_post
  ) v
  where v.value is not null
  group by v.value;
$$;

-- answer_post gets a seventh argument, p_choices. The old six-argument version is removed first, so there is
-- only one answer_post and the app's calls are never ambiguous.
drop function if exists public.answer_post(uuid, uuid, int, int, text, text);
-- An answer from a youth account (plan O1-14 to O1-16). Exactly one of p_choice, p_scale, p_text, p_choices
-- is set. p_choices (multiple choice, phase 14) is one or more option numbers; they are stored sorted, each once.
-- p_rule is the hold rule the text matched, only shown to moderators. Answers cannot be changed (Q7).
-- Result: 'ok', 'already', 'closed', 'invalid' or 'not_allowed'.
create or replace function public.answer_post(
  p_user uuid, p_post uuid, p_choice int, p_scale int, p_text text, p_rule text, p_choices int[] default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_post public.posts;
  v_id uuid;
  v_choices int[];
begin
  if not exists (select 1 from public.profiles where id = p_user and role = 'youth' and active) then
    return 'not_allowed';
  end if;
  select * into v_post from public.posts
  where id = p_post
    and kind = 'poll'
    and status = 'published'
    and (opens_at is null or opens_at <= now())
    and (closes_at is null or closes_at > now());
  if not found then
    return 'closed';
  end if;

  if v_post.answer_type = 'choice' then
    if p_choice is null or p_scale is not null or p_text is not null or p_choices is not null
       or p_choice < 0 or p_choice >= jsonb_array_length(v_post.options) then
      return 'invalid';
    end if;
  elsif v_post.answer_type = 'multi' then
    if p_choices is null or p_choice is not null or p_scale is not null or p_text is not null
       or cardinality(p_choices) = 0 or array_position(p_choices, null) is not null then
      return 'invalid';
    end if;
    select array_agg(distinct c order by c) into v_choices from unnest(p_choices) as c;
    if v_choices[1] < 0 or v_choices[cardinality(v_choices)] >= jsonb_array_length(v_post.options) then
      return 'invalid';
    end if;
  elsif v_post.answer_type = 'scale' then
    if p_scale is null or p_choice is not null or p_text is not null or p_choices is not null or p_scale not between 1 and 5 then
      return 'invalid';
    end if;
  elsif v_post.answer_type = 'text' then
    if p_text is null or p_choice is not null or p_scale is not null or p_choices is not null
       or char_length(btrim(p_text)) = 0 or char_length(p_text) > 300 then
      return 'invalid';
    end if;
  else
    return 'invalid';
  end if;

  insert into public.answers (post_id, user_id, choice_index, choice_indexes, scale_value, text_answer, matched_rule)
  values (p_post, p_user, p_choice, v_choices, p_scale, p_text, case when p_text is null then null else p_rule end)
  on conflict (post_id, user_id) do nothing
  returning id into v_id;
  if v_id is null then
    return 'already';
  end if;
  return 'ok';
end;
$$;

-- Statistik (brief 5.15 point 6, plan R1, R2). Server code only; the app has checked the session, and the account
-- is checked again here (active moderator or admin). Returns plain counts as one JSON value. The app hides every
-- count under 5 before the page gets it (plan R2-1 to R2-4), so these numbers never reach a browser.
-- p_unit 'week' or 'month', p_buckets how many of them up to and including the current one, counted in
-- p_time_zone (weeks start on Monday). p_now is the end of the period (the checks pass a fixed time).
-- Example content (is_seed) is left out everywhere (plan R2-7).
create or replace function public.mod_stats(
  p_actor uuid,
  p_unit text,
  p_buckets int,
  p_time_zone text default 'Europe/Stockholm',
  p_top int default 10,
  p_polls int default 20,
  p_events int default 30,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_step interval;
  v_last timestamp;
  v_first timestamp;
  v_from timestamptz;
  v_week_first timestamp;
  v_result jsonb;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if p_unit not in ('week', 'month') or p_buckets is null or p_buckets < 1 or p_buckets > 60 then
    raise exception 'invalid' using errcode = '22023';
  end if;

  v_step := case p_unit when 'week' then interval '1 week' else interval '1 month' end;
  -- Local (Stockholm) start of the current week or month, and of the first one in the period.
  v_last := date_trunc(p_unit, p_now at time zone p_time_zone);
  v_first := v_last - v_step * (p_buckets - 1);
  v_from := v_first at time zone p_time_zone;
  v_week_first := date_trunc('week', v_first);

  with
  buckets as (
    select b as local_start, b at time zone p_time_zone as starts, (b + v_step) at time zone p_time_zone as ends
    from generate_series(v_first, v_last, v_step) b
  ),
  weeks as (
    select w as local_start, w at time zone p_time_zone as starts, (w + interval '1 week') at time zone p_time_zone as ends
    from generate_series(v_week_first, date_trunc('week', p_now at time zone p_time_zone), interval '1 week') w
  ),
  -- Ideas posted in the period, every visibility and merged ones included (plan R2-7).
  period_ideas as (
    select i.id, i.category, i.status, i.visibility, i.merged_into, i.created_at
    from public.ideas i
    where not i.is_seed and i.created_at >= v_from and i.created_at < p_now
  ),
  period_votes as (
    select v.id, v.idea_id, v.user_id, v.created_at
    from public.votes v
    join public.ideas i on i.id = v.idea_id
    where not i.is_seed and v.created_at >= v_from and v.created_at < p_now
  ),
  period_answers as (
    select a.user_id, a.created_at
    from public.answers a
    join public.posts p on p.id = a.post_id
    where not p.is_seed and a.created_at >= v_from and a.created_at < p_now
  ),
  held_events as (
    select e.id, e.title, e.title_en, e.starts_at, e.rsvps_cleared_at, e.rsvp_yes_count, e.rsvp_no_count
    from public.events e
    where not e.is_seed and e.cancelled_at is null and e.starts_at >= v_from and e.starts_at <= p_now
  )
  select jsonb_build_object(
    'unit', p_unit,
    'from', v_from,
    'to', p_now,
    'buckets', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'start', to_char(b.local_start, 'YYYY-MM-DD'),
        'ideas', (select count(*) from period_ideas x where x.created_at >= b.starts and x.created_at < b.ends),
        'votes', (select count(*) from period_votes x where x.created_at >= b.starts and x.created_at < b.ends),
        'answers', (select count(*) from period_answers x where x.created_at >= b.starts and x.created_at < b.ends)
      ) order by b.local_start), '[]'::jsonb)
      from buckets b
    ),
    -- Active voters per week (plan R1-5): different people; votes of deleted accounts are left out (plan R2-6).
    'weeks', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'start', to_char(w.local_start, 'YYYY-MM-DD'),
        'voters', (
          select count(distinct v.user_id)
          from public.votes v
          join public.ideas i on i.id = v.idea_id
          where not i.is_seed and v.user_id is not null and v.created_at >= w.starts and v.created_at < w.ends
            and v.created_at < p_now
        )
      ) order by w.local_start), '[]'::jsonb)
      from weeks w
    ),
    'totals', jsonb_build_object(
      'ideas', (select count(*) from period_ideas),
      'votes', (select count(*) from period_votes),
      'voters', (select count(distinct user_id) from period_votes where user_id is not null),
      'answers', (select count(*) from period_answers),
      'answerers', (select count(distinct user_id) from period_answers where user_id is not null),
      'done', (
        select count(*) from public.ideas i
        where not i.is_seed and i.status = 'done' and i.visibility = 'public' and i.merged_into is null
          and i.status_changed_at >= v_from and i.status_changed_at < p_now
      ),
      'events', (select count(*) from held_events)
    ),
    'categories', (
      select coalesce(jsonb_agg(jsonb_build_object('key', c.category, 'count', c.n) order by c.n desc, c.category), '[]'::jsonb)
      from (select category, count(*) as n from period_ideas group by category) c
    ),
    -- Ideas by status: public ideas that are not merged (plan R2-7).
    'statuses', (
      select coalesce(jsonb_agg(jsonb_build_object('key', s.status, 'count', s.n) order by s.status), '[]'::jsonb)
      from (
        select status, count(*) as n from period_ideas
        where visibility = 'public' and merged_into is null
        group by status
      ) s
    ),
    -- Top ideas: votes cast in the period across the idea and the ideas merged into it, each person once.
    'top', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'short_id', t.short_id, 'title', t.title, 'category', t.category, 'status', t.status, 'votes', t.n
      ) order by t.n desc, t.title), '[]'::jsonb)
      from (
        select i.id, i.short_id, i.title, i.category, i.status, count(distinct coalesce(v.user_id::text, 'deleted-' || v.id)) as n
        from public.ideas i
        join public.idea_family f on f.idea_id = i.id
        join public.votes v on v.idea_id = f.member_id
        where not i.is_seed and i.visibility = 'public' and i.merged_into is null
          and v.created_at >= v_from and v.created_at < p_now
        group by i.id
        order by n desc, i.title
        limit greatest(p_top, 0)
      ) t
    ),
    -- Polls open at some point in the period, newest first, with all their answers (plan R1-8).
    'polls', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'title_en', p.title_en, 'answer_type', p.answer_type, 'options', p.options,
        'scale_low', p.scale_low, 'scale_high', p.scale_high, 'scale_low_en', p.scale_low_en, 'scale_high_en', p.scale_high_en,
        'status', p.status, 'opens_at', coalesce(p.opens_at, p.created_at), 'closes_at', p.closes_at,
        'answers', (select count(*) from public.answers a where a.post_id = p.id),
        'counts', (
          select coalesce(jsonb_agg(jsonb_build_object('value', c.value, 'count', c.n) order by c.value), '[]'::jsonb)
          from (
            -- A multiple-choice answer counts once for every option it picked; 'answers' above is the number
            -- of people, so shares are count / answers (phase 14).
            select v.value, count(*) as n
            from (
              select coalesce(a.choice_index, a.scale_value) as value
              from public.answers a
              where a.post_id = p.id and p.answer_type in ('choice', 'scale')
              union all
              select picked.value
              from public.answers a cross join lateral unnest(a.choice_indexes) as picked(value)
              where a.post_id = p.id and p.answer_type = 'multi'
            ) v
            where v.value is not null
            group by 1
          ) c
        )
      ) order by coalesce(p.opens_at, p.created_at) desc), '[]'::jsonb)
      from (
        select * from public.posts p
        where p.kind = 'poll' and not p.is_seed and p.status in ('published', 'closed')
          and coalesce(p.opens_at, p.created_at) <= p_now
          and (p.closes_at is null or p.closes_at >= v_from)
        order by coalesce(p.opens_at, p.created_at) desc
        limit greatest(p_polls, 0)
      ) p
    ),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', e.title, 'title_en', e.title_en, 'starts_at', e.starts_at,
        -- Stored counts once the retention job deleted the RSVPs (plan S4-17).
        'yes', case when e.rsvps_cleared_at is not null then coalesce(e.rsvp_yes_count, 0)
          else (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'yes') end,
        'no', case when e.rsvps_cleared_at is not null then coalesce(e.rsvp_no_count, 0)
          else (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'no') end
      ) order by e.starts_at desc), '[]'::jsonb)
      from (select * from held_events order by starts_at desc limit greatest(p_events, 0)) e
    )
  ) into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: the server (secret key) only, like the other answer functions.
-- ---------------------------------------------------------------------------
revoke all on function public.answer_post(uuid, uuid, int, int, text, text, int[]) from public, anon, authenticated;
grant execute on function public.answer_post(uuid, uuid, int, int, text, text, int[]) to service_role;
