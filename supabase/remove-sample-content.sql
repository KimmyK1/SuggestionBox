-- Hear Me Out (Bromma): remove the sample content (the rows from seed.sql and demo-content.sql, marked is_seed = true,
-- and the sample accounts demo-01@example.invalid and on). Run once in the SQL editor before real users arrive.
-- Sample ideas never count in the monthly top 5 or in Statistik, and sample accounts never get an email (phase 15),
-- but the sample content still shows in the app with the "Exempelinnehåll" label until it is removed.
--
-- Only sample rows are deleted. Their votes, answers, followers, reports and event answers go with them (cascade).
-- Real rows that point at a sample row keep existing: a real idea posted from a sample question just loses
-- that link, and a real vote or event answer on sample content goes with it. Safe to run again: a second run
-- finds nothing.
--
-- To see what it would delete first, run only the select below.

select
  (select count(*) from public.ideas where is_seed) as sample_ideas,
  (select count(*) from public.posts where is_seed) as sample_posts,
  (select count(*) from public.events where is_seed) as sample_events,
  (select count(*) from public.profiles where is_seed) as sample_accounts;

begin;
delete from public.events where is_seed;
delete from public.ideas where is_seed;
delete from public.posts where is_seed;
-- The sample accounts (their profile and event answers go with them).
delete from auth.users
where id in (select p.id from public.profiles p where p.is_seed)
   or email like 'demo-%@example.invalid';
commit;

-- Afterwards all four counts are 0.
select
  (select count(*) from public.ideas where is_seed) as sample_ideas,
  (select count(*) from public.posts where is_seed) as sample_posts,
  (select count(*) from public.events where is_seed) as sample_events,
  (select count(*) from public.profiles where is_seed) as sample_accounts;
