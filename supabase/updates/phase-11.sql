-- Phase 11 (statistics). Run once in the SQL editor if schema.sql was applied before phase 11, after phase-10.sql.
-- New projects get this from schema.sql and do not need this file. Safe to run again.
-- Rules and edge cases: docs/plan.md, section R.

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

-- Votes and answers are counted per week or month (plan R1).
create index if not exists votes_created_idx on public.votes (created_at);
create index if not exists answers_created_idx on public.answers (created_at);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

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
    select e.id, e.title, e.title_en, e.starts_at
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
            select coalesce(a.choice_index, a.scale_value) as value, count(*) as n
            from public.answers a
            where a.post_id = p.id and p.answer_type in ('choice', 'scale')
              and coalesce(a.choice_index, a.scale_value) is not null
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
        'yes', (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'yes'),
        'no', (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'no')
      ) order by e.starts_at desc), '[]'::jsonb)
      from (select * from held_events order by starts_at desc limit greatest(p_events, 0)) e
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.mod_stats(uuid, text, int, text, int, int, int, timestamptz) from public, anon, authenticated;
grant execute on function public.mod_stats(uuid, text, int, text, int, int, int, timestamptz) to service_role;
