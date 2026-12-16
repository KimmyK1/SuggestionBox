-- Hear Me Out (Bromma): remove the sample content (the rows from seed.sql, marked is_seed = true).
-- Run once in the SQL editor before real users arrive, and before the first of the month after launch:
-- sample ideas take part in the monthly top 5 like any other idea.
--
-- Only sample rows are deleted. Their votes, answers, followers, reports and RSVPs go with them (cascade).
-- Real rows that point at a sample row keep existing: a real idea posted from a sample question just loses
-- that link. Safe to run again: a second run finds nothing.
--
-- To see what it would delete first, run only the select below.

select
  (select count(*) from public.ideas where is_seed) as sample_ideas,
  (select count(*) from public.posts where is_seed) as sample_posts,
  (select count(*) from public.events where is_seed) as sample_events;

begin;
delete from public.events where is_seed;
delete from public.ideas where is_seed;
delete from public.posts where is_seed;
commit;

-- Afterwards all three counts are 0.
select
  (select count(*) from public.ideas where is_seed) as sample_ideas,
  (select count(*) from public.posts where is_seed) as sample_posts,
  (select count(*) from public.events where is_seed) as sample_events;
