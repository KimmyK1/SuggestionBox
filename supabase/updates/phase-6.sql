-- Phase 6 (moderator area, part 1). Run once in the SQL editor if schema.sql was applied before phase 6.
-- New projects get this from schema.sql and do not need this file. Safe to run again.
-- After this file, run supabase/cron.sql again to add the moderation log job (README, "Scheduled jobs").

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Staff name shown in the moderation log and on the admin page. Youth accounts never have one.
alter table public.profiles add column if not exists display_name text;
alter table public.profiles drop constraint if exists profiles_display_name_length;
alter table public.profiles add constraint profiles_display_name_length
  check (display_name is null or char_length(display_name) between 1 and 60);

-- The Pausade tab and the report limit read these often (Ej granskat and Anmälda already have indexes).
create index if not exists ideas_held_idx on public.ideas (held_at) where visibility = 'held';
create index if not exists reports_user_time_idx on public.reports (user_id, created_at);

-- ---------------------------------------------------------------------------
-- Functions called from server code (secret key) only. Every moderator function checks the
-- acting account again (active staff, or active admin), changes the idea in one transaction
-- and writes the moderation log row in the same transaction, so no action is ever unlogged.
-- ---------------------------------------------------------------------------

create or replace function public.is_active_staff(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = p_user and role in ('moderator', 'admin') and active
  );
$$;

create or replace function public.is_active_admin(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = p_user and role = 'admin' and active);
$$;

-- Markera som granskad, one idea or a batch (brief 5.8). Only public ideas.
-- With p_resolve_reports (tab Anmälda) the open reports are closed too and the idea stays as it is.
-- Returns how many ideas were marked.
create or replace function public.mod_mark_reviewed(p_actor uuid, p_ideas uuid[], p_resolve_reports boolean)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  with done as (
    update public.ideas i
    set reviewed_at = now(), reviewed_by = p_actor
    where i.id = any (p_ideas)
      and i.visibility = 'public'
      and (p_resolve_reports or i.reviewed_at is null)
    returning i.id
  ),
  resolved as (
    update public.reports r
    set resolved_at = now(), resolved_by = p_actor
    where p_resolve_reports and r.resolved_at is null and r.idea_id in (select id from done)
    returning r.id
  )
  insert into public.moderation_log (actor_id, action, target_type, target_id)
  select p_actor, case when p_resolve_reports then 'reports_dismissed' else 'mark_reviewed' end, 'idea', d.id
  from done d;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Godkänn: publishes a held idea (brief 5.8). Result: 'ok' or 'gone' (no longer held).
create or replace function public.mod_approve(p_actor uuid, p_idea uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rule text;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  update public.ideas
  set visibility = 'public',
      published_at = coalesce(published_at, now()),
      reviewed_at = now(),
      reviewed_by = p_actor
  where id = p_idea and visibility = 'held'
  returning held_rule into v_rule;
  if not found then
    return 'gone';
  end if;

  insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
  values (p_actor, 'approve', 'idea', p_idea, v_rule);
  return 'ok';
end;
$$;

-- Redigera: title and description (decision Q2). The original is kept in the log (before_text, as JSON)
-- and cleared after 30 days by purge_moderation_log. Editing counts as reviewing and closes open reports.
-- A held idea stays held until Godkänn. Result: 'ok', 'unchanged' or 'gone'.
create or replace function public.mod_edit(p_actor uuid, p_idea uuid, p_title text, p_description text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_description text;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  select title, description into v_title, v_description
  from public.ideas
  where id = p_idea and visibility in ('public', 'held')
  for update;
  if not found then
    return 'gone';
  end if;
  if v_title = p_title and v_description is not distinct from p_description then
    return 'unchanged';
  end if;

  update public.ideas
  set title = p_title, description = p_description, reviewed_at = now(), reviewed_by = p_actor
  where id = p_idea;

  update public.reports
  set resolved_at = now(), resolved_by = p_actor
  where idea_id = p_idea and resolved_at is null;

  insert into public.moderation_log (actor_id, action, target_type, target_id, before_text)
  values (
    p_actor, 'edit', 'idea', p_idea,
    jsonb_build_object('title', v_title, 'description', v_description)::text
  );
  return 'ok';
end;
$$;

-- Ta bort: reason key from the config list plus optional free text (brief 5.8). The author sees
-- "Borttagen" with the reason category in Mina idéer; the note is for staff only (my_ideas leaves it out).
-- Closes open reports. Result: 'ok' or 'gone'.
create or replace function public.mod_remove(p_actor uuid, p_idea uuid, p_reason text, p_note text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;

  update public.ideas
  set visibility = 'removed',
      removed_reason = p_reason,
      removed_note = p_note,
      reviewed_at = now(),
      reviewed_by = p_actor
  where id = p_idea and visibility in ('public', 'held');
  if not found then
    return 'gone';
  end if;

  update public.reports
  set resolved_at = now(), resolved_by = p_actor
  where idea_id = p_idea and resolved_at is null;

  insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
  values (p_actor, 'remove', 'idea', p_idea, p_reason || coalesce(': ' || p_note, ''));
  return 'ok';
end;
$$;

-- Anmäl (decision Q8): signed-in youth only, one report per person per idea (unique key),
-- at most p_per_day reports per person in 24 hours, never on the person's own idea.
-- Result: 'ok', 'already', 'own', 'closed', 'too_many' or 'not_allowed'.
create or replace function public.report_idea(p_user uuid, p_idea uuid, p_reason text, p_per_day int)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_author uuid;
begin
  -- One report at a time per person, so quick taps cannot pass the limit together.
  perform pg_advisory_xact_lock(hashtextextended('report_idea:' || p_user::text, 0));

  if not exists (select 1 from public.profiles where id = p_user and role = 'youth' and active) then
    return 'not_allowed';
  end if;

  select author_id into v_author
  from public.ideas
  where id = p_idea and visibility = 'public' and merged_into is null;
  if not found then
    return 'closed';
  end if;
  if v_author = p_user then
    return 'own';
  end if;
  if exists (select 1 from public.reports where idea_id = p_idea and user_id = p_user) then
    return 'already';
  end if;
  if (select count(*) from public.reports where user_id = p_user and created_at > now() - interval '1 day') >= p_per_day then
    return 'too_many';
  end if;

  insert into public.reports (idea_id, user_id, reason) values (p_idea, p_user, p_reason)
  on conflict (idea_id, user_id) do nothing;
  return 'ok';
end;
$$;

-- Staff list for the admin page: email, name, role, state, last sign-in and whether two-factor is set up.
-- Only staff rows; youth accounts and their addresses are never returned. The server checks the admin first.
create or replace function public.staff_list()
returns table (
  id uuid,
  email text,
  display_name text,
  role text,
  active boolean,
  invited_at timestamptz,
  last_sign_in_at timestamptz,
  has_totp boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id, u.email::text, p.display_name, p.role, p.active, u.invited_at, u.last_sign_in_at,
    exists (
      select 1 from auth.mfa_factors f
      where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified'
    ),
    p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.role in ('moderator', 'admin')
  order by p.active desc, p.role, lower(coalesce(p.display_name, u.email::text));
$$;

-- Makes a freshly invited account a moderator. Only an account that was never used as a youth account
-- (no age or consent given) can be turned into staff. Result: 'ok', 'not_new' or 'not_allowed'.
create or replace function public.make_moderator(p_actor uuid, p_target uuid, p_name text)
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

  update public.profiles
  set role = 'moderator', display_name = p_name, active = true
  where id = p_target and role = 'youth' and age_confirmed_at is null and privacy_consent_at is null;
  if not found then
    return 'not_new';
  end if;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, 'invite', 'staff', p_target);
  return 'ok';
end;
$$;

-- Skicka ny inbjudan: checks that an admin may send a new invitation to this person, and with
-- p_log = true writes the log row. The app calls it once to check before sending and once to log after
-- Supabase has sent the email, so the log only lists invitations that really went out.
-- Only an active moderator (not an admin, not oneself) whose invitation link was never used.
-- Result: 'ok', 'self', 'gone', 'used' or 'not_allowed'.
create or replace function public.mod_reinvite(p_actor uuid, p_target uuid, p_log boolean)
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
  if not exists (select 1 from public.profiles where id = p_target and role = 'moderator' and active) then
    return 'gone';
  end if;
  if exists (select 1 from auth.users where id = p_target and email_confirmed_at is not null) then
    return 'used';
  end if;

  if p_log then
    insert into public.moderation_log (actor_id, action, target_type, target_id)
    values (p_actor, 'reinvite', 'staff', p_target);
  end if;
  return 'ok';
end;
$$;

-- Deactivates or reactivates a staff account. An admin cannot change their own account, so there is
-- always at least one active admin. Result: 'ok', 'self', 'gone' or 'not_allowed'.
create or replace function public.set_staff_active(p_actor uuid, p_target uuid, p_active boolean)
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

  update public.profiles
  set active = p_active
  where id = p_target and role in ('moderator', 'admin') and active <> p_active;
  if not found then
    return 'gone';
  end if;

  insert into public.moderation_log (actor_id, action, target_type, target_id)
  values (p_actor, case when p_active then 'reactivate' else 'deactivate' end, 'staff', p_target);
  return 'ok';
end;
$$;

-- Retention for the moderation log (brief section 9): original texts cleared after p_before_text_days,
-- rows deleted after p_keep_months. Scheduled in cron.sql. Returns the number of rows changed.
create or replace function public.purge_moderation_log(p_before_text_days int, p_keep_months int)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cleared int;
  v_deleted int;
begin
  update public.moderation_log
  set before_text = null
  where before_text is not null and created_at < now() - make_interval(days => p_before_text_days);
  get diagnostics v_cleared = row_count;

  delete from public.moderation_log where created_at < now() - make_interval(months => p_keep_months);
  get diagnostics v_deleted = row_count;

  return v_cleared + v_deleted;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: server code (secret key) and the scheduled job only.
-- ---------------------------------------------------------------------------
revoke all on function public.is_active_staff(uuid) from public, anon, authenticated;
revoke all on function public.is_active_admin(uuid) from public, anon, authenticated;
revoke all on function public.mod_mark_reviewed(uuid, uuid[], boolean) from public, anon, authenticated;
revoke all on function public.mod_approve(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mod_edit(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.mod_remove(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.report_idea(uuid, uuid, text, int) from public, anon, authenticated;
revoke all on function public.staff_list() from public, anon, authenticated;
revoke all on function public.make_moderator(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.set_staff_active(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.mod_reinvite(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.purge_moderation_log(int, int) from public, anon, authenticated;
grant execute on function public.is_active_staff(uuid) to service_role;
grant execute on function public.is_active_admin(uuid) to service_role;
grant execute on function public.mod_mark_reviewed(uuid, uuid[], boolean) to service_role;
grant execute on function public.mod_approve(uuid, uuid) to service_role;
grant execute on function public.mod_edit(uuid, uuid, text, text) to service_role;
grant execute on function public.mod_remove(uuid, uuid, text, text) to service_role;
grant execute on function public.report_idea(uuid, uuid, text, int) to service_role;
grant execute on function public.staff_list() to service_role;
grant execute on function public.make_moderator(uuid, uuid, text) to service_role;
grant execute on function public.set_staff_active(uuid, uuid, boolean) to service_role;
grant execute on function public.mod_reinvite(uuid, uuid, boolean) to service_role;
grant execute on function public.purge_moderation_log(int, int) to service_role;
