-- Phase 5 (voting and the monthly cycle). Run once in the SQL editor if schema.sql was applied before phase 5.
-- New projects get this from schema.sql and do not need this file. Safe to run again.
-- After this file, run supabase/cron.sql once to schedule the cycle job (README, "Scheduled jobs").

-- ---------------------------------------------------------------------------
-- Ranking (brief 5.2, 5.3, decisions Q15 to Q17)
-- ---------------------------------------------------------------------------

-- The old version always ranked "now". The new one takes the moment to rank at, so a cycle that closes
-- late (paused project) is still ranked on the votes cast before it closed, and the checks can rank any date.
drop function if exists public.cycle_ranking(interval, int);

-- Competing ideas: public, not merged, status Ny (ideas under review or sent to the council have left, Q15).
-- Counted votes: distinct voters across the idea and the ideas merged into it, cast in the window before p_at.
-- A vote cast exactly one window before p_at no longer counts.
-- Ties (Q17): the idea that reached its count first ranks higher, that is the one whose latest counted vote
-- is oldest. Ideas without counted votes use their publish time. Last resort: the id, so the order is stable.
create or replace function public.cycle_ranking(p_window interval, p_min_votes int, p_at timestamptz default now())
returns table (idea_id uuid, counted_votes int, reached_at timestamptz, eligible boolean, rank int)
language sql
stable
security definer
set search_path = ''
as $$
  with counted as (
    select
      f.idea_id,
      coalesce(v.user_id::text, 'deleted-' || v.id) as voter,
      min(v.created_at) as first_vote_at
    from public.idea_family f
    join public.votes v on v.idea_id = f.member_id
    where v.created_at > p_at - p_window and v.created_at <= p_at
    group by f.idea_id, coalesce(v.user_id::text, 'deleted-' || v.id)
  ),
  totals as (
    select c.idea_id, count(*)::int as counted_votes, max(c.first_vote_at) as reached_at
    from counted c
    group by c.idea_id
  ),
  competing as (
    select
      i.id as idea_id,
      coalesce(t.counted_votes, 0) as counted_votes,
      coalesce(t.reached_at, i.published_at, i.created_at) as reached_at
    from public.ideas i
    left join totals t on t.idea_id = i.id
    where i.visibility = 'public' and i.merged_into is null and i.status = 'new'
  )
  select
    c.idea_id,
    c.counted_votes,
    c.reached_at,
    c.counted_votes >= p_min_votes as eligible,
    (row_number() over (
      order by (c.counted_votes >= p_min_votes) desc, c.counted_votes desc, c.reached_at asc, c.idea_id asc
    ))::int as rank
  from competing c;
$$;

-- ---------------------------------------------------------------------------
-- Votes (brief 5.2, 5.4, 5.7). One vote per person per idea is the unique key on votes.
-- ---------------------------------------------------------------------------

-- Casts a vote for a youth account. Server code (secret key) only; the server has verified the user.
-- Only ideas that compete in the cycle can get votes. The voter follows the idea (status emails, phase 9).
-- Result: 'ok', 'already' (counts as done), 'closed' (idea not open for votes) or 'not_allowed'.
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

-- Takes a vote back, while the idea still competes. Stops following unless the person is the author.
-- Result: 'ok', 'not_voted' (counts as done), 'closed' or 'not_allowed'.
create or replace function public.remove_vote(p_user uuid, p_idea uuid)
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

  delete from public.votes where idea_id = p_idea and user_id = p_user returning id into v_id;
  if v_id is null then
    return 'not_voted';
  end if;
  delete from public.idea_followers where idea_id = p_idea and user_id = p_user and reason = 'voter';
  return 'ok';
end;
$$;

-- The signed-in person's votes. Signed out, auth.uid() is empty and the view returns nothing,
-- so the app can read it in the same round of queries for everyone.
grant select on public.my_votes to anon;

-- ---------------------------------------------------------------------------
-- Monthly cycle (brief section 3, decisions Q3, Q15, Q17, Q25)
-- A cycle is a calendar month in Stockholm and closes when the next month starts there.
-- ---------------------------------------------------------------------------

-- Prepares the top N of one cycle that has closed: ranks the ideas on the votes cast before it closed,
-- stores the eligible top N in cycle_entries and sets them to Under granskning (Q3), which takes them out of
-- the deck and the ranking. Staff review and send them in phase 9. Does nothing if already prepared.
-- Returns the number of ideas prepared.
create or replace function public.prepare_cycle(p_cycle uuid, p_window interval, p_min_votes int, p_top_n int)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_closes timestamptz;
  v_prepared timestamptz;
  v_count int;
begin
  select c.closes_at, c.prepared_at into v_closes, v_prepared
  from public.cycles c where c.id = p_cycle
  for update;
  if not found or v_prepared is not null then
    return 0;
  end if;

  insert into public.cycle_entries (cycle_id, idea_id, rank, votes_at_close)
  select p_cycle, r.idea_id, r.rank, r.counted_votes
  from public.cycle_ranking(p_window, p_min_votes, v_closes) r
  where r.eligible and r.rank <= p_top_n
  on conflict do nothing;
  get diagnostics v_count = row_count;

  update public.ideas i
  set status = 'under_review', status_changed_at = now()
  where i.status = 'new' and i.id in (select e.idea_id from public.cycle_entries e where e.cycle_id = p_cycle);

  update public.cycles set prepared_at = now() where id = p_cycle;
  return v_count;
end;
$$;

-- The scheduled job (supabase/cron.sql). Prepares every cycle that has closed and is not prepared yet,
-- then makes sure the current month has its cycle row. Idempotent: running it again changes nothing,
-- and a run that comes late (paused project) catches up. The first cycle is the month this first runs in,
-- so months before the app went live are never closed.
-- p_now is only for the checks (supabase/checks/phase-5.sql). Returns the number of cycles prepared.
create or replace function public.run_cycle_jobs(
  p_window interval,
  p_min_votes int,
  p_top_n int,
  p_time_zone text default 'Europe/Stockholm',
  p_now timestamptz default now()
)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cycle record;
  v_month date;
  v_done int := 0;
begin
  -- One run at a time.
  perform pg_advisory_xact_lock(hashtextextended('run_cycle_jobs', 0));

  for v_cycle in
    select c.id from public.cycles c where c.prepared_at is null and c.closes_at <= p_now order by c.month
  loop
    perform public.prepare_cycle(v_cycle.id, p_window, p_min_votes, p_top_n);
    v_done := v_done + 1;
  end loop;

  v_month := date_trunc('month', p_now at time zone p_time_zone)::date;
  insert into public.cycles (month, closes_at)
  values (v_month, ((v_month + interval '1 month')::timestamp at time zone p_time_zone))
  on conflict (month) do nothing;

  return v_done;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: server code (secret key) and the scheduled job only.
-- ---------------------------------------------------------------------------
revoke all on function public.cycle_ranking(interval, int, timestamptz) from public, anon, authenticated;
revoke all on function public.cast_vote(uuid, uuid) from public, anon, authenticated;
revoke all on function public.remove_vote(uuid, uuid) from public, anon, authenticated;
revoke all on function public.prepare_cycle(uuid, interval, int, int) from public, anon, authenticated;
revoke all on function public.run_cycle_jobs(interval, int, int, text, timestamptz) from public, anon, authenticated;
grant execute on function public.cycle_ranking(interval, int, timestamptz) to service_role;
grant execute on function public.cast_vote(uuid, uuid) to service_role;
grant execute on function public.remove_vote(uuid, uuid) to service_role;
grant execute on function public.prepare_cycle(uuid, interval, int, int) to service_role;
grant execute on function public.run_cycle_jobs(interval, int, int, text, timestamptz) to service_role;

-- Creates the row for the current month now, so the first cycle exists even before the job first runs.
-- Values mirror src/config/app.ts (cycle.voteWindowMonths, cycle.minVotes, cycle.topN, cycle.timeZone).
select public.run_cycle_jobs(interval '3 months', 10, 5, 'Europe/Stockholm');
