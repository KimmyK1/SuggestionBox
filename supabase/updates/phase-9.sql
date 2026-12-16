-- Phase 9 (statuses and email). Run once in the SQL editor if schema.sql was applied before phase 9.
-- New projects get this from schema.sql and do not need this file. Safe to run again.
-- Rules and edge cases: docs/plan.md, section P.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Outbox rows can be cancelled (unsubscribed, or every item of a digest was undone the same day).
alter table public.email_outbox drop constraint if exists email_outbox_status_check;
alter table public.email_outbox add constraint email_outbox_status_check
  check (status in ('queued', 'sent', 'failed', 'cancelled'));

-- At most one queued status digest per person: later changes go into the same row (plan P1-6).
create unique index if not exists outbox_one_digest_idx on public.email_outbox (user_id)
  where status = 'queued' and kind = 'status_digest';
create index if not exists outbox_user_sent_idx on public.email_outbox (user_id, sent_at) where status = 'sent';

-- The youth council's reply: up to 600 characters (the app checks the same limit from src/config/app.ts).
alter table public.ideas drop constraint if exists ideas_council_reply_length;
alter table public.ideas add constraint ideas_council_reply_length check (
  (council_reply is null or char_length(council_reply) <= 600)
  and (council_reply_en is null or char_length(council_reply_en) <= 600)
);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Queues a status change for the daily digest of every follower who asked for it (brief 5.14, plan P1-6, P2-4,
-- P2-7). One queued digest row per person; a second change of the same idea updates its item, and a change back
-- to where it started (or to Ny) drops the item. A row with no items left is cancelled.
-- Sent at p_hour in p_time_zone, and never sooner than p_min_gap after the person's last digest.
-- The defaults mirror src/config/app.ts (email.digestHour, email.digestMinGapHours, cycle.timeZone).
-- Returns the number of people whose digest changed.
create or replace function public.queue_status_digest(
  p_idea uuid,
  p_from text,
  p_to text,
  p_hour int default 17,
  p_time_zone text default 'Europe/Stockholm',
  p_min_gap interval default interval '20 hours'
)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
  v_row record;
  v_items jsonb;
  v_idx int;
  v_first text;
  v_local timestamp;
  v_at timestamptz;
  v_last timestamptz;
  v_count int := 0;
begin
  if p_from is not distinct from p_to then
    return 0;
  end if;

  for r in
    select fo.user_id
    from public.idea_followers fo
    join public.profiles pr on pr.id = fo.user_id
    join public.notification_prefs np on np.user_id = fo.user_id
    where fo.idea_id = p_idea
      and pr.role = 'youth' and pr.active and pr.notify_consent_at is not null
      and case
        when exists (
          select 1 from public.idea_family f
          join public.ideas m on m.id = f.member_id
          where f.idea_id = p_idea and m.author_id = fo.user_id
        ) then np.own_status
        else np.voted_status
      end
  loop
    perform pg_advisory_xact_lock(hashtextextended('status_digest:' || r.user_id::text, 0));

    select o.id, o.payload into v_row
    from public.email_outbox o
    where o.user_id = r.user_id and o.kind = 'status_digest' and o.status = 'queued'
    for update;

    if found then
      v_items := coalesce(v_row.payload -> 'items', '[]'::jsonb);
      v_idx := null;
      select (e.ord - 1)::int, e.item ->> 'from' into v_idx, v_first
      from jsonb_array_elements(v_items) with ordinality e(item, ord)
      where e.item ->> 'idea' = p_idea::text
      limit 1;

      if v_idx is not null then
        if p_to = 'new' or v_first = p_to then
          v_items := v_items - v_idx;
        else
          v_items := jsonb_set(v_items, array[v_idx::text, 'to'], to_jsonb(p_to));
        end if;
      elsif p_to <> 'new' then
        v_items := v_items || jsonb_build_array(jsonb_build_object('idea', p_idea, 'from', p_from, 'to', p_to));
      else
        continue;
      end if;

      if jsonb_array_length(v_items) = 0 then
        update public.email_outbox set status = 'cancelled', payload = jsonb_build_object('items', v_items)
        where id = v_row.id;
      else
        update public.email_outbox set payload = jsonb_build_object('items', v_items) where id = v_row.id;
      end if;
      v_count := v_count + 1;
    elsif p_to <> 'new' then
      v_local := now() at time zone p_time_zone;
      v_at := (date_trunc('day', v_local) + make_interval(hours => p_hour)) at time zone p_time_zone;
      if v_at <= now() then
        v_at := (date_trunc('day', v_local) + interval '1 day' + make_interval(hours => p_hour)) at time zone p_time_zone;
      end if;
      select max(o.sent_at) into v_last
      from public.email_outbox o
      where o.user_id = r.user_id and o.kind = 'status_digest' and o.status = 'sent';
      if v_last is not null and v_last + p_min_gap > v_at then
        v_at := v_last + p_min_gap;
      end if;

      insert into public.email_outbox (user_id, kind, payload, send_after)
      values (
        r.user_id,
        'status_digest',
        jsonb_build_object('items', jsonb_build_array(jsonb_build_object('idea', p_idea, 'from', p_from, 'to', p_to))),
        v_at
      );
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

-- Prepares the top N of one cycle that has closed (phase 5), and since phase 9 queues the followers' digests
-- for the ideas that became Under granskning (plan P2-5). Does nothing if already prepared.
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
  v_ids uuid[];
  v_id uuid;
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

  with changed as (
    update public.ideas i
    set status = 'under_review', status_changed_at = now()
    where i.status = 'new' and i.id in (select e.idea_id from public.cycle_entries e where e.cycle_id = p_cycle)
    returning i.id
  )
  select array_agg(c.id) into v_ids from changed c;

  update public.cycles set prepared_at = now() where id = p_cycle;

  foreach v_id in array coalesce(v_ids, '{}') loop
    perform public.queue_status_digest(v_id, 'new', 'under_review');
  end loop;
  return v_count;
end;
$$;

-- Ändra status (brief 5.15 point 2, plan P1-2). Server code only; the app has checked the session.
-- Statuses that can be set by hand in phase 9: Ny, Under granskning, Skickad till ungdomsrådet, Antagen,
-- Inte just nu (Planerad and Klar come with events in phase 10). Inte just nu needs a reason; the other
-- statuses clear it. Only public ideas that are not merged.
-- Result: 'ok', 'unchanged', 'invalid', 'gone' or 'cycle_closing'.
create or replace function public.mod_set_status(
  p_actor uuid,
  p_idea uuid,
  p_status text,
  p_reason text,
  p_reason_en text,
  p_hour int default 17,
  p_time_zone text default 'Europe/Stockholm'
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old text;
  v_old_reason text;
  v_old_reason_en text;
  v_reason text := nullif(btrim(p_reason), '');
  v_reason_en text := nullif(btrim(p_reason_en), '');
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('new', 'under_review', 'sent_to_council', 'accepted', 'not_now') then
    return 'invalid';
  end if;
  if p_status = 'not_now' then
    if v_reason is null then
      return 'invalid';
    end if;
  else
    v_reason := null;
    v_reason_en := null;
  end if;
  if public.cycle_is_closing() then
    return 'cycle_closing';
  end if;

  select i.status, i.status_reason, i.status_reason_en into v_old, v_old_reason, v_old_reason_en
  from public.ideas i
  where i.id = p_idea and i.visibility = 'public' and i.merged_into is null
  for update;
  if not found then
    return 'gone';
  end if;
  if v_old = p_status and v_old_reason is not distinct from v_reason and v_old_reason_en is not distinct from v_reason_en then
    return 'unchanged';
  end if;

  update public.ideas
  set status = p_status,
      status_reason = v_reason,
      status_reason_en = v_reason_en,
      status_changed_at = case when v_old <> p_status then now() else status_changed_at end
  where id = p_idea;

  insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
  values (p_actor, 'status', 'idea', p_idea, p_status);

  if v_old <> p_status then
    perform public.queue_status_digest(p_idea, v_old, p_status, p_hour, p_time_zone);
  end if;
  return 'ok';
end;
$$;

-- Ungdomsrådets svar (brief 5.4, 5.15 point 2). An empty text removes the reply. No email (plan P4-4).
-- Result: 'ok', 'unchanged' or 'gone'.
create or replace function public.mod_set_council_reply(p_actor uuid, p_idea uuid, p_reply text, p_reply_en text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reply text := nullif(btrim(p_reply), '');
  v_reply_en text := nullif(btrim(p_reply_en), '');
  v_old text;
  v_old_en text;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if v_reply is null then
    v_reply_en := null;
  end if;

  select i.council_reply, i.council_reply_en into v_old, v_old_en
  from public.ideas i
  where i.id = p_idea and i.visibility = 'public' and i.merged_into is null
  for update;
  if not found then
    return 'gone';
  end if;
  if v_old is not distinct from v_reply and v_old_en is not distinct from v_reply_en then
    return 'unchanged';
  end if;

  update public.ideas
  set council_reply = v_reply,
      council_reply_en = v_reply_en,
      council_reply_at = case when v_reply is null then null else now() end
  where id = p_idea;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, case when v_reply is null then 'council_reply_remove' else 'council_reply' end, 'idea', p_idea);
  return 'ok';
end;
$$;

-- Skicka till ungdomsrådet (brief 5.15 point 3, plan P1-4, P2-6). Every idea of the cycle that is still
-- Under granskning, public and not merged becomes Skickad till ungdomsrådet; the others are skipped.
-- A cycle is sent once. Result: {"result": 'ok' | 'gone' | 'not_ready' | 'already', "sent": n}.
create or replace function public.mod_send_cycle(
  p_actor uuid,
  p_cycle uuid,
  p_hour int default 17,
  p_time_zone text default 'Europe/Stockholm'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_prepared timestamptz;
  v_sent timestamptz;
  v_ids uuid[];
  v_id uuid;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select c.prepared_at, c.sent_at into v_prepared, v_sent from public.cycles c where c.id = p_cycle for update;
  if not found then
    return jsonb_build_object('result', 'gone', 'sent', 0);
  end if;
  if v_prepared is null then
    return jsonb_build_object('result', 'not_ready', 'sent', 0);
  end if;
  if v_sent is not null then
    return jsonb_build_object('result', 'already', 'sent', 0);
  end if;

  with changed as (
    update public.ideas i
    set status = 'sent_to_council', status_changed_at = now(), status_reason = null, status_reason_en = null
    where i.id in (select e.idea_id from public.cycle_entries e where e.cycle_id = p_cycle)
      and i.status = 'under_review' and i.visibility = 'public' and i.merged_into is null
    returning i.id
  )
  select array_agg(c.id) into v_ids from changed c;

  update public.cycles set sent_at = now(), sent_by = p_actor where id = p_cycle;

  insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
  values (p_actor, 'send_top', 'cycle', p_cycle, coalesce(array_length(v_ids, 1), 0)::text);

  foreach v_id in array coalesce(v_ids, '{}') loop
    perform public.queue_status_digest(v_id, 'under_review', 'sent_to_council', p_hour, p_time_zone);
  end loop;
  return jsonb_build_object('result', 'ok', 'sent', coalesce(array_length(v_ids, 1), 0));
end;
$$;

-- The moderator page Idéer (brief 5.15 point 2): every idea that is not merged, newest first, with total votes
-- and the number of ideas merged into it. Filters are optional (null = all). The search matches title and
-- description as plain text (% and _ are not wildcards). total_rows is the count before the page limit.
-- Returns the author id for the anonymous handle; server code only, it never reaches a moderator page.
create or replace function public.mod_idea_list(
  p_query text,
  p_status text,
  p_category text,
  p_visibility text,
  p_limit int,
  p_offset int
)
returns table (
  id uuid,
  short_id text,
  title text,
  description text,
  category text,
  place text,
  status text,
  status_reason text,
  status_reason_en text,
  visibility text,
  held_rule text,
  removed_reason text,
  council_reply text,
  council_reply_en text,
  author_id uuid,
  created_at timestamptz,
  status_changed_at timestamptz,
  total_votes int,
  merged_count int,
  total_rows bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    i.id, i.short_id, i.title, i.description, i.category, i.place, i.status, i.status_reason, i.status_reason_en,
    i.visibility, i.held_rule, i.removed_reason, i.council_reply, i.council_reply_en, i.author_id, i.created_at,
    i.status_changed_at,
    (
      select count(distinct coalesce(v.user_id::text, 'deleted-' || v.id))
      from public.idea_family f
      join public.votes v on v.idea_id = f.member_id
      where f.idea_id = i.id
    )::int,
    (select count(*) from public.ideas m where m.merged_into = i.id)::int,
    count(*) over ()
  from public.ideas i
  where i.merged_into is null
    and (p_status is null or i.status = p_status)
    and (p_category is null or i.category = p_category)
    and (p_visibility is null or i.visibility = p_visibility)
    and (
      nullif(btrim(p_query), '') is null
      or strpos(i.search_text, lower(btrim(p_query))) > 0
    )
  order by i.created_at desc, i.id
  limit greatest(p_limit, 0) offset greatest(p_offset, 0);
$$;

-- Notiser (brief 5.14, plan P1-5, P4-5): saves the three switches for a youth account. Turning any on stores
-- the notification consent time (kept while any stays on); turning all off clears it. Turning off the status
-- emails cancels a queued digest. Result: 'ok' or 'not_allowed'.
create or replace function public.save_notification_prefs(p_user uuid, p_own boolean, p_voted boolean, p_events boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = p_user and role = 'youth' and active) then
    return 'not_allowed';
  end if;

  insert into public.notification_prefs (user_id, own_status, voted_status, event_invites)
  values (p_user, coalesce(p_own, false), coalesce(p_voted, false), coalesce(p_events, false))
  on conflict (user_id) do update
  set own_status = excluded.own_status, voted_status = excluded.voted_status, event_invites = excluded.event_invites;

  update public.profiles
  set notify_consent_at = case
    when coalesce(p_own, false) or coalesce(p_voted, false) or coalesce(p_events, false)
      then coalesce(notify_consent_at, now())
    else null
  end
  where id = p_user;

  if not (coalesce(p_own, false) or coalesce(p_voted, false)) then
    update public.email_outbox set status = 'cancelled'
    where user_id = p_user and kind = 'status_digest' and status = 'queued';
  end if;
  if not coalesce(p_events, false) then
    update public.email_outbox set status = 'cancelled'
    where user_id = p_user and kind = 'event_invite' and status = 'queued';
  end if;
  return 'ok';
end;
$$;

-- Avsluta prenumeration (brief 5.14, plan P1-9): one token per person, no sign-in. Turns every switch off,
-- clears the notification consent and cancels queued update emails. Result: 'ok' or 'gone'.
create or replace function public.unsubscribe_by_token(p_token uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  update public.notification_prefs
  set own_status = false, voted_status = false, event_invites = false
  where unsubscribe_token = p_token
  returning user_id into v_user;
  if v_user is null then
    return 'gone';
  end if;

  update public.profiles set notify_consent_at = null where id = v_user;
  update public.email_outbox set status = 'cancelled'
  where user_id = v_user and status = 'queued' and kind in ('status_digest', 'event_invite');
  return 'ok';
end;
$$;

-- The outbox sender (plan P1-7, P1-8, P2-12). Returns the rows that are due, at most p_limit and at most what
-- is left of p_daily_cap in the last 24 hours. With p_claim the rows are claimed: attempts goes up and they are
-- hidden for p_lease, so two runs never send the same row. Without p_claim (dry run) nothing changes.
-- Rows that have used p_max_attempts tries are marked failed first. The address comes from auth.users here
-- and is never stored in the outbox.
create or replace function public.outbox_take(
  p_limit int,
  p_daily_cap int,
  p_lease interval,
  p_max_attempts int,
  p_claim boolean
)
returns table (
  id bigint,
  user_id uuid,
  kind text,
  payload jsonb,
  attempts int,
  email text,
  locale text,
  unsubscribe_token uuid,
  created_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_sent int;
  v_room int;
begin
  perform pg_advisory_xact_lock(hashtextextended('outbox_take', 0));

  if p_claim then
    update public.email_outbox o
    set status = 'failed', last_error = coalesce(o.last_error, 'too many attempts')
    where o.status = 'queued' and o.attempts >= p_max_attempts;
  end if;

  select count(*) into v_sent
  from public.email_outbox o
  where o.status = 'sent' and o.sent_at > now() - interval '24 hours';
  v_room := greatest(0, least(p_limit, p_daily_cap - v_sent));
  if v_room = 0 then
    return;
  end if;

  if p_claim then
    return query
    with picked as (
      select o.id
      from public.email_outbox o
      where o.status = 'queued' and o.send_after <= now() and o.attempts < p_max_attempts
      order by o.send_after, o.id
      limit v_room
      for update skip locked
    ),
    claimed as (
      update public.email_outbox o
      set attempts = o.attempts + 1, send_after = now() + p_lease
      from picked
      where o.id = picked.id
      returning o.id, o.user_id, o.kind, o.payload, o.attempts, o.created_at
    )
    select c.id, c.user_id, c.kind, c.payload, c.attempts, u.email::text, p.locale, np.unsubscribe_token, c.created_at
    from claimed c
    join auth.users u on u.id = c.user_id
    join public.profiles p on p.id = c.user_id
    left join public.notification_prefs np on np.user_id = c.user_id
    order by c.id;
  else
    return query
    select o.id, o.user_id, o.kind, o.payload, o.attempts, u.email::text, p.locale, np.unsubscribe_token, o.created_at
    from public.email_outbox o
    join auth.users u on u.id = o.user_id
    join public.profiles p on p.id = o.user_id
    left join public.notification_prefs np on np.user_id = o.user_id
    where o.status = 'queued' and o.send_after <= now() and o.attempts < p_max_attempts
    order by o.send_after, o.id
    limit v_room;
  end if;
end;
$$;

-- Marks a claimed outbox row: 'sent', 'retry' (tried again at p_retry_at), 'failed' or 'cancelled'
-- (nothing left to send, for example every idea in a digest was removed). Only rows still queued change.
create or replace function public.outbox_done(p_id bigint, p_result text, p_error text, p_retry_at timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.email_outbox
  set status = case p_result
        when 'sent' then 'sent'
        when 'failed' then 'failed'
        when 'cancelled' then 'cancelled'
        else status
      end,
      sent_at = case when p_result = 'sent' then now() else sent_at end,
      send_after = case when p_result = 'retry' and p_retry_at is not null then p_retry_at else send_after end,
      last_error = case when p_error is null then last_error else left(p_error, 300) end
  where id = p_id and status = 'queued';
end;
$$;

-- What the sender needs to write a digest: each idea's title, short id and current status, and whether the
-- person wrote it (or an idea merged into it). Only public ideas that are not merged.
create or replace function public.digest_ideas(p_user uuid, p_ideas uuid[])
returns table (id uuid, short_id text, title text, status text, own boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    i.id, i.short_id, i.title, i.status,
    exists (
      select 1 from public.idea_family f
      join public.ideas m on m.id = f.member_id
      where f.idea_id = i.id and m.author_id = p_user
    )
  from public.ideas i
  where i.id = any(p_ideas) and i.visibility = 'public' and i.merged_into is null;
$$;

-- Admin reset of two-step verification (decision P6-2, plan P1-11). The app calls it once to check
-- (p_log = false) before removing the authenticator through the Supabase admin API, and once after (p_log = true)
-- to end the person's sessions and write the log row. Not for oneself, only for active staff.
-- Result: 'ok', 'self', 'gone', 'none' (nothing set up) or 'not_allowed'.
create or replace function public.mod_reset_mfa(p_actor uuid, p_target uuid, p_log boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_active_admin(p_actor) then
    return 'not_allowed';
  end if;
  if p_actor = p_target then
    return 'self';
  end if;
  if not exists (select 1 from public.profiles where id = p_target and role in ('moderator', 'admin') and active) then
    return 'gone';
  end if;

  if not p_log then
    if not exists (select 1 from auth.mfa_factors f where f.user_id = p_target) then
      return 'none';
    end if;
    return 'ok';
  end if;

  -- Signs the person out everywhere. If the project does not allow it, the reset still counts: the person's
  -- session no longer has a second factor to refresh against, and the moderator session ends within 12 hours.
  begin
    delete from auth.sessions s where s.user_id = p_target;
  exception when insufficient_privilege or undefined_table then
    null;
  end;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'reset_mfa', 'staff', p_target);
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.queue_status_digest(uuid, text, text, int, text, interval) from public, anon, authenticated;
revoke all on function public.prepare_cycle(uuid, interval, int, int) from public, anon, authenticated;
revoke all on function public.mod_set_status(uuid, uuid, text, text, text, int, text) from public, anon, authenticated;
revoke all on function public.mod_set_council_reply(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.mod_send_cycle(uuid, uuid, int, text) from public, anon, authenticated;
revoke all on function public.mod_idea_list(text, text, text, text, int, int) from public, anon, authenticated;
revoke all on function public.save_notification_prefs(uuid, boolean, boolean, boolean) from public, anon, authenticated;
revoke all on function public.unsubscribe_by_token(uuid) from public, anon, authenticated;
revoke all on function public.outbox_take(int, int, interval, int, boolean) from public, anon, authenticated;
revoke all on function public.outbox_done(bigint, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.digest_ideas(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.mod_reset_mfa(uuid, uuid, boolean) from public, anon, authenticated;

grant execute on function public.queue_status_digest(uuid, text, text, int, text, interval) to service_role;
grant execute on function public.prepare_cycle(uuid, interval, int, int) to service_role;
grant execute on function public.mod_set_status(uuid, uuid, text, text, text, int, text) to service_role;
grant execute on function public.mod_set_council_reply(uuid, uuid, text, text) to service_role;
grant execute on function public.mod_send_cycle(uuid, uuid, int, text) to service_role;
grant execute on function public.mod_idea_list(text, text, text, text, int, int) to service_role;
grant execute on function public.save_notification_prefs(uuid, boolean, boolean, boolean) to service_role;
grant execute on function public.unsubscribe_by_token(uuid) to service_role;
grant execute on function public.outbox_take(int, int, interval, int, boolean) to service_role;
grant execute on function public.outbox_done(bigint, text, text, timestamptz) to service_role;
grant execute on function public.digest_ideas(uuid, uuid[]) to service_role;
grant execute on function public.mod_reset_mfa(uuid, uuid, boolean) to service_role;
