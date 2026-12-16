-- Hear Me Out (Bromma): database schema.
-- Run once in the Supabase SQL editor of a new project (region eu-north-1, Stockholm).
-- Safe to read top to bottom: extensions, helpers, tables, indexes, views, functions, security, grants.
--
-- Rules this schema follows:
-- * Row level security is enabled on every table.
-- * anon and authenticated can only read the public views (and their own rows through the my_* views).
-- * All writes go through server code, with the user's session or the secret key.
-- * Email addresses live only in auth.users. No app table stores one.
-- * Settings that might change (limits, windows, cycle rules) live in src/config/app.ts and are
--   passed to the functions below as arguments, so the config file stays the single source.

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Short public id for idea URLs (/i/[shortId]). 8 characters without look-alikes (no 0, 1, i, l, o).
create or replace function public.gen_short_id()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  bytes bytea := extensions.gen_random_bytes(8);
  result text := '';
  i int;
begin
  for i in 0..7 loop
    result := result || substr(alphabet, (get_byte(bytes, i) % length(alphabet)) + 1, 1);
  end loop;
  return result;
end;
$$;

-- Keeps updated_at current on every update.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'youth' check (role in ('youth', 'moderator', 'admin')),
  active boolean not null default true,
  locale text not null default 'sv' check (locale in ('sv', 'en')),
  -- Dark is the default for new accounts (owner, phase 14).
  theme text not null default 'dark' check (theme in ('light', 'dark')),
  age_confirmed_at timestamptz,
  privacy_consent_version text,
  privacy_consent_at timestamptz,
  notify_consent_at timestamptz,
  -- When the current 90-day session started (Supabase Free cannot time-box sessions, the app does it).
  session_started_at timestamptz,
  inactivity_notice_sent_at timestamptz,
  -- Staff name shown in the moderation log and on the admin page. Youth accounts never have one.
  display_name text constraint profiles_display_name_length
    check (display_name is null or char_length(display_name) between 1 and 60),
  created_at timestamptz not null default now(),
  last_active_at timestamptz,
  -- Sample accounts from supabase/demo-content.sql (phase 15): never emailed, never in the inactivity cleanup.
  is_seed boolean not null default false
);

create table public.notification_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  own_status boolean not null default false,
  voted_status boolean not null default false,
  event_invites boolean not null default false,
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  updated_at timestamptz not null default now()
);

-- Council questions, polls and info posts. Created before ideas because ideas can link to a question.
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('council_question', 'poll', 'info')),
  source text not null,
  title text not null,
  title_en text,
  body text,
  body_en text,
  -- 'multi' (flervalsfråga, phase 14): pick one or more options.
  answer_type text check (answer_type in ('choice', 'multi', 'scale', 'text')),
  options jsonb,
  scale_low text,
  scale_high text,
  scale_low_en text,
  scale_high_en text,
  what_next text,
  what_next_en text,
  -- Estimated answer time in seconds ("ca N sek"). Empty means the default per answer type from config.
  est_seconds int check (est_seconds > 0),
  opens_at timestamptz,
  closes_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  -- Rows from supabase/seed.sql. Development builds label them "Exempelinnehåll".
  is_seed boolean not null default false,
  constraint poll_has_answer_type check (kind <> 'poll' or answer_type is not null),
  -- Lengths (the app checks the same limits from src/config/app.ts, the 4 character title minimum included).
  constraint posts_text_lengths check (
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
  ),
  -- Only polls have an answer type; council questions are answered with an idea and info posts not at all.
  constraint posts_answer_type_kind check ((kind = 'poll') = (answer_type is not null)),
  -- Choice and multiple-choice polls have 2 to 6 options; other posts have none.
  constraint posts_options_shape check (
    case
      when answer_type in ('choice', 'multi') then
        case when jsonb_typeof(options) = 'array' then jsonb_array_length(options) between 2 and 6 else false end
      else options is null
    end
  ),
  constraint posts_dates_order check (closes_at is null or opens_at is null or closes_at >= opens_at)
);

create table public.ideas (
  id uuid primary key default gen_random_uuid(),
  short_id text not null unique default public.gen_short_id(),
  author_id uuid references public.profiles (id) on delete set null,
  -- Title 1 to 60 characters here; the 4 character minimum is checked in the app (config).
  title text not null check (char_length(title) between 1 and 60),
  description text check (char_length(description) <= 280),
  -- Category and place keys are validated in the app against src/config/app.ts.
  category text not null,
  place text,
  wants_to_help boolean not null default false,
  prompt_id uuid references public.posts (id) on delete set null,
  status text not null default 'new'
    check (status in ('new', 'under_review', 'sent_to_council', 'accepted', 'not_now', 'planned', 'done')),
  status_reason text,
  status_reason_en text,
  -- When the status last changed. The "Blev av" tag shows its month and year.
  status_changed_at timestamptz,
  visibility text not null default 'public' check (visibility in ('public', 'held', 'removed')),
  held_rule text,
  held_at timestamptz,
  removed_reason text,
  removed_note text,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  council_reply text,
  council_reply_en text,
  council_reply_at timestamptz,
  -- Short outcome text written when the idea is marked Klar (decision Q13).
  outcome text,
  outcome_en text,
  -- Who handles the idea from Skickad till ungdomsrådet on (phase 15): a key from departments in src/config/app.ts,
  -- checked in the app. Empty means Ungdomsrådet.
  handled_by text,
  merged_into uuid references public.ideas (id) on delete set null,
  -- Normalised text over title and description for similarity search (pg_trgm).
  search_text text generated always as (lower(title || ' ' || coalesce(description, ''))) stored,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  updated_at timestamptz not null default now(),
  -- Rows from supabase/seed.sql. Development builds label them "Exempelinnehåll".
  is_seed boolean not null default false,
  constraint not_now_has_reason check (status <> 'not_now' or status_reason is not null),
  constraint not_merged_into_self check (merged_into is distinct from id),
  -- The youth council's reply: up to 600 characters (the app checks the same limit from src/config/app.ts).
  constraint ideas_council_reply_length check (
    (council_reply is null or char_length(council_reply) <= 600)
    and (council_reply_en is null or char_length(council_reply_en) <= 600)
  ),
  -- The outcome text written when an idea is marked Klar (decision Q13): up to 280 characters.
  constraint ideas_outcome_length check (
    (outcome is null or char_length(outcome) <= 280)
    and (outcome_en is null or char_length(outcome_en) <= 280)
  ),
  constraint ideas_handled_by_key check (handled_by is null or handled_by ~ '^[a-z][a-z0-9_]{0,39}$')
);

create table public.votes (
  id bigserial primary key,
  idea_id uuid not null references public.ideas (id) on delete cascade,
  -- Set to null when the account is deleted: the vote keeps counting but is no longer linked to a person.
  user_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (idea_id, user_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  idea_id uuid not null references public.ideas (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  reason text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  unique (idea_id, user_id)
);

create table public.merge_suggestions (
  id uuid primary key default gen_random_uuid(),
  main_idea_id uuid not null references public.ideas (id) on delete cascade,
  idea_ids uuid[] not null,
  similarity real,
  status text not null default 'suggested' check (status in ('suggested', 'confirmed', 'dismissed', 'undone')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  undone_by uuid references public.profiles (id) on delete set null,
  undone_at timestamptz
);

-- Every idea a merge changed, with where it pointed before, so undo restores exactly (phase 7).
create table public.merge_members (
  merge_id uuid not null references public.merge_suggestions (id) on delete cascade,
  idea_id uuid not null references public.ideas (id) on delete cascade,
  previous_merged_into uuid references public.ideas (id) on delete set null,
  primary key (merge_id, idea_id)
);

-- Every follower row a merge added, so undo removes only those.
create table public.merge_followers (
  merge_id uuid not null references public.merge_suggestions (id) on delete cascade,
  idea_id uuid not null references public.ideas (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (merge_id, user_id)
);

create table public.idea_followers (
  idea_id uuid not null references public.ideas (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('author', 'voter', 'merged')),
  created_at timestamptz not null default now(),
  primary key (idea_id, user_id)
);

create table public.cycles (
  id uuid primary key default gen_random_uuid(),
  month date not null unique,
  closes_at timestamptz not null,
  prepared_at timestamptz,
  sent_at timestamptz,
  sent_by uuid references public.profiles (id) on delete set null
);

create table public.cycle_entries (
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  idea_id uuid not null references public.ideas (id) on delete cascade,
  rank int not null,
  votes_at_close int not null,
  primary key (cycle_id, idea_id)
);

create table public.answers (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  choice_index int check (choice_index >= 0),
  -- Multiple-choice answers (phase 14): the picked options, 0 based, sorted, each once, at least one.
  choice_indexes int[],
  scale_value int check (scale_value between 1 and 5),
  text_answer text check (char_length(text_answer) <= 300),
  matched_rule text,
  -- Hidden by a moderator (plan O4-3). Reason keys from src/config/app.ts.
  hidden_at timestamptz,
  hidden_by uuid references public.profiles (id) on delete set null,
  hidden_reason text,
  hidden_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_id, user_id),
  constraint answers_choice_indexes_shape check (
    choice_indexes is null
    or (cardinality(choice_indexes) between 1 and 20 and 0 <= all (choice_indexes) and array_position(choice_indexes, null) is null)
  ),
  constraint answers_hidden_shape check (
    (hidden_at is null) = (hidden_reason is null)
    and (hidden_note is null or hidden_at is not null)
    and char_length(hidden_note) <= 300
  )
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  -- Optional: events may exist without an idea (decision Q14).
  idea_id uuid references public.ideas (id) on delete set null,
  title text not null,
  title_en text,
  description text,
  description_en text,
  place text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  -- Rows from supabase/seed.sql. Development builds label them "Exempelinnehåll".
  is_seed boolean not null default false,
  -- RSVPs and invite links are deleted 90 days after the event (brief 9, plan S4-17); the counts stay here.
  rsvp_yes_count int,
  rsvp_no_count int,
  invited_count int,
  no_answer_count int,
  rsvps_cleared_at timestamptz,
  -- The same limits as src/config/app.ts (events). The end, when set, is after the start.
  constraint events_lengths check (
    char_length(title) between 1 and 80
    and (title_en is null or char_length(title_en) <= 80)
    and (description is null or char_length(description) <= 400)
    and (description_en is null or char_length(description_en) <= 400)
    and (place is null or char_length(place) <= 80)
  ),
  constraint events_end_after_start check (ends_at is null or ends_at > starts_at)
);

create table public.rsvps (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  answer text not null check (answer in ('yes', 'no')),
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table public.invite_tokens (
  token uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz
);

create table public.email_outbox (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  -- Never contains an email address. The address is looked up in auth.users when sending.
  payload jsonb not null default '{}'::jsonb,
  send_after timestamptz not null default now(),
  attempts int not null default 0,
  -- cancelled: unsubscribed, or every item of a digest was undone the same day (plan P2-4).
  status text not null default 'queued' constraint email_outbox_status_check
    check (status in ('queued', 'sent', 'failed', 'cancelled')),
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

create table public.moderation_log (
  id bigserial primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  reason text,
  -- Original text before an edit. Cleared after 30 days (retention job).
  before_text text,
  created_at timestamptz not null default now()
);

-- Rate limit events: key is an email hash or a salted IP hash, never a plain address. Rows live 1 hour.
create table public.rate_limit_events (
  id bigserial primary key,
  kind text not null,
  key text not null,
  created_at timestamptz not null default now()
);

-- Every posted idea, for the posting limits (brief 5.7). Kept apart from the ideas table so that
-- deleting an idea while it is Ny (decision Q24) does not give the posts back.
-- Deleted with the account. Rows older than 7 days are deleted by the retention job (plan S1).
create table public.idea_post_log (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- What each real run of the retention job did (plan S1): counts only, no ids. Kept 12 months.
create table public.retention_runs (
  id bigserial primary key,
  ran_at timestamptz not null default now(),
  report jsonb not null
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index ideas_status_visibility_idx on public.ideas (status, visibility) where merged_into is null;
create index ideas_author_idx on public.ideas (author_id);
create index ideas_merged_into_idx on public.ideas (merged_into);
create index ideas_review_queue_idx on public.ideas (created_at) where reviewed_at is null;
create index ideas_search_trgm_idx on public.ideas using gin (search_text extensions.gin_trgm_ops);
create index votes_idea_created_idx on public.votes (idea_id, created_at);
create index votes_user_idx on public.votes (user_id);
create index reports_open_idx on public.reports (idea_id) where resolved_at is null;
create index ideas_held_idx on public.ideas (held_at) where visibility = 'held';
create index reports_user_time_idx on public.reports (user_id, created_at);
create index followers_user_idx on public.idea_followers (user_id);
create index answers_post_idx on public.answers (post_id);
create index events_starts_idx on public.events (starts_at);
create index events_idea_idx on public.events (idea_id) where idea_id is not null;
-- One invite link per person per event (plan Q2-9).
create unique index invite_tokens_event_user_idx on public.invite_tokens (event_id, user_id);
create index invite_tokens_user_idx on public.invite_tokens (user_id);
create index rsvps_user_idx on public.rsvps (user_id);
create index outbox_queue_idx on public.email_outbox (send_after) where status = 'queued';
-- At most one queued status digest per person: later changes go into the same row (plan P1-6).
create unique index outbox_one_digest_idx on public.email_outbox (user_id)
  where status = 'queued' and kind = 'status_digest';
create index outbox_user_sent_idx on public.email_outbox (user_id, sent_at) where status = 'sent';
create index modlog_created_idx on public.moderation_log (created_at);
create index rate_limit_lookup_idx on public.rate_limit_events (kind, key, created_at);
create index idea_post_log_user_idx on public.idea_post_log (user_id, created_at);
-- The retention job (plan S1) deletes by age.
create index idea_post_log_created_idx on public.idea_post_log (created_at);
create index rate_limit_created_idx on public.rate_limit_events (created_at);
create index retention_runs_ran_idx on public.retention_runs (ran_at);
create index outbox_kind_user_idx on public.email_outbox (user_id, kind);
create index merge_suggestions_status_idx on public.merge_suggestions (status, decided_at);
create index merge_members_idea_idx on public.merge_members (idea_id);
create index merge_followers_user_idx on public.merge_followers (user_id);
create index posts_status_idx on public.posts (status, closes_at);
create index ideas_prompt_idx on public.ideas (prompt_id) where prompt_id is not null;
-- Votes and answers are counted per week or month on Statistik (plan R1).
create index votes_created_idx on public.votes (created_at);
create index answers_created_idx on public.answers (created_at);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create trigger ideas_touch before update on public.ideas
  for each row execute function public.touch_updated_at();
create trigger posts_touch before update on public.posts
  for each row execute function public.touch_updated_at();
create trigger answers_touch before update on public.answers
  for each row execute function public.touch_updated_at();
create trigger rsvps_touch before update on public.rsvps
  for each row execute function public.touch_updated_at();
create trigger notification_prefs_touch before update on public.notification_prefs
  for each row execute function public.touch_updated_at();

-- A profile row for every new auth user. Role is always youth here; admins are set by hand (README).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  insert into public.notification_prefs (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Sample accounts from supabase/demo-content.sql (profiles.is_seed, phase 15) never get an email: a row for one is
-- dropped before it is stored, whatever queued it (digests, invites, event changes, the inactivity notice).
create or replace function public.outbox_skip_sample_accounts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.is_seed) then
    return null;
  end if;
  return new;
end;
$$;

create trigger email_outbox_skip_sample before insert on public.email_outbox
  for each row execute function public.outbox_skip_sample_accounts();

-- ---------------------------------------------------------------------------
-- Views
-- These views run with the rights of their owner (the default in Postgres), so they can read
-- the tables while anon and authenticated cannot. They expose no author ids and no moderation fields.
-- ---------------------------------------------------------------------------

-- Ideas plus every idea merged into them (one level, merges always point at the main idea).
create view public.idea_family with (security_barrier) as
  select i.id as idea_id, i.id as member_id from public.ideas i
  union all
  select m.merged_into as idea_id, m.id as member_id from public.ideas m where m.merged_into is not null;

-- Public ideas with total votes: distinct voters across the idea and the ideas merged into it.
-- Votes of deleted accounts (user_id null) still count, once each.
create view public.public_ideas with (security_barrier) as
  select
    i.id,
    i.short_id,
    i.title,
    i.description,
    i.category,
    i.place,
    i.wants_to_help,
    i.prompt_id,
    i.status,
    i.status_reason,
    i.status_reason_en,
    i.council_reply,
    i.council_reply_en,
    i.council_reply_at,
    i.outcome,
    i.outcome_en,
    i.status_changed_at,
    i.created_at,
    i.published_at,
    i.is_seed,
    (
      select count(distinct coalesce(v.user_id::text, 'deleted-' || v.id))
      from public.idea_family f
      join public.votes v on v.idea_id = f.member_id
      where f.idea_id = i.id
    )::int as total_votes,
    -- Who handles the idea (phase 15): a key from departments in src/config/app.ts, empty means Ungdomsrådet.
    i.handled_by
  from public.ideas i
  where i.visibility = 'public' and i.merged_into is null;

create view public.public_posts with (security_barrier) as
  select
    p.id, p.kind, p.source, p.title, p.title_en, p.body, p.body_en, p.answer_type, p.options,
    p.scale_low, p.scale_high, p.what_next, p.what_next_en, p.est_seconds, p.opens_at, p.closes_at, p.status,
    p.is_seed, p.scale_low_en, p.scale_high_en
  from public.posts p
  where p.status in ('published', 'closed') and (p.opens_at is null or p.opens_at <= now());

create view public.public_events with (security_barrier) as
  select
    e.id, e.title, e.title_en, e.description, e.description_en, e.place, e.starts_at, e.ends_at,
    i.short_id as idea_short_id, e.is_seed
  from public.events e
  left join public.ideas i on i.id = e.idea_id and i.visibility = 'public'
  where e.cancelled_at is null;

-- Aggregated poll results. Only for choice, multiple-choice and scale polls; text answers are never public.
-- Counts of an open poll are only shown to someone who answered it; once closed, to everyone (plan O1-18).
-- answers: how many picked this value. respondents: how many answered the poll at all; for a multiple-choice
-- poll the shares are answers / respondents, since one person can pick several options (phase 14).
create view public.public_poll_results with (security_barrier) as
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

-- The signed-in user's own ideas (Mina idéer), including held and removed ones.
-- Shows the removal reason category to the author only, never the moderator note.
-- The author of a merged idea keeps their card and sees the kept idea's link, status and
-- combined count (plan N1-19). Nothing about the kept idea's author. The kept_* columns are empty
-- when the kept idea is not public.
create view public.my_ideas with (security_barrier) as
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
    )::int as kept_total_votes,
    i.handled_by
  from public.ideas i
  left join public.ideas k on k.id = i.merged_into and k.visibility = 'public' and k.merged_into is null
  where i.author_id = auth.uid();

create view public.my_votes with (security_barrier) as
  select coalesce(i.merged_into, v.idea_id) as idea_id, min(v.created_at) as created_at
  from public.votes v
  join public.ideas i on i.id = v.idea_id
  where v.user_id = auth.uid()
  group by coalesce(i.merged_into, v.idea_id);

create view public.my_answers with (security_barrier) as
  select a.post_id, a.choice_index, a.scale_value, a.created_at, a.choice_indexes from public.answers a where a.user_id = auth.uid();

create view public.my_rsvps with (security_barrier) as
  select r.event_id, r.answer, r.updated_at from public.rsvps r where r.user_id = auth.uid();

-- ---------------------------------------------------------------------------
-- Functions called from server code (settings are passed in from src/config/app.ts)
-- ---------------------------------------------------------------------------

-- Ranking for the current cycle (brief 5.2, 5.3, decisions Q15 to Q17), at any moment p_at.
-- Competing ideas: public, not merged, status Ny (ideas under review or sent to the council have left, Q15).
-- Counted votes: distinct voters across the idea and the ideas merged into it, cast in the window before p_at.
-- A vote cast exactly one window before p_at no longer counts.
-- Ties (Q17): the idea that reached its count first ranks higher, that is the one whose latest counted vote
-- is oldest. Ideas without counted votes use their publish time. Last resort: the id, so the order is stable.
-- Sample ideas (is_seed, phase 15) are listed after every real idea and are never eligible, so they never take a
-- place in the monthly top 5 and never move a real idea's rank.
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
      coalesce(t.reached_at, i.published_at, i.created_at) as reached_at,
      i.is_seed
    from public.ideas i
    left join totals t on t.idea_id = i.id
    where i.visibility = 'public' and i.merged_into is null and i.status = 'new'
  )
  select
    c.idea_id,
    c.counted_votes,
    c.reached_at,
    not c.is_seed and c.counted_votes >= p_min_votes as eligible,
    (row_number() over (
      order by c.is_seed asc, (c.counted_votes >= p_min_votes) desc, c.counted_votes desc, c.reached_at asc, c.idea_id asc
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

-- Monthly cycle (brief section 3, decisions Q3, Q15, Q17, Q25)
-- A cycle is a calendar month in Stockholm and closes when the next month starts there.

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

-- Records a rate-limited action if the limit allows it. Returns true when allowed.
-- p_key must already be hashed by the caller (email hash or salted IP hash).
create or replace function public.rate_limit_take(p_kind text, p_key text, p_window interval, p_max int)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  used int;
begin
  perform pg_advisory_xact_lock(hashtext(p_kind || ':' || p_key));
  select count(*) into used
  from public.rate_limit_events
  where kind = p_kind and key = p_key and created_at > now() - p_window;
  if used >= p_max then
    return false;
  end if;
  insert into public.rate_limit_events (kind, key) values (p_kind, p_key);
  return true;
end;
$$;

-- The auth user id for an email address, or null. Server code (secret key) only: used before sending
-- a sign-in code, to store the language the person uses now so the code email is in that language.
-- Returns only the id; the address itself never leaves auth.users.
create or replace function public.auth_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from auth.users u where lower(u.email) = lower(p_email) limit 1;
$$;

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
-- Moderator area (brief 4, 5.8, 5.15, decision Q8). Server code (secret key) only. Every moderator
-- function checks the acting account again (active staff, or active admin), changes the idea in one
-- transaction and writes the moderation log row in the same transaction, so no action is ever unlogged.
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

-- Questions, polls and info posts (phase 8, plan section O).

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
-- Statuses, the monthly top 5 and email (phase 9, plan section P). Server code (secret key) only.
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

-- Ändra status (brief 5.15 point 2, plan P1-2, Q1-3, Q1-4, W5). Server code only; the app has checked the session.
-- Statuses that can be set by hand: Ny, Under granskning, Skickad till ungdomsrådet, Antagen, Inte just nu and
-- Klar. Planerad only comes from an event (plan Q3-1); a Planerad idea can only keep its status here, to change who
-- handles it. Inte just nu needs a reason; Klar needs an outcome text and is only for ideas that are Antagen,
-- Planerad or Klar. Other statuses clear the reason and the outcome.
-- p_handler (phase 15): who handles the idea, a key from departments in src/config/app.ts (checked in the app).
-- Kept from Skickad till ungdomsrådet on; Ny and Under granskning clear it. Empty means Ungdomsrådet. A change is
-- logged as its own row ('handler', or 'handler_remove' when cleared) and sends no email.
-- Only public ideas that are not merged.
-- Result: 'ok', 'unchanged', 'invalid', 'gone' or 'cycle_closing'.
create or replace function public.mod_set_status(
  p_actor uuid,
  p_idea uuid,
  p_status text,
  p_reason text,
  p_reason_en text,
  p_hour int default 17,
  p_time_zone text default 'Europe/Stockholm',
  p_outcome text default null,
  p_outcome_en text default null,
  p_handler text default null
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
  v_old_handler text;
  v_reason text := nullif(btrim(p_reason), '');
  v_reason_en text := nullif(btrim(p_reason_en), '');
  v_outcome text := nullif(btrim(p_outcome), '');
  v_outcome_en text := nullif(btrim(p_outcome_en), '');
  v_handler text := nullif(btrim(p_handler), '');
  v_status_changed boolean;
begin
  if not public.is_active_staff(p_actor) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('new', 'under_review', 'sent_to_council', 'accepted', 'not_now', 'planned', 'done') then
    return 'invalid';
  end if;
  if v_handler is not null and v_handler !~ '^[a-z][a-z0-9_]{0,39}$' then
    return 'invalid';
  end if;
  if p_status in ('new', 'under_review') then
    v_handler := null;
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

  select i.status, i.status_reason, i.status_reason_en, i.outcome, i.outcome_en, i.handled_by
  into v_old, v_old_reason, v_old_reason_en, v_old_outcome, v_old_outcome_en, v_old_handler
  from public.ideas i
  where i.id = p_idea and i.visibility = 'public' and i.merged_into is null
  for update;
  if not found then
    return 'gone';
  end if;
  if p_status = 'done' and v_old not in ('accepted', 'planned', 'done') then
    return 'invalid';
  end if;
  if p_status = 'planned' and v_old <> 'planned' then
    return 'invalid';
  end if;
  v_status_changed := v_old <> p_status
    or v_old_reason is distinct from v_reason or v_old_reason_en is distinct from v_reason_en
    or v_old_outcome is distinct from v_outcome or v_old_outcome_en is distinct from v_outcome_en;
  if not v_status_changed and v_old_handler is not distinct from v_handler then
    return 'unchanged';
  end if;

  update public.ideas
  set status = p_status,
      status_reason = v_reason,
      status_reason_en = v_reason_en,
      outcome = v_outcome,
      outcome_en = v_outcome_en,
      handled_by = v_handler,
      status_changed_at = case when v_old <> p_status then now() else status_changed_at end
  where id = p_idea;

  if v_status_changed then
    insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
    values (p_actor, 'status', 'idea', p_idea, p_status);
  end if;
  if v_old_handler is distinct from v_handler then
    insert into public.moderation_log (actor_id, action, target_type, target_id, reason)
    values (p_actor, case when v_handler is null then 'handler_remove' else 'handler' end, 'idea', p_idea, v_handler);
  end if;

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

-- Nytt event and Redigera (brief 5.15 point 5, plan Q1-2, Q1-3, Q1-7, Q2-1 to Q2-4, Q2-8, Q2-9, Q2-11).
-- p_event null creates an event, otherwise the event is edited (only before it starts and while not cancelled;
-- its idea cannot change). p_data: idea, title, title_en, description, description_en, place, starts_at, ends_at.
-- Creating from an Antagen idea sets it to Planerad (logged, digest). Creating from an idea queues one invite per
-- follower who is an active youth account with notification consent and invites switched on.
-- Editing the start, the end or the place emails the people who answered Ja (plan Q5), after p_change_delay
-- minutes so quick edits give one email, but never later than that before the start.
-- Result: {"result": 'ok' | 'invalid' | 'gone' | 'closed' | 'idea_not_ready', "id": event id, "invited": n,
-- "notified": n}.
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
    -- After the retention job deleted the RSVPs and invite links (plan S4-17), the stored counts are used.
    case when e.rsvps_cleared_at is not null then coalesce(e.rsvp_yes_count, 0)
      else (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'yes')::int end,
    case when e.rsvps_cleared_at is not null then coalesce(e.rsvp_no_count, 0)
      else (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'no')::int end,
    case when e.rsvps_cleared_at is not null then coalesce(e.invited_count, 0)
      else (select count(*) from public.invite_tokens t where t.event_id = e.id)::int end,
    case when e.rsvps_cleared_at is not null then coalesce(e.no_answer_count, 0) else (
      select count(*) from public.invite_tokens t
      where t.event_id = e.id
        and not exists (select 1 from public.rsvps r where r.event_id = e.id and r.user_id = t.user_id)
    )::int end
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
-- Data retention (brief section 9, plan section S). Server code (secret key) and pg_cron only.
-- Every cleanup has a dry run that reports what it would do and changes nothing.
-- ---------------------------------------------------------------------------

-- When an account was last active (plan S4-10): the latest of the last sign-in (Supabase and the app's own
-- record) and the account's creation. A session lasts at most 90 days, so anyone using the app signed in recently.
create or replace function public.account_last_activity(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at)
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = p_user;
$$;

-- Staff profiles are never deleted by mistake (plan S3-3): not by the app, a job, the dashboard or SQL.
-- Staff leave by being deactivated. To delete one on purpose, run in one transaction:
--   set local hmo.allow_staff_delete = 'on'; delete from auth.users where id = '<id>';
create or replace function public.guard_staff_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role in ('moderator', 'admin') and coalesce(current_setting('hmo.allow_staff_delete', true), '') <> 'on' then
    raise exception 'staff_delete_blocked' using errcode = '42501',
      hint = 'Staff accounts are deactivated, not deleted. See README, "Data retention (phase 12)".';
  end if;
  return old;
end;
$$;

drop trigger if exists profiles_guard_staff_delete on public.profiles;
create trigger profiles_guard_staff_delete
  before delete on public.profiles
  for each row execute function public.guard_staff_delete();

-- The one safe path for deleting a youth account (brief 5.6, plan S3), used by "Radera konto", the consent screen
-- and the nightly job. Refuses, and changes nothing, unless the account is clearly a youth account: a profile with
-- role youth, no staff name, no two-step factor and never invited (invites are for staff only).
-- In one transaction it deletes the person's ideas that are still waiting for a moderator (held, never public,
-- plan S1) and then the auth user. The cascades delete the profile, notification settings, RSVPs, invite links,
-- followed ideas, the posting log and waiting emails; votes, other ideas, answers and reports stay, unlinked.
-- p_dry_run (the default) only reports what would happen. Returns counts only, never ids or addresses.
create or replace function public.delete_youth_account(p_user uuid, p_dry_run boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_name text;
  v_invited timestamptz;
  v_factors int;
  v_report jsonb;
begin
  if p_user is null then
    return jsonb_build_object('result', 'not_found');
  end if;
  if not p_dry_run then
    -- Holds the row until the end, so the role cannot change between the check and the delete.
    perform 1 from public.profiles where id = p_user for update;
  end if;
  select p.role, p.display_name into v_role, v_name from public.profiles p where p.id = p_user;
  if not found or not exists (select 1 from auth.users u where u.id = p_user) then
    return jsonb_build_object('result', 'not_found');
  end if;
  select u.invited_at into v_invited from auth.users u where u.id = p_user;
  select count(*) into v_factors from auth.mfa_factors f where f.user_id = p_user;
  if v_role is distinct from 'youth' or v_name is not null or v_invited is not null or v_factors > 0 then
    return jsonb_build_object('result', 'refused');
  end if;

  v_report := jsonb_build_object(
    'result', case when p_dry_run then 'would_delete' else 'deleted' end,
    'held_ideas_deleted', (select count(*) from public.ideas i where i.author_id = p_user and i.visibility = 'held'),
    'ideas_unlinked', (select count(*) from public.ideas i where i.author_id = p_user and i.visibility <> 'held'),
    'votes_unlinked', (select count(*) from public.votes v where v.user_id = p_user),
    'answers_unlinked', (select count(*) from public.answers a where a.user_id = p_user),
    'reports_unlinked', (select count(*) from public.reports r where r.user_id = p_user),
    'rsvps_deleted', (select count(*) from public.rsvps r where r.user_id = p_user),
    'invite_links_deleted', (select count(*) from public.invite_tokens t where t.user_id = p_user),
    'emails_deleted', (select count(*) from public.email_outbox o where o.user_id = p_user),
    'followed_ideas_deleted', (select count(*) from public.idea_followers f where f.user_id = p_user)
  );
  if p_dry_run then
    return v_report;
  end if;

  delete from public.ideas where author_id = p_user and visibility = 'held';
  delete from auth.users where id = p_user;
  return v_report;
end;
$$;

-- The nightly retention job (brief section 9, plan S1 to S4). Scheduled in cron.sql with the values from
-- src/config/app.ts (retention). p_dry_run (the default) only counts. p_now is the moment to count from; it can
-- never be later than the real time. The checks pass a moment in 1999, so no real row is ever old enough to match.
-- Accounts are deleted through delete_youth_account, at most p_max_accounts per kind per run.
-- Returns one JSON object with counts only; a real run also stores it in retention_runs.
create or replace function public.run_retention(
  p_dry_run boolean default true,
  p_unfinished_hours int default 24,
  p_inactive_months int default 12,
  p_notice_days int default 14,
  p_rsvp_days int default 90,
  p_outbox_days int default 30,
  p_modlog_text_days int default 30,
  p_modlog_months int default 12,
  p_rate_limit_hours int default 1,
  p_post_log_days int default 7,
  p_report_months int default 12,
  p_answer_months int default 12,
  p_removed_idea_months int default 12,
  p_merge_undo_days int default 7,
  p_max_accounts int default 50,
  p_runs_months int default 12,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_report jsonb := '{}'::jsonb;
  v_ids uuid[];
  -- Accounts this run deletes (or would delete). Their rows go by cascade, so later steps leave them out of the
  -- counts and the dry run reports exactly what the real run does.
  v_gone uuid[] := '{}';
  v_events uuid[];
  v_all int;
  v_done int;
  v_n int;
  v_one jsonb;
  v_held int;
  v_id uuid;
  v_unfinished_before timestamptz;
  v_inactive_before timestamptz;
  v_notice_before timestamptz;
  v_rsvp_before timestamptz;
begin
  if p_now is null or p_now > now() + interval '1 minute' then
    raise exception 'p_now must not be later than now' using errcode = '22023';
  end if;
  if least(p_unfinished_hours, p_inactive_months, p_notice_days, p_rsvp_days, p_outbox_days, p_modlog_text_days,
           p_modlog_months, p_rate_limit_hours, p_post_log_days, p_report_months, p_answer_months,
           p_removed_idea_months, p_merge_undo_days, p_runs_months) is null
     or least(p_unfinished_hours, p_inactive_months, p_notice_days, p_rsvp_days, p_outbox_days, p_modlog_text_days,
              p_modlog_months, p_rate_limit_hours, p_post_log_days, p_report_months, p_answer_months,
              p_removed_idea_months, p_merge_undo_days, p_runs_months) < 1
     or p_max_accounts is null or p_max_accounts < 0
     or p_notice_days * 2 > p_inactive_months * 28 then
    raise exception 'invalid retention settings' using errcode = '22023';
  end if;
  if not p_dry_run then
    -- One real run at a time.
    perform pg_advisory_xact_lock(hashtextextended('run_retention', 0));
  end if;

  v_unfinished_before := p_now - make_interval(hours => p_unfinished_hours);
  v_inactive_before := p_now - make_interval(months => p_inactive_months);
  v_notice_before := v_inactive_before + make_interval(days => p_notice_days);
  v_rsvp_before := p_now - make_interval(days => p_rsvp_days);
  v_held := 0;

  -- 1. Accounts that never finished sign-in (no consent), inactive for p_unfinished_hours (plan S1, S4-16).
  select count(*), (array_agg(c.id order by c.created_at, c.id))[1:p_max_accounts]
  into v_all, v_ids
  from (
    select p.id, p.created_at
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'youth' and not p.is_seed and p.privacy_consent_at is null and p.display_name is null and u.invited_at is null
      and not exists (select 1 from auth.mfa_factors f where f.user_id = p.id)
      and greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) < v_unfinished_before
  ) c;
  v_done := 0;
  foreach v_id in array coalesce(v_ids, '{}') loop
    v_one := public.delete_youth_account(v_id, p_dry_run);
    if v_one ->> 'result' in ('deleted', 'would_delete') then
      v_done := v_done + 1;
      v_gone := v_gone || v_id;
      v_held := v_held + (v_one ->> 'held_ideas_deleted')::int;
    end if;
  end loop;
  v_report := v_report || jsonb_build_object('unfinished_accounts', v_done, 'unfinished_waiting', v_all - v_done);

  -- 2. Inactive accounts (brief 9, plan S4-10 to S4-15).
  -- 2a. A waiting notice for someone who signed in again is cancelled.
  if p_dry_run then
    select count(*) into v_n from public.email_outbox o
    where o.kind = 'inactivity_notice' and o.status = 'queued' and o.created_at <= p_now
      and public.account_last_activity(o.user_id) > o.created_at;
  else
    update public.email_outbox o set status = 'cancelled', last_error = 'active again', send_after = p_now
    where o.kind = 'inactivity_notice' and o.status = 'queued' and o.created_at <= p_now
      and public.account_last_activity(o.user_id) > o.created_at;
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('notices_cancelled', v_n);

  -- 2b. Deleted: inactive p_inactive_months, and the notice went out (sent, or failed after every retry) at least
  -- p_notice_days ago. Without a notice that went out, nothing is deleted (plan S4-12).
  select count(*), (array_agg(c.id order by c.last_activity, c.id))[1:p_max_accounts]
  into v_all, v_ids
  from (
    select p.id, greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) as last_activity
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'youth' and not p.is_seed and p.privacy_consent_at is not null and p.display_name is null and u.invited_at is null
      and not exists (select 1 from auth.mfa_factors f where f.user_id = p.id)
  ) c
  where c.last_activity < v_inactive_before
    and exists (
      select 1 from public.email_outbox o
      where o.user_id = c.id and o.kind = 'inactivity_notice' and o.status in ('sent', 'failed')
        and o.created_at > c.last_activity
        and coalesce(o.sent_at, o.created_at) <= p_now - make_interval(days => p_notice_days)
    );
  v_done := 0;
  foreach v_id in array coalesce(v_ids, '{}') loop
    v_one := public.delete_youth_account(v_id, p_dry_run);
    if v_one ->> 'result' in ('deleted', 'would_delete') then
      v_done := v_done + 1;
      v_gone := v_gone || v_id;
      v_held := v_held + (v_one ->> 'held_ideas_deleted')::int;
    end if;
  end loop;
  v_report := v_report || jsonb_build_object('inactive_accounts', v_done, 'inactive_waiting', v_all - v_done);

  -- 2c. Notices: inactive p_inactive_months minus p_notice_days and no notice yet for this inactive period.
  select count(*), (array_agg(c.id order by c.last_activity, c.id))[1:p_max_accounts]
  into v_all, v_ids
  from (
    select p.id, greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) as last_activity
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'youth' and not p.is_seed and p.privacy_consent_at is not null and p.display_name is null and u.invited_at is null
      and not exists (select 1 from auth.mfa_factors f where f.user_id = p.id)
  ) c
  where c.last_activity < v_notice_before
    and not exists (
      select 1 from public.email_outbox o
      where o.user_id = c.id and o.kind = 'inactivity_notice' and o.status in ('queued', 'sent', 'failed')
        and o.created_at > c.last_activity
    );
  v_n := coalesce(cardinality(v_ids), 0);
  if not p_dry_run and v_n > 0 then
    insert into public.email_outbox (user_id, kind, payload, send_after, created_at)
    select x, 'inactivity_notice', '{}'::jsonb, p_now, p_now from unnest(v_ids) x;
    update public.profiles set inactivity_notice_sent_at = p_now where id = any (v_ids);
  end if;
  v_report := v_report || jsonb_build_object('notices_queued', v_n, 'notices_waiting', v_all - v_n);
  v_report := v_report || jsonb_build_object('held_ideas_deleted', v_held);

  -- 3. RSVPs and invite links, 90 days after the event (brief 9, plan S4-17, S4-18). The counts stay on the event.
  select coalesce(array_agg(e.id), '{}') into v_events
  from public.events e
  where e.rsvps_cleared_at is null
    and (coalesce(e.ends_at, e.starts_at) < v_rsvp_before or e.cancelled_at < v_rsvp_before);
  select count(*) into v_n from public.rsvps r where r.event_id = any (v_events) and not r.user_id = any (v_gone);
  v_report := v_report || jsonb_build_object('events_closed', cardinality(v_events), 'rsvps_deleted', v_n);
  select count(*) into v_n from public.invite_tokens t where t.event_id = any (v_events) and not t.user_id = any (v_gone);
  v_report := v_report || jsonb_build_object('invite_links_deleted', v_n);
  if not p_dry_run and cardinality(v_events) > 0 then
    update public.events e set
      rsvp_yes_count = (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'yes'),
      rsvp_no_count = (select count(*) from public.rsvps r where r.event_id = e.id and r.answer = 'no'),
      invited_count = (select count(*) from public.invite_tokens t where t.event_id = e.id),
      no_answer_count = (
        select count(*) from public.invite_tokens t
        where t.event_id = e.id
          and not exists (select 1 from public.rsvps r where r.event_id = e.id and r.user_id = t.user_id)
      ),
      rsvps_cleared_at = p_now
    where e.id = any (v_events);
    delete from public.rsvps where event_id = any (v_events);
    delete from public.invite_tokens where event_id = any (v_events);
  end if;

  -- 4. Poll answers, p_answer_months after the poll closed: unlinked from the person; hidden text answers lose
  -- their text and note (plan S1). Results and counts stay.
  if p_dry_run then
    select count(*) into v_n
    from public.answers a join public.posts p on p.id = a.post_id
    where p.closes_at < p_now - make_interval(months => p_answer_months)
      and ((a.user_id is not null and not a.user_id = any (v_gone))
           or (a.hidden_at is not null and (a.text_answer is not null or a.hidden_note is not null)));
  else
    update public.answers a set
      user_id = null,
      text_answer = case when a.hidden_at is not null then null else a.text_answer end,
      hidden_note = case when a.hidden_at is not null then null else a.hidden_note end
    from public.posts p
    where p.id = a.post_id and p.closes_at < p_now - make_interval(months => p_answer_months)
      and ((a.user_id is not null and not a.user_id = any (v_gone))
           or (a.hidden_at is not null and (a.text_answer is not null or a.hidden_note is not null)));
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('answers_unlinked', v_n);

  -- 5. Handled reports, p_report_months after they were handled. Open reports are never touched.
  if p_dry_run then
    select count(*) into v_n from public.reports
    where resolved_at < p_now - make_interval(months => p_report_months);
  else
    delete from public.reports where resolved_at < p_now - make_interval(months => p_report_months);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('reports_deleted', v_n);

  -- 6. Ideas removed by a moderator, p_removed_idea_months after the removal (updated_at: nothing changes a
  -- removed idea afterwards, so it is never earlier than the removal). Kept when the idea is in a past top 5,
  -- has an event or is part of a merge, so history and merges never break. Example content is never touched.
  if p_dry_run then
    select count(*) into v_n from public.ideas i
    where i.visibility = 'removed' and not i.is_seed and i.merged_into is null
      and i.updated_at < p_now - make_interval(months => p_removed_idea_months)
      and not exists (select 1 from public.cycle_entries c where c.idea_id = i.id)
      and not exists (select 1 from public.events e where e.idea_id = i.id)
      and not exists (select 1 from public.ideas m where m.merged_into = i.id)
      and not exists (select 1 from public.merge_members mm where mm.idea_id = i.id or mm.previous_merged_into = i.id)
      and not exists (select 1 from public.merge_suggestions ms where ms.main_idea_id = i.id or i.id = any (ms.idea_ids));
  else
    delete from public.ideas i
    where i.visibility = 'removed' and not i.is_seed and i.merged_into is null
      and i.updated_at < p_now - make_interval(months => p_removed_idea_months)
      and not exists (select 1 from public.cycle_entries c where c.idea_id = i.id)
      and not exists (select 1 from public.events e where e.idea_id = i.id)
      and not exists (select 1 from public.ideas m where m.merged_into = i.id)
      and not exists (select 1 from public.merge_members mm where mm.idea_id = i.id or mm.previous_merged_into = i.id)
      and not exists (select 1 from public.merge_suggestions ms where ms.main_idea_id = i.id or i.id = any (ms.idea_ids));
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('removed_ideas_deleted', v_n);

  -- 7. Undo records of merges, after the undo window plus one day. merge_members holds no people and stays.
  if p_dry_run then
    select count(*) into v_n from public.merge_followers mf
    join public.merge_suggestions ms on ms.id = mf.merge_id
    where ms.decided_at < p_now - make_interval(days => p_merge_undo_days + 1) and not mf.user_id = any (v_gone);
  else
    delete from public.merge_followers mf
    using public.merge_suggestions ms
    where ms.id = mf.merge_id and ms.decided_at < p_now - make_interval(days => p_merge_undo_days + 1);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('merge_followers_deleted', v_n);

  -- 8. Email outbox: sent rows p_outbox_days after sending, cancelled and failed rows p_outbox_days after the last
  -- try or the cancellation (send_after). Waiting emails are never touched.
  if p_dry_run then
    select count(*) into v_n from public.email_outbox o
    where ((o.status = 'sent' and o.sent_at < p_now - make_interval(days => p_outbox_days))
       or (o.status in ('cancelled', 'failed') and greatest(o.created_at, o.send_after) < p_now - make_interval(days => p_outbox_days)))
      and not o.user_id = any (v_gone);
  else
    delete from public.email_outbox o
    where (o.status = 'sent' and o.sent_at < p_now - make_interval(days => p_outbox_days))
       or (o.status in ('cancelled', 'failed') and greatest(o.created_at, o.send_after) < p_now - make_interval(days => p_outbox_days));
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('emails_deleted', v_n);

  -- 9. Moderation log (brief 9, the same rules as purge_moderation_log from phase 6).
  if p_dry_run then
    select count(*) into v_n from public.moderation_log
    where before_text is not null and created_at < p_now - make_interval(days => p_modlog_text_days)
      and created_at >= p_now - make_interval(months => p_modlog_months);
  else
    update public.moderation_log set before_text = null
    where before_text is not null and created_at < p_now - make_interval(days => p_modlog_text_days)
      and created_at >= p_now - make_interval(months => p_modlog_months);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('log_texts_cleared', v_n);
  if p_dry_run then
    select count(*) into v_n from public.moderation_log where created_at < p_now - make_interval(months => p_modlog_months);
  else
    delete from public.moderation_log where created_at < p_now - make_interval(months => p_modlog_months);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('log_rows_deleted', v_n);

  -- 10. Rate limit rows (every limit uses a 1 hour window) and the posting log (the weekly limit looks 7 days back).
  if p_dry_run then
    select count(*) into v_n from public.rate_limit_events where created_at < p_now - make_interval(hours => p_rate_limit_hours);
  else
    delete from public.rate_limit_events where created_at < p_now - make_interval(hours => p_rate_limit_hours);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('rate_limit_rows_deleted', v_n);
  if p_dry_run then
    select count(*) into v_n from public.idea_post_log
    where created_at < p_now - make_interval(days => p_post_log_days) and not user_id = any (v_gone);
  else
    delete from public.idea_post_log where created_at < p_now - make_interval(days => p_post_log_days);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('post_log_rows_deleted', v_n);

  -- 11. Earlier run reports.
  if p_dry_run then
    select count(*) into v_n from public.retention_runs where ran_at < p_now - make_interval(months => p_runs_months);
  else
    delete from public.retention_runs where ran_at < p_now - make_interval(months => p_runs_months);
    get diagnostics v_n = row_count;
  end if;
  v_report := v_report || jsonb_build_object('run_reports_deleted', v_n);

  v_report := v_report || jsonb_build_object('dry_run', p_dry_run, 'at', p_now);
  if not p_dry_run then
    insert into public.retention_runs (ran_at, report) values (p_now, v_report);
  end if;
  return v_report;
end;
$$;

-- The inactivity notice (plan S4-11 to S4-14), read by the outbox sender when it sends. Returns one row while the
-- account is still a youth account with consent and has not been active since the notice was queued; otherwise
-- nothing (the notice is then cancelled). delete_after is never earlier than p_notice_days from now.
create or replace function public.inactivity_notice_email(
  p_user uuid,
  p_queued_at timestamptz,
  p_inactive_months int,
  p_notice_days int
)
returns table (delete_after timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) + make_interval(months => p_inactive_months),
    now() + make_interval(days => p_notice_days)
  )
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = p_user and p.role = 'youth' and p.privacy_consent_at is not null
    and greatest(p.last_active_at, u.last_sign_in_at, u.created_at, p.created_at) <= p_queued_at;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- Enabled on every table. Only profiles and notification_prefs have a policy (read own row).
-- Everything else is reached through the views above or through server code with the secret key.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.posts enable row level security;
alter table public.ideas enable row level security;
alter table public.votes enable row level security;
alter table public.reports enable row level security;
alter table public.merge_suggestions enable row level security;
alter table public.merge_members enable row level security;
alter table public.merge_followers enable row level security;
alter table public.idea_followers enable row level security;
alter table public.cycles enable row level security;
alter table public.cycle_entries enable row level security;
alter table public.answers enable row level security;
alter table public.events enable row level security;
alter table public.rsvps enable row level security;
alter table public.invite_tokens enable row level security;
alter table public.email_outbox enable row level security;
alter table public.moderation_log enable row level security;
alter table public.rate_limit_events enable row level security;
alter table public.idea_post_log enable row level security;
alter table public.retention_runs enable row level security;

create policy "read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "read own notification prefs" on public.notification_prefs
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated, public;

grant select on public.public_ideas, public.public_posts, public.public_events, public.public_poll_results
  to anon, authenticated;
grant select on public.my_ideas, public.my_votes, public.my_answers, public.my_rsvps to authenticated;
-- Signed out, auth.uid() is empty and my_votes returns nothing, so it is read in the same round for everyone.
grant select on public.my_votes to anon;
grant select on public.profiles, public.notification_prefs to authenticated;

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
