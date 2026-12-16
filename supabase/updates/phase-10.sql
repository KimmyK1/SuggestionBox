-- Phase 10 (events). Run once in the SQL editor if schema.sql was applied before phase 10, after phase-9.sql.
-- New projects get this from schema.sql and do not need this file. Safe to run again.
-- Rules and edge cases: docs/plan.md, section Q.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Event texts: the same limits as src/config/app.ts (events). The end, when set, is after the start.
alter table public.events drop constraint if exists events_lengths;
alter table public.events add constraint events_lengths check (
  char_length(title) between 1 and 80
  and (title_en is null or char_length(title_en) <= 80)
  and (description is null or char_length(description) <= 400)
  and (description_en is null or char_length(description_en) <= 400)
  and (place is null or char_length(place) <= 80)
);
alter table public.events drop constraint if exists events_end_after_start;
alter table public.events add constraint events_end_after_start check (ends_at is null or ends_at > starts_at);

-- The outcome text written when an idea is marked Klar (decision Q13): up to 280 characters.
alter table public.ideas drop constraint if exists ideas_outcome_length;
alter table public.ideas add constraint ideas_outcome_length check (
  (outcome is null or char_length(outcome) <= 280)
  and (outcome_en is null or char_length(outcome_en) <= 280)
);

-- One invite link per person per event (plan Q2-9).
create unique index if not exists invite_tokens_event_user_idx on public.invite_tokens (event_id, user_id);
create index if not exists invite_tokens_user_idx on public.invite_tokens (user_id);
create index if not exists rsvps_user_idx on public.rsvps (user_id);
create index if not exists events_idea_idx on public.events (idea_id) where idea_id is not null;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Ändra status (brief 5.15 point 2, plan P1-2, Q1-3, Q1-4). Server code only; the app has checked the session.
-- Statuses that can be set by hand: Ny, Under granskning, Skickad till ungdomsrådet, Antagen, Inte just nu and
-- Klar. Planerad only comes from an event (plan Q3-1). Inte just nu needs a reason; Klar needs an outcome text and
-- is only for ideas that are Antagen, Planerad or Klar. Other statuses clear the reason and the outcome.
-- Only public ideas that are not merged.
-- Result: 'ok', 'unchanged', 'invalid', 'gone' or 'cycle_closing'.
drop function if exists public.mod_set_status(uuid, uuid, text, text, text, int, text);
create or replace function public.mod_set_status(
  p_actor uuid,
  p_idea uuid,
  p_status text,
  p_reason text,
  p_reason_en text,
  p_hour int default 17,
  p_time_zone text default 'Europe/Stockholm',
  p_outcome text default null,
  p_outcome_en text default null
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
  v_old_outcome text;
  v_old_outcome_en text;
  v_reason text := nullif(btrim(p_reason), '');
  v_reason_en text := nullif(btrim(p_reason_en), '');
  v_outcome text := nullif(btrim(p_outcome), '');
  v_outcome_en text := nullif(btrim(p_outcome_en), '');
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('new', 'under_review', 'sent_to_council', 'accepted', 'not_now', 'done') then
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
  if p_status = 'done' then
    if v_outcome is null or char_length(v_outcome) > 280 or char_length(coalesce(v_outcome_en, '')) > 280 then
      return 'invalid';
    end if;
  else
    v_outcome := null;
    v_outcome_en := null;
  end if;
  if v_outcome is null then
    v_outcome_en := null;
  end if;
  if public.cycle_is_closing() then
    return 'cycle_closing';
  end if;

  select i.status, i.status_reason, i.status_reason_en, i.outcome, i.outcome_en
  into v_old, v_old_reason, v_old_reason_en, v_old_outcome, v_old_outcome_en
  from public.ideas i
  where i.id = p_idea and i.visibility = 'public' and i.merged_into is null
  for update;
  if not found then
    return 'gone';
  end if;
  if p_status = 'done' and v_old not in ('accepted', 'planned', 'done') then
    return 'invalid';
  end if;
  if v_old = p_status
    and v_old_reason is not distinct from v_reason and v_old_reason_en is not distinct from v_reason_en
    and v_old_outcome is not distinct from v_outcome and v_old_outcome_en is not distinct from v_outcome_en then
    return 'unchanged';
  end if;

  update public.ideas
  set status = p_status,
      status_reason = v_reason,
      status_reason_en = v_reason_en,
      outcome = v_outcome,
      outcome_en = v_outcome_en,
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

-- Nytt event and Redigera (brief 5.15 point 5, plan Q1-2, Q1-3, Q1-7, Q2-1 to Q2-4, Q2-8, Q2-9, Q2-11).
-- p_event null creates an event, otherwise the event is edited (only before it starts and while not cancelled;
-- its idea cannot change). p_data: idea, title, title_en, description, description_en, place, starts_at, ends_at.
-- Creating from an Antagen idea sets it to Planerad (logged, digest). Creating from an idea queues one invite per
-- follower who is an active youth account with notification consent and invites switched on.
-- Editing the start, the end or the place emails the people who answered Ja (plan Q5), after p_change_delay
-- minutes so quick edits give one email, but never later than that before the start.
-- Result: {"result": 'ok' | 'invalid' | 'gone' | 'closed' | 'idea_not_ready', "id": event id, "invited": n,
-- "notified": n}.
drop function if exists public.mod_save_event(uuid, uuid, jsonb, int, int, text);
create or replace function public.mod_save_event(
  p_actor uuid,
  p_event uuid,
  p_data jsonb,
  p_max_days int default 365,
  p_hour int default 17,
  p_time_zone text default 'Europe/Stockholm',
  p_change_delay int default 10
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_title text := nullif(btrim(p_data ->> 'title'), '');
  v_title_en text := nullif(btrim(p_data ->> 'title_en'), '');
  v_desc text := nullif(btrim(p_data ->> 'description'), '');
  v_desc_en text := nullif(btrim(p_data ->> 'description_en'), '');
  v_place text := nullif(btrim(p_data ->> 'place'), '');
  v_starts timestamptz;
  v_ends timestamptz;
  v_idea uuid;
  v_idea_status text;
  v_id uuid;
  v_old_starts timestamptz;
  v_old_ends timestamptz;
  v_old_place text;
  v_cancelled timestamptz;
  v_invited int := 0;
  v_notified int := 0;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  begin
    v_starts := (p_data ->> 'starts_at')::timestamptz;
    v_ends := nullif(p_data ->> 'ends_at', '')::timestamptz;
    v_idea := nullif(p_data ->> 'idea', '')::uuid;
  exception when others then
    return jsonb_build_object('result', 'invalid');
  end;
  if v_title is null or v_starts is null then
    return jsonb_build_object('result', 'invalid');
  end if;
  if v_desc is null then
    v_desc_en := null;
  end if;
  if v_starts <= now() or v_starts > now() + make_interval(days => p_max_days) then
    return jsonb_build_object('result', 'invalid');
  end if;
  if v_ends is not null and (v_ends <= v_starts or v_ends > v_starts + interval '24 hours') then
    return jsonb_build_object('result', 'invalid');
  end if;
  if char_length(v_title) > 80 or char_length(coalesce(v_title_en, '')) > 80
    or char_length(coalesce(v_desc, '')) > 400 or char_length(coalesce(v_desc_en, '')) > 400
    or char_length(coalesce(v_place, '')) > 80 then
    return jsonb_build_object('result', 'invalid');
  end if;

  -- Redigera -------------------------------------------------------------------------------------------
  if p_event is not null then
    select e.starts_at, e.ends_at, e.place, e.cancelled_at into v_old_starts, v_old_ends, v_old_place, v_cancelled
    from public.events e where e.id = p_event for update;
    if not found then
      return jsonb_build_object('result', 'gone');
    end if;
    if v_cancelled is not null or v_old_starts <= now() then
      return jsonb_build_object('result', 'closed');
    end if;

    update public.events
    set title = v_title, title_en = v_title_en, description = v_desc, description_en = v_desc_en,
        place = v_place, starts_at = v_starts, ends_at = v_ends
    where id = p_event;
    -- Unused answer links work until the event starts.
    update public.invite_tokens set expires_at = v_starts where event_id = p_event and used_at is null;

    -- A new time or place: one short email to the people who answered Ja. Title and description: none.
    if v_old_starts is distinct from v_starts or v_old_ends is distinct from v_ends or v_old_place is distinct from v_place then
      v_notified := public.queue_event_change(
        p_event,
        'changed',
        least(now() + make_interval(mins => p_change_delay), greatest(now(), v_starts - make_interval(mins => p_change_delay)))
      );
    end if;

    insert into public.moderation_log (actor_id, action, target_type, target_id)
    values (p_actor, 'event_edit', 'event', p_event);
    return jsonb_build_object('result', 'ok', 'id', p_event, 'invited', 0, 'notified', v_notified);
  end if;

  -- Nytt event -----------------------------------------------------------------------------------------
  if v_idea is not null then
    select i.status into v_idea_status
    from public.ideas i
    where i.id = v_idea and i.visibility = 'public' and i.merged_into is null
    for update;
    if not found or v_idea_status not in ('accepted', 'planned') then
      return jsonb_build_object('result', 'idea_not_ready');
    end if;
  end if;

  insert into public.events (idea_id, title, title_en, description, description_en, place, starts_at, ends_at, created_by)
  values (v_idea, v_title, v_title_en, v_desc, v_desc_en, v_place, v_starts, v_ends, p_actor)
  returning id into v_id;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'event_create', 'event', v_id);

  if v_idea is not null then
    if v_idea_status = 'accepted' then
      update public.ideas
      set status = 'planned', status_changed_at = now(), status_reason = null, status_reason_en = null,
          outcome = null, outcome_en = null
      where id = v_idea;
      insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
      values (p_actor, 'status', 'idea', v_idea, 'planned');
      perform public.queue_status_digest(v_idea, 'accepted', 'planned', p_hour, p_time_zone);
    end if;

    with invited as (
      insert into public.invite_tokens (event_id, user_id, expires_at)
      select v_id, fo.user_id, v_starts
      from public.idea_followers fo
      join public.profiles pr on pr.id = fo.user_id
      join public.notification_prefs np on np.user_id = fo.user_id
      where fo.idea_id = v_idea
        and pr.role = 'youth' and pr.active and pr.notify_consent_at is not null
        and np.event_invites
      on conflict (event_id, user_id) do nothing
      returning user_id
    ),
    queued as (
      insert into public.email_outbox (user_id, kind, payload, send_after)
      select inv.user_id, 'event_invite', jsonb_build_object('event', v_id), now()
      from invited inv
      returning 1
    )
    select count(*) into v_invited from queued;
  end if;

  return jsonb_build_object('result', 'ok', 'id', v_id, 'invited', v_invited, 'notified', 0);
end;
$$;

-- Ställ in (plan Q2-5, Q2-6, Q5). Only before the event starts. Queued invites for it are cancelled and its answer
-- links stop working. A Planerad idea without any other event that is not cancelled goes back to Antagen.
-- Result: 'ok', 'gone', 'closed' (started) or 'already' (cancelled before).
create or replace function public.mod_cancel_event(
  p_actor uuid,
  p_event uuid,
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
  v_starts timestamptz;
  v_cancelled timestamptz;
  v_idea uuid;
  v_idea_status text;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select e.starts_at, e.cancelled_at, e.idea_id into v_starts, v_cancelled, v_idea
  from public.events e where e.id = p_event for update;
  if not found then
    return 'gone';
  end if;
  if v_cancelled is not null then
    return 'already';
  end if;
  if v_starts <= now() then
    return 'closed';
  end if;

  update public.events set cancelled_at = now() where id = p_event;
  update public.email_outbox set status = 'cancelled'
  where kind = 'event_invite' and status = 'queued' and payload ->> 'event' = p_event::text;
  -- The people who answered Ja get one short email, with the next sender run (plan Q5).
  perform public.queue_event_change(p_event, 'cancelled', now());
  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'event_cancel', 'event', p_event);

  if v_idea is not null then
    select i.status into v_idea_status
    from public.ideas i
    where i.id = v_idea and i.visibility = 'public' and i.merged_into is null
    for update;
    if v_idea_status = 'planned'
      and not exists (select 1 from public.events e where e.idea_id = v_idea and e.cancelled_at is null) then
      update public.ideas set status = 'accepted', status_changed_at = now() where id = v_idea;
      insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
      values (p_actor, 'status', 'idea', v_idea, 'accepted');
      perform public.queue_status_digest(v_idea, 'planned', 'accepted', p_hour, p_time_zone);
    end if;
  end if;
  return 'ok';
end;
$$;

-- The moderator page Events (brief 5.15 point 5, decision Q22): every event, soonest first, with the linked
-- idea and the counts Ja, Nej, invited and Inget svar (invited people who have not answered). Counts only.
create or replace function public.mod_event_list(p_limit int default 300)
returns table (
  id uuid,
  title text,
  title_en text,
  description text,
  description_en text,
  place text,
  starts_at timestamptz,
  ends_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz,
  idea_id uuid,
  idea_short_id text,
  idea_title text,
  idea_status text,
  idea_public boolean,
  yes_count int,
  no_count int,
  invited int,
  no_answer int
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    e.id, e.title, e.title_en, e.description, e.description_en, e.place, e.starts_at, e.ends_at, e.cancelled_at,
    e.created_at, e.idea_id, i.short_id, i.title, i.status,
    coalesce(i.visibility = 'public' and i.merged_into is null, false),
    (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'yes')::int,
    (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'no')::int,
    (select count(*) from public.invite_tokens t where t.event_id = e.id)::int,
    (
      select count(*) from public.invite_tokens t
      where t.event_id = e.id
        and not exists (select 1 from public.rsvps r where r.event_id = e.id and r.user_id = t.user_id)
    )::int
  from public.events e
  left join public.ideas i on i.id = e.idea_id
  order by e.starts_at desc, e.id
  limit greatest(p_limit, 0);
$$;

-- RSVP in the app (brief 5.11, plan Q1-5, Q2-6, Q2-10). Youth accounts only (the app has checked consent),
-- until the event starts, not for cancelled events. Result: 'ok', 'invalid', 'closed' or 'not_allowed'.
create or replace function public.rsvp_set(p_user uuid, p_event uuid, p_answer text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_answer is null or p_answer not in ('yes', 'no') then
    return 'invalid';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'youth' and active) then
    return 'not_allowed';
  end if;
  if not exists (
    select 1 from public.events e where e.id = p_event and e.cancelled_at is null and e.starts_at > now()
  ) then
    return 'closed';
  end if;

  insert into public.rsvps (event_id, user_id, answer) values (p_event, p_user, p_answer)
  on conflict (event_id, user_id) do update set answer = excluded.answer;
  return 'ok';
end;
$$;

-- What the answer page shows for an invite link (plan Q1-8, Q2-7): the event and the person's current answer.
-- state: 'ok', 'used', 'expired' or 'gone'. Nothing about the person but their answer to this event.
create or replace function public.invite_lookup(p_token uuid)
returns table (
  state text,
  title text,
  title_en text,
  place text,
  starts_at timestamptz,
  ends_at timestamptz,
  answer text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    case
      when e.cancelled_at is not null or not (pr.role = 'youth' and pr.active) then 'gone'
      when t.used_at is not null then 'used'
      when e.starts_at <= now() or t.expires_at <= now() then 'expired'
      else 'ok'
    end,
    e.title, e.title_en, e.place, e.starts_at, e.ends_at,
    (select r.answer from public.rsvps r where r.event_id = t.event_id and r.user_id = t.user_id)
  from public.invite_tokens t
  join public.events e on e.id = t.event_id
  join public.profiles pr on pr.id = t.user_id
  where t.token = p_token;
$$;

-- Answer from the email (brief 5.14, plan Q1-8, Q2-7): the link works once, until the event starts, while the
-- event is not cancelled and the account is an active youth account. The signature is checked in server code
-- first. Result: 'ok', 'invalid', 'used', 'expired' or 'gone'.
create or replace function public.rsvp_by_token(p_token uuid, p_answer text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_event uuid;
  v_user uuid;
  v_used timestamptz;
  v_expires timestamptz;
  v_starts timestamptz;
  v_cancelled timestamptz;
begin
  if p_answer is null or p_answer not in ('yes', 'no') then
    return 'invalid';
  end if;

  select t.event_id, t.user_id, t.used_at, t.expires_at into v_event, v_user, v_used, v_expires
  from public.invite_tokens t where t.token = p_token for update;
  if not found then
    return 'gone';
  end if;
  select e.starts_at, e.cancelled_at into v_starts, v_cancelled from public.events e where e.id = v_event;
  if v_cancelled is not null
    or not exists (select 1 from public.profiles where id = v_user and role = 'youth' and active) then
    return 'gone';
  end if;
  if v_used is not null then
    return 'used';
  end if;
  if v_starts <= now() or v_expires <= now() then
    return 'expired';
  end if;

  insert into public.rsvps (event_id, user_id, answer) values (v_event, v_user, p_answer)
  on conflict (event_id, user_id) do update set answer = excluded.answer;
  update public.invite_tokens set used_at = now() where token = p_token;
  return 'ok';
end;
$$;

-- What the sender needs for an invite email (plan Q1-7, Q2-8): the event and the person's answer link token,
-- only while the link can still be used. No row: nothing to send.
create or replace function public.invite_email(p_user uuid, p_event uuid)
returns table (
  token uuid,
  title text,
  title_en text,
  description text,
  description_en text,
  place text,
  starts_at timestamptz,
  ends_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.token, e.title, e.title_en, e.description, e.description_en, e.place, e.starts_at, e.ends_at
  from public.invite_tokens t
  join public.events e on e.id = t.event_id
  where t.user_id = p_user and t.event_id = p_event
    and t.used_at is null and t.expires_at > now()
    and e.cancelled_at is null and e.starts_at > now();
$$;

-- Emails when an event changes or is cancelled (plan Q5). Internal: called by mod_save_event and mod_cancel_event.
-- Queues one email per person who answers Ja and is an active youth account with notification consent and event
-- emails on. A waiting change email for the same event is replaced, so a person gets one email per change.
-- p_change: 'changed' or 'cancelled'. Returns how many were queued.
create or replace function public.queue_event_change(p_event uuid, p_change text, p_send_after timestamptz)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n int := 0;
begin
  if p_change is null or p_change not in ('changed', 'cancelled') then
    raise exception 'bad change %', p_change using errcode = '22023';
  end if;
  update public.email_outbox set status = 'cancelled'
  where kind = 'event_change' and status = 'queued' and payload ->> 'event' = p_event::text;

  with queued as (
    insert into public.email_outbox (user_id, kind, payload, send_after)
    select r.user_id, 'event_change', jsonb_build_object('event', p_event, 'change', p_change), p_send_after
    from public.rsvps r
    join public.profiles pr on pr.id = r.user_id
    join public.notification_prefs np on np.user_id = r.user_id
    where r.event_id = p_event and r.answer = 'yes'
      and pr.role = 'youth' and pr.active and pr.notify_consent_at is not null
      and np.event_invites
    returning 1
  )
  select count(*) into v_n from queued;
  return v_n;
end;
$$;

-- What the sender needs for a change or cancel email (plan Q5-6): the event as it is now, only while the person
-- still answers Ja, is an active youth account with consent and event emails on, and the event has not started.
-- A change email is not sent for an event cancelled since. No row: nothing to send.
create or replace function public.event_change_email(p_user uuid, p_event uuid, p_change text)
returns table (
  title text,
  title_en text,
  place text,
  starts_at timestamptz,
  ends_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.title, e.title_en, e.place, e.starts_at, e.ends_at
  from public.events e
  join public.rsvps r on r.event_id = e.id and r.user_id = p_user and r.answer = 'yes'
  join public.profiles pr on pr.id = r.user_id
  join public.notification_prefs np on np.user_id = r.user_id
  where e.id = p_event and e.starts_at > now()
    and pr.role = 'youth' and pr.active and pr.notify_consent_at is not null and np.event_invites
    and ((p_change = 'changed' and e.cancelled_at is null) or (p_change = 'cancelled' and e.cancelled_at is not null));
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.mod_set_status(uuid, uuid, text, text, text, int, text, text, text) from public, anon, authenticated;
revoke all on function public.mod_save_event(uuid, uuid, jsonb, int, int, text, int) from public, anon, authenticated;
revoke all on function public.mod_cancel_event(uuid, uuid, int, text) from public, anon, authenticated;
revoke all on function public.mod_event_list(int) from public, anon, authenticated;
revoke all on function public.rsvp_set(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.invite_lookup(uuid) from public, anon, authenticated;
revoke all on function public.rsvp_by_token(uuid, text) from public, anon, authenticated;
revoke all on function public.invite_email(uuid, uuid) from public, anon, authenticated;
revoke all on function public.queue_event_change(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.event_change_email(uuid, uuid, text) from public, anon, authenticated;

grant execute on function public.mod_set_status(uuid, uuid, text, text, text, int, text, text, text) to service_role;
grant execute on function public.mod_save_event(uuid, uuid, jsonb, int, int, text, int) to service_role;
grant execute on function public.mod_cancel_event(uuid, uuid, int, text) to service_role;
grant execute on function public.mod_event_list(int) to service_role;
grant execute on function public.rsvp_set(uuid, uuid, text) to service_role;
grant execute on function public.invite_lookup(uuid) to service_role;
grant execute on function public.rsvp_by_token(uuid, text) to service_role;
grant execute on function public.invite_email(uuid, uuid) to service_role;
grant execute on function public.event_change_email(uuid, uuid, text) to service_role;
