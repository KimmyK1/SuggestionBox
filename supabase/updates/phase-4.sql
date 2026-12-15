-- Phase 4 (posting ideas). Run once in the SQL editor if schema.sql was applied before phase 4.
-- New projects get this from schema.sql and do not need this file. Safe to run again.

-- Every posted idea, for the posting limits (brief 5.7). Kept apart from the ideas table so that
-- deleting an idea while it is Ny (decision Q24) does not give the posts back.
-- Deleted with the account. Rows older than 7 days are not needed (cleanup job in phase 12).
create table if not exists public.idea_post_log (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists idea_post_log_user_idx on public.idea_post_log (user_id, created_at);
alter table public.idea_post_log enable row level security;
revoke all on public.idea_post_log from anon, authenticated;
grant all on public.idea_post_log to service_role;
grant all on sequence public.idea_post_log_id_seq to service_role;

-- Replaced by idea_post_log.
drop function if exists public.ideas_posted_since(uuid, timestamptz);

-- Posts an idea for a youth account in one transaction: checks the account and the limits, links the
-- council question, publishes it (or holds it when the server found a hold rule), makes the author a follower
-- and logs the post. Server code (secret key) only; the server has verified the user and the text.
-- Result: 'ok', 'not_allowed', 'per_day' or 'per_week'.
create or replace function public.post_idea(
  p_user uuid,
  p_title text,
  p_description text,
  p_category text,
  p_place text,
  p_wants_to_help boolean,
  p_prompt uuid,
  p_held_rule text,
  p_per_day int,
  p_per_week int
)
returns table (out_result text, out_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_prompt uuid;
begin
  -- One post at a time per person, so two quick taps cannot pass the limit together.
  perform pg_advisory_xact_lock(hashtextextended('post_idea:' || p_user::text, 0));

  if not exists (select 1 from public.profiles where id = p_user and role = 'youth' and active) then
    return query select 'not_allowed'::text, null::uuid;
    return;
  end if;
  if (select count(*) from public.idea_post_log where user_id = p_user and created_at > now() - interval '1 day') >= p_per_day then
    return query select 'per_day'::text, null::uuid;
    return;
  end if;
  if (select count(*) from public.idea_post_log where user_id = p_user and created_at > now() - interval '7 days') >= p_per_week then
    return query select 'per_week'::text, null::uuid;
    return;
  end if;

  -- Only an "Ungdomsrådet undrar…" question that is (or was) published can be linked.
  select p.id into v_prompt
  from public.posts p
  where p.id = p_prompt and p.kind = 'council_question' and p.status in ('published', 'closed');

  insert into public.ideas (
    author_id, title, description, category, place, wants_to_help, prompt_id,
    visibility, held_rule, held_at, published_at
  )
  values (
    p_user, p_title, p_description, p_category, p_place, p_wants_to_help, v_prompt,
    case when p_held_rule is null then 'public' else 'held' end,
    p_held_rule,
    case when p_held_rule is null then null else now() end,
    case when p_held_rule is null then now() else null end
  )
  returning id into v_id;

  insert into public.idea_followers (idea_id, user_id, reason) values (v_id, p_user, 'author')
  on conflict do nothing;
  insert into public.idea_post_log (user_id) values (p_user);

  return query select 'ok'::text, v_id;
end;
$$;

-- Deletes the author's own idea while it is still Ny (decision Q24): not removed by a moderator,
-- not merged, and no other idea merged into it. Votes and followers go with it. Returns true when deleted.
create or replace function public.delete_own_idea(p_user uuid, p_idea uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_deleted uuid;
begin
  delete from public.ideas i
  where i.id = p_idea
    and i.author_id = p_user
    and i.status = 'new'
    and i.visibility in ('public', 'held')
    and i.merged_into is null
    and not exists (select 1 from public.ideas m where m.merged_into = i.id)
  returning i.id into v_deleted;
  return v_deleted is not null;
end;
$$;

revoke all on function public.post_idea(uuid, text, text, text, text, boolean, uuid, text, int, int) from anon, authenticated, public;
revoke all on function public.delete_own_idea(uuid, uuid) from anon, authenticated, public;
grant execute on function public.post_idea(uuid, text, text, text, text, boolean, uuid, text, int, int) to service_role;
grant execute on function public.delete_own_idea(uuid, uuid) to service_role;

-- Mina idéer: the signed-in user's own ideas with what the list and the detail need.
-- New columns are added at the end so the view can be replaced in place.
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
    )::int as total_votes
  from public.ideas i
  where i.author_id = auth.uid();

grant select on public.my_ideas to authenticated;
