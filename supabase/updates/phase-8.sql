-- Phase 8 (questions, polls and info posts). Run once in the SQL editor if schema.sql was applied before phase 8.
-- New projects get this from schema.sql and do not need this file. Safe to run again.
-- Rules and edge cases: docs/plan.md, section O.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- English scale labels (the Swedish ones already exist).
alter table public.posts add column if not exists scale_low_en text;
alter table public.posts add column if not exists scale_high_en text;

-- Lengths (the app checks the same limits from src/config/app.ts, the 4 character title minimum included).
alter table public.posts drop constraint if exists posts_text_lengths;
alter table public.posts add constraint posts_text_lengths check (
  char_length(title) between 1 and 140
  and (title_en is null or char_length(title_en) <= 140)
  and (body is null or char_length(body) <= 600)
  and (body_en is null or char_length(body_en) <= 600)
  and (what_next is null or char_length(what_next) <= 400)
  and (what_next_en is null or char_length(what_next_en) <= 400)
  and (scale_low is null or char_length(scale_low) <= 40)
  and (scale_low_en is null or char_length(scale_low_en) <= 40)
  and (scale_high is null or char_length(scale_high) <= 40)
  and (scale_high_en is null or char_length(scale_high_en) <= 40)
);

-- Only polls have an answer type; council questions are answered with an idea and info posts not at all.
alter table public.posts drop constraint if exists posts_answer_type_kind;
alter table public.posts add constraint posts_answer_type_kind check ((kind = 'poll') = (answer_type is not null));

-- Choice polls have 2 to 6 options; other posts have none.
alter table public.posts drop constraint if exists posts_options_shape;
alter table public.posts add constraint posts_options_shape check (
  case
    when answer_type = 'choice' then
      case when jsonb_typeof(options) = 'array' then jsonb_array_length(options) between 2 and 6 else false end
    else options is null
  end
);

alter table public.posts drop constraint if exists posts_dates_order;
alter table public.posts add constraint posts_dates_order check (closes_at is null or opens_at is null or closes_at >= opens_at);

-- Hidden text answers (plan O4-3): who hid it, when, and why. Reason keys from src/config/app.ts.
alter table public.answers add column if not exists hidden_at timestamptz;
alter table public.answers add column if not exists hidden_by uuid references public.profiles (id) on delete set null;
alter table public.answers add column if not exists hidden_reason text;
alter table public.answers add column if not exists hidden_note text;
alter table public.answers drop constraint if exists answers_hidden_shape;
alter table public.answers add constraint answers_hidden_shape check (
  (hidden_at is null) = (hidden_reason is null)
  and (hidden_note is null or hidden_at is not null)
  and char_length(hidden_note) <= 300
);

create index if not exists posts_status_idx on public.posts (status, closes_at);
create index if not exists ideas_prompt_idx on public.ideas (prompt_id) where prompt_id is not null;

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------

create or replace view public.public_posts with (security_barrier) as
  select
    p.id, p.kind, p.source, p.title, p.title_en, p.body, p.body_en, p.answer_type, p.options,
    p.scale_low, p.scale_high, p.what_next, p.what_next_en, p.est_seconds, p.opens_at, p.closes_at, p.status,
    p.is_seed, p.scale_low_en, p.scale_high_en
  from public.posts p
  where p.status in ('published', 'closed') and (p.opens_at is null or p.opens_at <= now());

-- Aggregated poll results. Only for choice and scale polls; text answers are never public.
-- Counts of an open poll are only shown to someone who answered it; once closed, to everyone (plan O1-18).
create or replace view public.public_poll_results with (security_barrier) as
  select
    a.post_id,
    coalesce(a.choice_index, a.scale_value) as value,
    count(*)::int as answers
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
  group by a.post_id, coalesce(a.choice_index, a.scale_value);

-- ---------------------------------------------------------------------------
-- Functions called from server code (secret key) only
-- ---------------------------------------------------------------------------

-- The Swedish option texts of a post, in order. Options are stored as plain strings (seed) or { sv, en }.
create or replace function public.post_option_texts(p_options jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(coalesce(o.value ->> 'sv', o.value #>> '{}') order by o.ordinality), '{}')
  from jsonb_array_elements(case when jsonb_typeof(p_options) = 'array' then p_options else '[]'::jsonb end)
    with ordinality as o(value, ordinality);
$$;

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
  if v_type is distinct from 'choice' then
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
    if v_answered and v_type = 'choice'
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

-- Publicera a draft (plan O1-7, O1-8). Result: 'ok', 'gone' (not a draft any more) or 'invalid'
-- (no deadline, deadline passed, or a choice poll without its options).
create or replace function public.mod_publish_post(p_actor uuid, p_post uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_post public.posts;
  v_opens timestamptz;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  select * into v_post from public.posts where id = p_post for update;
  if not found or v_post.status <> 'draft' then
    return 'gone';
  end if;
  v_opens := greatest(coalesce(v_post.opens_at, now()), now());
  if v_post.closes_at is null or v_post.closes_at <= v_opens then
    return 'invalid';
  end if;

  update public.posts set status = 'published', opens_at = v_opens where id = p_post;
  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'post_publish', 'post', p_post);
  return 'ok';
end;
$$;

-- Stäng by hand (plan O1-9). Closed is final. A scheduled post that has not opened yet goes back to
-- being a draft instead, so it never shows up as closed without anyone seeing it open.
-- Result: 'ok', 'draft' (back to draft) or 'gone' (not published).
create or replace function public.mod_close_post(p_actor uuid, p_post uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_post public.posts;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  select * into v_post from public.posts where id = p_post and status = 'published' for update;
  if not found then
    return 'gone';
  end if;
  if v_post.opens_at is not null and v_post.opens_at > now() then
    update public.posts set status = 'draft' where id = p_post;
    insert into public.moderation_log (actor_id, action, target_type, target_id)
    values (p_actor, 'post_unschedule', 'post', p_post);
    return 'draft';
  end if;
  update public.posts
  set status = 'closed',
      closes_at = case when closes_at is null or closes_at > now() then now() else closes_at end
  where id = p_post;
  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'post_close', 'post', p_post);
  return 'ok';
end;
$$;

-- Ta bort (plan O1-13): drafts, and posts that nobody answered and no idea links to.
-- The title is kept in the log row (before_text, cleared after 30 days like edited idea text).
-- Result: 'ok', 'gone' or 'in_use'.
create or replace function public.mod_delete_post(p_actor uuid, p_post uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_status text;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  select title, status into v_title, v_status from public.posts where id = p_post for update;
  if not found then
    return 'gone';
  end if;
  if v_status <> 'draft' and (
    exists (select 1 from public.answers where post_id = p_post)
    or exists (select 1 from public.ideas where prompt_id = p_post)
  ) then
    return 'in_use';
  end if;
  delete from public.posts where id = p_post;
  insert into public.moderation_log (actor_id, action, target_type, target_id, before_text)
  values (p_actor, 'post_delete', 'post', p_post, jsonb_build_object('title', v_title)::text);
  return 'ok';
end;
$$;

-- Counts per option (choice, 0 based) or per value 1 to 5 (scale) for the moderator results page.
-- Unlike public_poll_results this does not depend on who is asking.
create or replace function public.mod_poll_counts(p_post uuid)
returns table (value int, answers int)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(a.choice_index, a.scale_value) as value, count(*)::int as answers
  from public.answers a
  where a.post_id = p_post and coalesce(a.choice_index, a.scale_value) is not null
  group by coalesce(a.choice_index, a.scale_value);
$$;

-- An answer from a youth account (plan O1-14 to O1-16). Exactly one of p_choice, p_scale, p_text is set.
-- p_rule is the hold rule the text matched, only shown to moderators. Answers cannot be changed (Q7).
-- Result: 'ok', 'already', 'closed', 'invalid' or 'not_allowed'.
create or replace function public.answer_post(p_user uuid, p_post uuid, p_choice int, p_scale int, p_text text, p_rule text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_post public.posts;
  v_id uuid;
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
    if p_choice is null or p_scale is not null or p_text is not null
       or p_choice < 0 or p_choice >= jsonb_array_length(v_post.options) then
      return 'invalid';
    end if;
  elsif v_post.answer_type = 'scale' then
    if p_scale is null or p_choice is not null or p_text is not null or p_scale not between 1 and 5 then
      return 'invalid';
    end if;
  else
    if p_text is null or p_choice is not null or p_scale is not null
       or char_length(btrim(p_text)) = 0 or char_length(p_text) > 300 then
      return 'invalid';
    end if;
  end if;

  insert into public.answers (post_id, user_id, choice_index, scale_value, text_answer, matched_rule)
  values (p_post, p_user, p_choice, p_scale, p_text, case when p_text is null then null else p_rule end)
  on conflict (post_id, user_id) do nothing
  returning id into v_id;
  if v_id is null then
    return 'already';
  end if;
  return 'ok';
end;
$$;

-- Dölj a text answer (plan O4-3). The answer stays stored for the record but is shown to staff as hidden,
-- with the reason. Young people never see text answers. Logged against the post, with the reason.
-- Result: 'ok', 'gone' (no such text answer, or already hidden) or 'invalid' (unknown reason).
create or replace function public.mod_hide_answer(p_actor uuid, p_answer uuid, p_reason text, p_note text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_post uuid;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('personal_details', 'bullying', 'hate', 'other') then
    return 'invalid';
  end if;

  update public.answers
  set hidden_at = now(),
      hidden_by = p_actor,
      hidden_reason = p_reason,
      hidden_note = nullif(btrim(p_note), '')
  where id = p_answer and text_answer is not null and hidden_at is null
  returning post_id into v_post;
  if not found then
    return 'gone';
  end if;

  insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
  values (p_actor, 'answer_hide', 'post', v_post, p_reason || coalesce(': ' || nullif(btrim(p_note), ''), ''));
  return 'ok';
end;
$$;

-- Visa igen (plan O4-3): only admins can show a hidden text answer again. Clears who hid it and why;
-- the hide row stays in the log. Result: 'ok' or 'gone' (no such answer, or not hidden).
create or replace function public.mod_unhide_answer(p_actor uuid, p_answer uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_post uuid;
begin
  if not public.is_active_admin(p_actor) then
    raise exception 'not_admin' using errcode = '42501';
  end if;

  update public.answers
  set hidden_at = null, hidden_by = null, hidden_reason = null, hidden_note = null
  where id = p_answer and hidden_at is not null
  returning post_id into v_post;
  if not found then
    return 'gone';
  end if;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'answer_unhide', 'post', v_post);
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.post_option_texts(jsonb) from public, anon, authenticated;
revoke all on function public.mod_save_post(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.mod_publish_post(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mod_close_post(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mod_delete_post(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mod_poll_counts(uuid) from public, anon, authenticated;
revoke all on function public.answer_post(uuid, uuid, int, int, text, text) from public, anon, authenticated;
revoke all on function public.mod_hide_answer(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.mod_unhide_answer(uuid, uuid) from public, anon, authenticated;

grant execute on function public.post_option_texts(jsonb) to service_role;
grant execute on function public.mod_save_post(uuid, uuid, jsonb) to service_role;
grant execute on function public.mod_publish_post(uuid, uuid) to service_role;
grant execute on function public.mod_close_post(uuid, uuid) to service_role;
grant execute on function public.mod_delete_post(uuid, uuid) to service_role;
grant execute on function public.mod_poll_counts(uuid) to service_role;
grant execute on function public.answer_post(uuid, uuid, int, int, text, text) to service_role;
grant execute on function public.mod_hide_answer(uuid, uuid, text, text) to service_role;
grant execute on function public.mod_unhide_answer(uuid, uuid) to service_role;

grant select on public.public_posts, public.public_poll_results to anon, authenticated;
