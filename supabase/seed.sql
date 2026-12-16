-- Hear Me Out (Bromma): SEED DATA for development and demos.
-- Content comes from the design file (Version A). Every row is marked is_seed = true,
-- and the app labels it "Exempelinnehåll" in every build. Remove it before launch with remove-sample-content.sql.
-- Run after schema.sql (or after the update files up to phase-8.sql). Do not run in production.
--
-- Votes and answers are inserted without a user (user_id null), the same way votes from deleted
-- accounts are stored. They count, once each, without fake accounts.
-- All dates are relative to the moment you run this file, so the content always looks current.

begin;

-- Clear earlier seed rows (keeps anything real).
delete from public.events where is_seed;
delete from public.ideas where is_seed;
delete from public.posts where is_seed;

-- Helper: a time today in Stockholm, plus a number of days.
create or replace function pg_temp.sthlm(p_days int, p_time time)
returns timestamptz
language sql
as $$
  select ((date_trunc('day', now() at time zone 'Europe/Stockholm') + make_interval(days => p_days) + p_time)
    at time zone 'Europe/Stockholm');
$$;

-- ---------------------------------------------------------------------------
-- Council question and polls (design objects T.q and QS)
-- ---------------------------------------------------------------------------
-- Every sample post has all its English texts, so the English app shows them in English (plan O4-5).
insert into public.posts (id, kind, source, title, title_en, answer_type, options, scale_low, scale_low_en, scale_high,
  scale_high_en, what_next, what_next_en, est_seconds, opens_at, closes_at, status, is_seed) values
  ('00000000-0000-4000-a000-000000000001', 'council_question', 'council',
   'Vad saknas i Bromma på helgerna?', 'What is missing in Bromma at weekends?',
   null, null, null, null, null, null, null, null, null,
   now() - interval '4 days', pg_temp.sthlm(3, '23:59'), 'published', true),
  ('00000000-0000-4000-a000-000000000011', 'poll', 'kom',
   'Var känner du dig otrygg i Bromma på kvällen?', 'Where do you feel unsafe in Bromma in the evening?', 'choice',
   '[{"sv": "Brommaplan", "en": "Brommaplan"}, {"sv": "Vid busshållplatser", "en": "At bus stops"},
     {"sv": "I parker", "en": "In parks"}, {"sv": "På vägen hem från skolan", "en": "On the way home from school"},
     {"sv": "Ingenstans", "en": "Nowhere"}]'::jsonb,
   null, null, null, null,
   'Svaren används när stadsdelen planerar ny belysning 2027.',
   'The answers are used when the district plans new street lighting in 2027.', 30,
   now() - interval '9 days', pg_temp.sthlm(5, '23:59'), 'published', true),
  ('00000000-0000-4000-a000-000000000012', 'poll', 'fg',
   'Vilka kvällar vill du att fritidsgården har öppet längre?', 'Which evenings should the youth centre stay open later?', 'choice',
   '[{"sv": "Vardagar", "en": "Weekdays"}, {"sv": "Fredagar", "en": "Fridays"},
     {"sv": "Lördagar", "en": "Saturdays"}, {"sv": "Söndagar", "en": "Sundays"}]'::jsonb,
   null, null, null, null,
   'Personalen bestämmer nya öppettider i januari.', 'The staff decide the new opening hours in January.', 15,
   now() - interval '11 days', pg_temp.sthlm(3, '23:59'), 'published', true),
  ('00000000-0000-4000-a000-000000000013', 'poll', 'pol',
   'Hur viktigt är det för dig med fler gratis aktiviteter på helger?', 'How important are more free activities at weekends to you?',
   'scale', null, 'Inte viktigt', 'Not important', 'Jätteviktigt', 'Very important',
   'Svaren tas med till stadsdelsnämndens möte i februari.', 'The answers are taken to the district committee meeting in February.', 10,
   now() - interval '6 days', pg_temp.sthlm(8, '23:59'), 'published', true),
  ('00000000-0000-4000-a000-000000000014', 'poll', 'kom',
   'Vad skulle få dig att testa en aktivitet du aldrig gjort förut?', 'What would make you try an activity you have never done before?',
   'text', null, null, null, null, null,
   'Vi läser alla svar och sammanfattar dem på ungdomsrådets nästa möte.',
   'We read every answer and sum them up at the next youth council meeting.', 60,
   now() - interval '4 days', pg_temp.sthlm(10, '23:59'), 'published', true),
  ('00000000-0000-4000-a000-000000000015', 'poll', 'fg',
   'Gamingturnering eller filmkväll i december?', 'Gaming tournament or film night in December?', 'choice',
   '[{"sv": "Gamingturnering", "en": "Gaming tournament"}, {"sv": "Filmkväll", "en": "Film night"}]'::jsonb,
   null, null, null, null,
   'Det blev gamingturnering, fredag 11 december på Mariehäll.', 'It is a gaming tournament, Friday 11 December at Mariehäll.', 10,
   now() - interval '20 days', now() - interval '2 days', 'closed', true);

-- Info post (phase 8): pinned at the top of Frågor until it expires.
insert into public.posts (id, kind, source, title, title_en, body, body_en, opens_at, closes_at, status, is_seed) values
  ('00000000-0000-4000-a000-000000000021', 'info', 'fg',
   'Fritidsgården har julstängt 24 till 26 december', 'The youth centre is closed 24 to 26 December',
   'Vi öppnar igen fredag 27 december klockan 15. God jul!', 'We open again on Friday 27 December at 3 pm. Merry Christmas!',
   now() - interval '1 day', pg_temp.sthlm(12, '23:59'), 'published', true);

-- Poll answers (aggregated counts from the design, inserted as unlinked rows).
insert into public.answers (post_id, choice_index, created_at)
select p.post_id, p.choice_index, now() - (g * interval '37 minutes')
from (values
  ('00000000-0000-4000-a000-000000000011'::uuid, 0, 42), ('00000000-0000-4000-a000-000000000011'::uuid, 1, 61),
  ('00000000-0000-4000-a000-000000000011'::uuid, 2, 37), ('00000000-0000-4000-a000-000000000011'::uuid, 3, 28),
  ('00000000-0000-4000-a000-000000000011'::uuid, 4, 19),
  ('00000000-0000-4000-a000-000000000012'::uuid, 0, 33), ('00000000-0000-4000-a000-000000000012'::uuid, 1, 71),
  ('00000000-0000-4000-a000-000000000012'::uuid, 2, 24), ('00000000-0000-4000-a000-000000000012'::uuid, 3, 46),
  ('00000000-0000-4000-a000-000000000015'::uuid, 0, 63), ('00000000-0000-4000-a000-000000000015'::uuid, 1, 36)
) as p(post_id, choice_index, n)
cross join lateral generate_series(1, p.n) as g;

insert into public.answers (post_id, scale_value, created_at)
select '00000000-0000-4000-a000-000000000013'::uuid, s.v, now() - (g * interval '41 minutes')
from (values (1, 4), (2, 9), (3, 21), (4, 38), (5, 52)) as s(v, n)
cross join lateral generate_series(1, s.n) as g;

-- ---------------------------------------------------------------------------
-- Ideas (design objects IDEAS, EXTRA and WINS)
-- ---------------------------------------------------------------------------
insert into public.ideas (id, title, description, category, place, status, status_reason, council_reply, council_reply_at, outcome, status_changed_at, reviewed_at, created_at, published_at, is_seed) values
  ('00000000-0000-4000-b000-000000000001', 'Senare bussar hem från Brommaplan på helger',
   'Sista bussen går för tidigt på fredagar och lördagar. Många går hem i mörkret eller får inte gå ut alls.',
   'transport', 'brommaplan', 'new', null, null, null, null, null, now() - interval '31 days', now() - interval '32 days', now() - interval '32 days', true),
  ('00000000-0000-4000-b000-000000000002', 'Gratis drop-in i sporthallen på fredagar',
   'Öppen hall utan att man måste vara med i en klubb. Basket, innebandy eller fotboll, bara kom.',
   'sport', 'sporthallen', 'new', null, null, null, null, null, now() - interval '28 days', now() - interval '29 days', now() - interval '29 days', true),
  ('00000000-0000-4000-b000-000000000003', 'Öppna fritidsgården på söndagar',
   'Det finns inget att göra i Bromma på söndagar. Fritidsgården kunde vara öppen 14 till 18.',
   'social', 'mariehall', 'sent_to_council', null,
   'Vi gillar den här! Vi kollar med personalen på Mariehäll om helgpass funkar. Vi bestämmer på mötet den 3 december.',
   now() - interval '5 days', null, now() - interval '12 days', now() - interval '31 days', now() - interval '32 days', now() - interval '32 days', true),
  ('00000000-0000-4000-b000-000000000004', 'Gratis gymtider för 13 till 17 år',
   'Gymmen kostar för mycket och många släpper inte in under 16. Några fasta tider i veckan skulle räcka.',
   'sport', 'sporthallen', 'new', null, null, null, null, null, now() - interval '40 days', now() - interval '41 days', now() - interval '41 days', true),
  ('00000000-0000-4000-b000-000000000005', 'Läsrum öppet senare innan prov',
   'Det är svårt att plugga hemma. Ett lugnt rum som är öppet till 21 under provveckor.',
   'skola', 'islandstorget', 'new', null, null, null, null, null, now() - interval '24 days', now() - interval '25 days', now() - interval '25 days', true),
  ('00000000-0000-4000-b000-000000000006', 'Utomhusbio i parken',
   'En stor skärm i parken en kväll i augusti. Ta med filt.',
   'kultur', 'parken', 'new', null, null, null, null, null, now() - interval '22 days', now() - interval '23 days', now() - interval '23 days', true),
  ('00000000-0000-4000-b000-000000000007', 'En graffitivägg där man får måla',
   'En laglig vägg så man kan öva utan att få problem.',
   'kultur', 'parken', 'new', null, null, null, null, null, null, now() - interval '19 days', now() - interval '19 days', true),
  ('00000000-0000-4000-b000-000000000008', 'Wifi i parken vid Brommaplan',
   'Gratis wifi där man hänger efter skolan.',
   'tech', 'brommaplan', 'not_now',
   'Staden kan inte ha wifi i parker just nu på grund av kostnad och säkerhetsregler. Vi har bett om snabbare wifi på Mariehäll i stället.',
   null, null, null, now() - interval '20 days', now() - interval '100 days', now() - interval '103 days', now() - interval '103 days', true),
  ('00000000-0000-4000-b000-000000000009', 'Gokartdag', null,
   'sport', null, 'done', null, null, null, '82 röstade. 40 platser, fulla på två dagar.',
   pg_temp.sthlm(-240, '12:00'), now() - interval '300 days', now() - interval '300 days', now() - interval '300 days', true),
  ('00000000-0000-4000-b000-000000000010', 'Bowlingkväll varannan fredag', null,
   'sport', 'brommaplan', 'done', null, null, null, 'På Brommaplan, gratis för 13 till 17 år.',
   pg_temp.sthlm(-95, '12:00'), now() - interval '160 days', now() - interval '160 days', now() - interval '160 days', true),
  ('00000000-0000-4000-b000-000000000011', 'Mobilladdare i fritidsgårdens café', null,
   'tech', 'mariehall', 'done', null, null, null, 'Sex laddare vid sofforna på Mariehäll.',
   pg_temp.sthlm(-60, '12:00'), now() - interval '120 days', now() - interval '120 days', now() - interval '120 days', true),
  ('00000000-0000-4000-b000-000000000012', 'Gamingturnering på fritidsgården', null,
   'tech', 'mariehall', 'planned', null, null, null, null,
   now() - interval '3 days', now() - interval '45 days', now() - interval '45 days', now() - interval '45 days', true);

-- Votes from the design (vote counts), inserted as unlinked rows spread over the last weeks.
insert into public.votes (idea_id, created_at)
select v.idea_id, now() - ((g * 7) % (24 * 28) || ' hours')::interval
from (values
  ('00000000-0000-4000-b000-000000000001'::uuid, 150),
  ('00000000-0000-4000-b000-000000000002'::uuid, 105),
  ('00000000-0000-4000-b000-000000000003'::uuid, 215),
  ('00000000-0000-4000-b000-000000000004'::uuid, 64),
  ('00000000-0000-4000-b000-000000000005'::uuid, 41),
  ('00000000-0000-4000-b000-000000000006'::uuid, 36),
  ('00000000-0000-4000-b000-000000000007'::uuid, 18),
  ('00000000-0000-4000-b000-000000000008'::uuid, 47),
  ('00000000-0000-4000-b000-000000000009'::uuid, 82)
) as v(idea_id, n)
cross join lateral generate_series(1, v.n) as g;

-- Ideas answering the council question are linked to it (none in the design yet).

-- ---------------------------------------------------------------------------
-- Events (design object EVENTS)
-- ---------------------------------------------------------------------------
insert into public.events (title, description, place, starts_at, idea_id, is_seed) values
  ('Ungdomsrådets möte', 'Öppet för besök. Söndagsöppet är på agendan.', 'Islandstorget', pg_temp.sthlm(3, '17:00'), null, true),
  ('Bowlingkväll', null, 'Brommaplan', pg_temp.sthlm(4, '18:00'), '00000000-0000-4000-b000-000000000010', true),
  ('Gamingturnering', null, 'Mariehälls fritidsgård', pg_temp.sthlm(11, '17:00'), '00000000-0000-4000-b000-000000000012', true);

commit;
