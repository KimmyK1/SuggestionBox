-- Hear Me Out (Bromma): DEMO CONTENT for showing the app (phase 15).
-- Run in the SQL editor after schema.sql (or after the update files up to phase-15.sql). Safe to run again: it first
-- removes every earlier sample row (also the rows from seed.sql) and the sample accounts, then adds everything anew,
-- with dates relative to the moment you run it, so the content always looks current.
--
-- What you get: 14 ideas in every category and every status (two of them merged into a third, three in Blev av with
-- outcome texts, several with a responsible department and a reply), the council question, an info post, open and
-- closed polls of every type (choice, multiple choice, scale, text) with answers so the results show, three upcoming
-- and two past events with Ja and Nej answers.
--
-- Everything is marked as sample content (is_seed) and shows the "Exempelinnehåll" label. Sample ideas never count
-- in the monthly top 5 (they are listed after every real idea and are never eligible) and never in Statistik.
-- The 12 sample accounts (demo-01@example.invalid and on; .invalid addresses can never receive mail) only answer
-- events. They never get an email: the outbox drops any email for a sample account, and the inactivity cleanup
-- leaves them alone. Votes and poll answers are stored without an account, like votes from deleted accounts.
--
-- Remove it all with remove-sample-content.sql.

begin;

-- ---------------------------------------------------------------------------
-- Clear earlier sample content and sample accounts (keeps anything real)
-- ---------------------------------------------------------------------------
delete from public.events where is_seed;
delete from public.ideas where is_seed;
delete from public.posts where is_seed;
delete from auth.users
where id in (select p.id from public.profiles p where p.is_seed)
   or email like 'demo-%@example.invalid';

-- Helper: a time of day in Stockholm, plus a number of days from today.
create or replace function pg_temp.sthlm(p_days int, p_time time)
returns timestamptz
language sql
as $$
  select ((date_trunc('day', now() at time zone 'Europe/Stockholm') + make_interval(days => p_days) + p_time)
    at time zone 'Europe/Stockholm');
$$;

-- ---------------------------------------------------------------------------
-- Sample accounts (only used to answer events)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role, created_at, updated_at)
select
  ('00000000-0000-4000-9000-0000000004' || lpad(g::text, 2, '0'))::uuid,
  'demo-' || lpad(g::text, 2, '0') || '@example.invalid',
  'authenticated', 'authenticated', now() - interval '60 days', now() - interval '60 days'
from generate_series(1, 12) g;

update public.profiles
set is_seed = true
where id in (select ('00000000-0000-4000-9000-0000000004' || lpad(g::text, 2, '0'))::uuid from generate_series(1, 12) g);

-- ---------------------------------------------------------------------------
-- Council question, info post and polls
-- ---------------------------------------------------------------------------
insert into public.posts (id, kind, source, title, title_en, opens_at, closes_at, status, is_seed) values
  ('00000000-0000-4000-9000-000000000100', 'council_question', 'council',
   'Vad saknas i Bromma på helgerna?', 'What is missing in Bromma at weekends?',
   now() - interval '4 days', pg_temp.sthlm(6, '23:59'), 'published', true);

insert into public.posts (id, kind, source, title, title_en, body, body_en, opens_at, closes_at, status, is_seed) values
  ('00000000-0000-4000-9000-000000000101', 'info', 'fg',
   'Fritidsgården har julstängt 24 till 26 december', 'The youth centre is closed 24 to 26 December',
   'Vi öppnar igen fredag 27 december klockan 15. God jul!', 'We open again on Friday 27 December at 3 pm. Merry Christmas!',
   now() - interval '1 day', pg_temp.sthlm(12, '23:59'), 'published', true);

insert into public.posts (id, kind, source, title, title_en, answer_type, options, scale_low, scale_low_en, scale_high,
  scale_high_en, what_next, what_next_en, est_seconds, opens_at, closes_at, status, is_seed) values
  -- Choice, open
  ('00000000-0000-4000-9000-000000000111', 'poll', 'kom',
   'Var känner du dig otrygg i Bromma på kvällen?', 'Where do you feel unsafe in Bromma in the evening?', 'choice',
   '[{"sv": "Brommaplan", "en": "Brommaplan"}, {"sv": "Vid busshållplatser", "en": "At bus stops"},
     {"sv": "I parker", "en": "In parks"}, {"sv": "På vägen hem från skolan", "en": "On the way home from school"},
     {"sv": "Ingenstans", "en": "Nowhere"}]'::jsonb,
   null, null, null, null,
   'Svaren används när stadsdelen planerar ny belysning.', 'The answers are used when the district plans new street lighting.', 20,
   now() - interval '6 days', pg_temp.sthlm(8, '23:59'), 'published', true),
  -- Choice, closed
  ('00000000-0000-4000-9000-000000000112', 'poll', 'fg',
   'Gamingturnering eller filmkväll i januari?', 'Gaming tournament or film night in January?', 'choice',
   '[{"sv": "Gamingturnering", "en": "Gaming tournament"}, {"sv": "Filmkväll", "en": "Film night"}]'::jsonb,
   null, null, null, null,
   'Det blev gamingturnering på Mariehäll.', 'It is a gaming tournament at Mariehäll.', 10,
   now() - interval '24 days', now() - interval '10 days', 'closed', true),
  -- Multiple choice, open
  ('00000000-0000-4000-9000-000000000113', 'poll', 'fg',
   'Vad vill du göra på fritidsgården i vår?', 'What do you want to do at the youth centre this spring?', 'multi',
   '[{"sv": "Måla", "en": "Paint"}, {"sv": "Spela musik", "en": "Play music"}, {"sv": "Laga mat", "en": "Cook"},
     {"sv": "Gaming", "en": "Gaming"}, {"sv": "Brädspel", "en": "Board games"}]'::jsonb,
   null, null, null, null,
   'Personalen planerar vårens schema utifrån svaren.', 'The staff plan the spring schedule from the answers.', 20,
   now() - interval '3 days', pg_temp.sthlm(10, '23:59'), 'published', true),
  -- Multiple choice, closed
  ('00000000-0000-4000-9000-000000000114', 'poll', 'kom',
   'Hur tar du dig till skolan?', 'How do you get to school?', 'multi',
   '[{"sv": "Buss", "en": "Bus"}, {"sv": "Tunnelbana", "en": "Metro"}, {"sv": "Cykel", "en": "Bike"},
     {"sv": "Går", "en": "Walk"}, {"sv": "Blir skjutsad", "en": "Get a lift"}]'::jsonb,
   null, null, null, null,
   'Svaren skickades till trafikförvaltningen i november.', 'The answers were sent to the transport office in November.', 15,
   now() - interval '40 days', now() - interval '18 days', 'closed', true),
  -- Scale, open
  ('00000000-0000-4000-9000-000000000115', 'poll', 'pol',
   'Hur viktigt är det för dig med fler gratis aktiviteter på helger?', 'How important are more free activities at weekends to you?',
   'scale', null, 'Inte viktigt', 'Not important', 'Jätteviktigt', 'Very important',
   'Svaren tas med till stadsdelsnämndens möte i februari.', 'The answers are taken to the district committee meeting in February.', 10,
   now() - interval '5 days', pg_temp.sthlm(9, '23:59'), 'published', true),
  -- Scale, closed
  ('00000000-0000-4000-9000-000000000116', 'poll', 'kom',
   'Hur trygg känner du dig i Bromma på kvällen?', 'How safe do you feel in Bromma in the evening?',
   'scale', null, 'Inte alls trygg', 'Not safe at all', 'Helt trygg', 'Completely safe',
   'Fältassistenterna går fler kvällsrundor vid Brommaplan efter svaren.', 'The youth outreach workers now walk more evening rounds at Brommaplan.', 10,
   now() - interval '50 days', now() - interval '30 days', 'closed', true),
  -- Text, open
  ('00000000-0000-4000-9000-000000000117', 'poll', 'kom',
   'Vad skulle få dig att testa en aktivitet du aldrig gjort förut?', 'What would make you try an activity you have never done before?',
   'text', null, null, null, null, null,
   'Vi läser alla svar och sammanfattar dem på ungdomsrådets nästa möte.',
   'We read every answer and sum them up at the next youth council meeting.', 60,
   now() - interval '2 days', pg_temp.sthlm(12, '23:59'), 'published', true),
  -- Text, closed
  ('00000000-0000-4000-9000-000000000118', 'poll', 'fg',
   'Vad ska vi hitta på under sportlovet?', 'What should we do during the winter break?',
   'text', null, null, null, null, null,
   'Tre av förslagen blev av: skridskor, pizzakväll och en dag i pulkabacken.',
   'Three of the ideas happened: skating, a pizza night and a day of sledging.', 45,
   now() - interval '70 days', now() - interval '45 days', 'closed', true);

-- Choice answers: the number of answers per option.
insert into public.answers (post_id, choice_index, created_at)
select a.post_id, a.choice_index, now() - (g * interval '53 minutes')
from (values
  ('00000000-0000-4000-9000-000000000111'::uuid, 0, 14), ('00000000-0000-4000-9000-000000000111'::uuid, 1, 21),
  ('00000000-0000-4000-9000-000000000111'::uuid, 2, 12), ('00000000-0000-4000-9000-000000000111'::uuid, 3, 9),
  ('00000000-0000-4000-9000-000000000111'::uuid, 4, 6),
  ('00000000-0000-4000-9000-000000000112'::uuid, 0, 23), ('00000000-0000-4000-9000-000000000112'::uuid, 1, 15)
) as a(post_id, choice_index, n)
cross join lateral generate_series(1, a.n) as g;

-- Multiple-choice answers: each pattern of picked options, and how many answered it.
insert into public.answers (post_id, choice_indexes, created_at)
select a.post_id, a.picked, now() - (g * interval '47 minutes')
from (values
  ('00000000-0000-4000-9000-000000000113'::uuid, array[0, 1], 4), ('00000000-0000-4000-9000-000000000113'::uuid, array[3], 6),
  ('00000000-0000-4000-9000-000000000113'::uuid, array[2, 3, 4], 3), ('00000000-0000-4000-9000-000000000113'::uuid, array[1], 5),
  ('00000000-0000-4000-9000-000000000113'::uuid, array[0, 2], 2), ('00000000-0000-4000-9000-000000000113'::uuid, array[3, 4], 4),
  ('00000000-0000-4000-9000-000000000114'::uuid, array[0], 9), ('00000000-0000-4000-9000-000000000114'::uuid, array[1], 7),
  ('00000000-0000-4000-9000-000000000114'::uuid, array[0, 1], 5), ('00000000-0000-4000-9000-000000000114'::uuid, array[2, 3], 4),
  ('00000000-0000-4000-9000-000000000114'::uuid, array[3], 6), ('00000000-0000-4000-9000-000000000114'::uuid, array[4], 2)
) as a(post_id, picked, n)
cross join lateral generate_series(1, a.n) as g;

-- Scale answers: the number of answers per value 1 to 5.
insert into public.answers (post_id, scale_value, created_at)
select a.post_id, a.v, now() - (g * interval '41 minutes')
from (values
  ('00000000-0000-4000-9000-000000000115'::uuid, 1, 2), ('00000000-0000-4000-9000-000000000115'::uuid, 2, 4),
  ('00000000-0000-4000-9000-000000000115'::uuid, 3, 9), ('00000000-0000-4000-9000-000000000115'::uuid, 4, 15),
  ('00000000-0000-4000-9000-000000000115'::uuid, 5, 20),
  ('00000000-0000-4000-9000-000000000116'::uuid, 1, 3), ('00000000-0000-4000-9000-000000000116'::uuid, 2, 7),
  ('00000000-0000-4000-9000-000000000116'::uuid, 3, 12), ('00000000-0000-4000-9000-000000000116'::uuid, 4, 10),
  ('00000000-0000-4000-9000-000000000116'::uuid, 5, 5)
) as a(post_id, v, n)
cross join lateral generate_series(1, a.n) as g;

-- Text answers (moderators read them; youth never see text answers).
insert into public.answers (post_id, text_answer, created_at)
select a.post_id, a.answer, now() - (a.n * interval '3 hours')
from (values
  ('00000000-0000-4000-9000-000000000117'::uuid, 'Om en kompis följer med första gången.', 1),
  ('00000000-0000-4000-9000-000000000117'::uuid, 'Att det är gratis och att man inte måste vara bra.', 2),
  ('00000000-0000-4000-9000-000000000117'::uuid, 'Att någon visar hur man gör innan man börjar.', 3),
  ('00000000-0000-4000-9000-000000000117'::uuid, 'Prova på-dagar där man kan gå när man vill.', 4),
  ('00000000-0000-4000-9000-000000000117'::uuid, 'Om det ligger nära, typ på Mariehäll.', 5),
  ('00000000-0000-4000-9000-000000000117'::uuid, 'Att det finns grupper bara för tjejer.', 6),
  ('00000000-0000-4000-9000-000000000118'::uuid, 'Skridskor på Brommaplans isbana.', 1),
  ('00000000-0000-4000-9000-000000000118'::uuid, 'Pizzakväll och spelturnering.', 2),
  ('00000000-0000-4000-9000-000000000118'::uuid, 'En dag i pulkabacken med varm choklad.', 3),
  ('00000000-0000-4000-9000-000000000118'::uuid, 'Bio med hela fritidsgården.', 4),
  ('00000000-0000-4000-9000-000000000118'::uuid, 'Lära sig laga mat från olika länder.', 5),
  ('00000000-0000-4000-9000-000000000118'::uuid, 'Badhuset en eftermiddag.', 6),
  ('00000000-0000-4000-9000-000000000118'::uuid, 'Längre öppet på kvällarna.', 7)
) as a(post_id, answer, n);

-- ---------------------------------------------------------------------------
-- Ideas: every status, every category, two merged into a third, three in Blev av
-- ---------------------------------------------------------------------------
insert into public.ideas (id, title, description, category, place, prompt_id, status, status_reason, status_reason_en,
  council_reply, council_reply_en, council_reply_at, outcome, outcome_en, handled_by, status_changed_at, reviewed_at,
  created_at, published_at, is_seed) values
  -- Samlar röster (Ny)
  ('00000000-0000-4000-9000-000000000201', 'Senare bussar hem från Brommaplan på helger',
   'Sista bussen går för tidigt på fredagar och lördagar. Många går hem i mörkret eller får inte gå ut alls.',
   'transport', 'brommaplan', null, 'new', null, null, null, null, null, null, null, null,
   null, now() - interval '20 days', now() - interval '21 days', now() - interval '21 days', true),
  ('00000000-0000-4000-9000-000000000202', 'Gratis drop-in i sporthallen på helger',
   'Öppen hall utan att man måste vara med i en klubb. Basket, innebandy eller fotboll, bara kom.',
   'sport', 'sporthallen', '00000000-0000-4000-9000-000000000100', 'new', null, null, null, null, null, null, null, null,
   null, now() - interval '3 days', now() - interval '3 days', now() - interval '3 days', true),
  ('00000000-0000-4000-9000-000000000203', 'Replokal med trummor på fritidsgården',
   'Ett rum med trummor, förstärkare och mikrofoner där man kan boka en tid och spela med sitt band.',
   'musik', 'mariehall', null, 'new', null, null, null, null, null, null, null, null,
   null, now() - interval '16 days', now() - interval '17 days', now() - interval '17 days', true),
  ('00000000-0000-4000-9000-000000000206', 'Ett lugnt rum där man kan prata med någon',
   'Ibland vill man bara prata med en vuxen som lyssnar, utan att det blir en stor grej.',
   'halsa', 'islandstorget', null, 'new', null, null, null, null, null, null, null, null,
   null, now() - interval '6 days', now() - interval '7 days', now() - interval '7 days', true),
  -- Granskas (Under granskning)
  ('00000000-0000-4000-9000-000000000207', 'Läsrum öppet senare innan prov',
   'Det är svårt att plugga hemma. Ett lugnt rum som är öppet till 21 under provveckor.',
   'skola', 'islandstorget', null, 'under_review', null, null, null, null, null, null, null, null,
   now() - interval '15 days', now() - interval '40 days', now() - interval '41 days', now() - interval '41 days', true),
  -- Skickad till ungdomsrådet (handled by Mariehäll, with a reply)
  ('00000000-0000-4000-9000-000000000208', 'Öppna fritidsgården på söndagar',
   'Det finns inget att göra i Bromma på söndagar. Fritidsgården kunde vara öppen 14 till 18.',
   'social', 'mariehall', null, 'sent_to_council', null, null,
   'Vi gillar idén! Vi kollar om personalen kan ta helgpass och provar söndagsöppet under våren.',
   'We like the idea! We are checking if the staff can work weekends and will try Sunday opening this spring.',
   now() - interval '5 days', null, null, 'mariehalls_fritidsgard',
   now() - interval '12 days', now() - interval '45 days', now() - interval '46 days', now() - interval '46 days', true),
  -- Antagen (handled by the parks department)
  ('00000000-0000-4000-9000-000000000209', 'Fler bänkar och lampor i parken',
   'Det är mörkt i parken på kvällen och det finns nästan inga ställen att sitta.',
   'ute', 'parken', null, 'accepted', null, null,
   'Parkavdelningen sätter upp sex nya bänkar och fyra lampor längs gångvägen.',
   'The parks department is putting up six new benches and four lamps along the path.',
   now() - interval '8 days', null, null, 'parkavdelningen',
   now() - interval '8 days', now() - interval '70 days', now() - interval '71 days', now() - interval '71 days', true),
  -- Planerad (an upcoming event below)
  ('00000000-0000-4000-9000-000000000210', 'Gamingturnering på fritidsgården',
   'En turnering med lag, priser och storbild. Gärna racingspel och fotbollsspel.',
   'tech', 'mariehall', null, 'planned', null, null, null, null, null, null, null, 'mariehalls_fritidsgard',
   now() - interval '3 days', now() - interval '50 days', now() - interval '51 days', now() - interval '51 days', true),
  -- Inte just nu (with a reason)
  ('00000000-0000-4000-9000-000000000211', 'Wifi i parken vid Brommaplan',
   'Gratis wifi där man hänger efter skolan.',
   'tech', 'brommaplan', null, 'not_now',
   'Staden kan inte ha wifi i parker just nu på grund av kostnad och säkerhetsregler. Vi har bett om snabbare wifi på Mariehäll i stället.',
   'The city cannot have wifi in parks right now because of cost and security rules. We have asked for faster wifi at Mariehäll instead.',
   null, null, null, null, null, 'stadsdelsnamnden',
   now() - interval '20 days', now() - interval '90 days', now() - interval '92 days', now() - interval '92 days', true),
  -- Blev av (Klar, with outcome texts)
  ('00000000-0000-4000-9000-000000000212', 'En graffitivägg där man får måla',
   'En laglig vägg så man kan öva utan att få problem.',
   'konst', 'parken', null, 'done', null, null, null, null, null,
   'Väggen vid skateparken är öppen för alla sedan oktober. Färg finns att låna på Mariehäll.',
   'The wall by the skate park has been open to everyone since October. You can borrow paint at Mariehäll.',
   'parkavdelningen',
   pg_temp.sthlm(-60, '12:00'), now() - interval '150 days', now() - interval '151 days', now() - interval '151 days', true),
  ('00000000-0000-4000-9000-000000000213', 'Bowlingkväll varannan fredag', null,
   'sport', 'brommaplan', null, 'done', null, null, null, null, null,
   'På Brommaplan varannan fredag, gratis för 13 till 17 år.', 'At Brommaplan every other Friday, free for ages 13 to 17.',
   null,
   pg_temp.sthlm(-95, '12:00'), now() - interval '160 days', now() - interval '161 days', now() - interval '161 days', true),
  ('00000000-0000-4000-9000-000000000214', 'Mobilladdare i fritidsgårdens café', null,
   'annat', 'mariehall', null, 'done', null, null, null, null, null,
   'Sex laddare vid sofforna på Mariehäll.', 'Six chargers by the sofas at Mariehäll.',
   'annat',
   pg_temp.sthlm(-30, '12:00'), now() - interval '100 days', now() - interval '101 days', now() - interval '101 days', true);

-- Two ideas merged into "Replokal med trummor på fritidsgården": their votes count there, once per voter.
insert into public.ideas (id, title, description, category, place, status, merged_into, reviewed_at, created_at,
  published_at, is_seed) values
  ('00000000-0000-4000-9000-000000000204', 'Ett rum där man kan spela musik', 'Med instrument man kan låna.',
   'musik', 'mariehall', 'new', '00000000-0000-4000-9000-000000000203',
   now() - interval '12 days', now() - interval '13 days', now() - interval '13 days', true),
  ('00000000-0000-4000-9000-000000000205', 'Studio för att spela in låtar', null,
   'kultur', 'mariehall', 'new', '00000000-0000-4000-9000-000000000203',
   now() - interval '9 days', now() - interval '10 days', now() - interval '10 days', true);

-- Votes without an account, spread over the last weeks (inside the 3 month window).
insert into public.votes (idea_id, created_at)
select v.idea_id, now() - ((g * 5) % (24 * 20) || ' hours')::interval - interval '1 hour'
from (values
  ('00000000-0000-4000-9000-000000000201'::uuid, 48),
  ('00000000-0000-4000-9000-000000000202'::uuid, 12),
  ('00000000-0000-4000-9000-000000000203'::uuid, 22),
  ('00000000-0000-4000-9000-000000000204'::uuid, 9),
  ('00000000-0000-4000-9000-000000000205'::uuid, 6),
  ('00000000-0000-4000-9000-000000000206'::uuid, 7),
  ('00000000-0000-4000-9000-000000000207'::uuid, 61),
  ('00000000-0000-4000-9000-000000000208'::uuid, 74),
  ('00000000-0000-4000-9000-000000000209'::uuid, 58),
  ('00000000-0000-4000-9000-000000000210'::uuid, 44),
  ('00000000-0000-4000-9000-000000000211'::uuid, 39),
  ('00000000-0000-4000-9000-000000000212'::uuid, 52),
  ('00000000-0000-4000-9000-000000000213'::uuid, 47),
  ('00000000-0000-4000-9000-000000000214'::uuid, 30)
) as v(idea_id, n)
cross join lateral generate_series(1, v.n) as g;

-- ---------------------------------------------------------------------------
-- Events: three upcoming and two past, with Ja and Nej from the sample accounts
-- ---------------------------------------------------------------------------
insert into public.events (id, idea_id, title, title_en, description, description_en, place, starts_at, ends_at, is_seed) values
  ('00000000-0000-4000-9000-000000000301', '00000000-0000-4000-9000-000000000210',
   'Gamingturnering', 'Gaming tournament',
   'Lag om tre. Anmäl laget på plats, det finns pris till de tre bästa.', 'Teams of three. Sign up your team on the day, prizes for the top three.',
   'Mariehälls fritidsgård', pg_temp.sthlm(9, '17:00'), pg_temp.sthlm(9, '21:00'), true),
  ('00000000-0000-4000-9000-000000000302', null,
   'Ungdomsrådets möte', 'Youth council meeting',
   'Öppet för besök. Söndagsöppet på fritidsgården är på agendan.', 'Open to visitors. Sunday opening at the youth centre is on the agenda.',
   'Islandstorget', pg_temp.sthlm(4, '17:00'), pg_temp.sthlm(4, '18:30'), true),
  ('00000000-0000-4000-9000-000000000303', null,
   'Prova på klättring', 'Try climbing',
   'Ingen erfarenhet behövs. Skor och sele finns att låna.', 'No experience needed. Shoes and harnesses to borrow.',
   'Sporthallen', pg_temp.sthlm(16, '15:00'), pg_temp.sthlm(16, '17:00'), true),
  ('00000000-0000-4000-9000-000000000304', '00000000-0000-4000-9000-000000000213',
   'Bowlingkväll', 'Bowling night',
   'Gratis för 13 till 17 år.', 'Free for ages 13 to 17.',
   'Brommaplan', pg_temp.sthlm(-12, '18:00'), pg_temp.sthlm(-12, '21:00'), true),
  ('00000000-0000-4000-9000-000000000305', '00000000-0000-4000-9000-000000000212',
   'Graffitiworkshop vid nya väggen', 'Graffiti workshop at the new wall',
   'En konstnär visar hur man planerar en målning.', 'An artist shows how to plan a painting.',
   'Parken', pg_temp.sthlm(-40, '14:00'), pg_temp.sthlm(-40, '17:00'), true);

-- Ja for the first accounts, Nej for the next ones.
insert into public.rsvps (event_id, user_id, answer, updated_at)
select e.event_id,
  ('00000000-0000-4000-9000-0000000004' || lpad(g::text, 2, '0'))::uuid,
  case when g <= e.yes then 'yes' else 'no' end,
  now() - (g * interval '2 hours')
from (values
  ('00000000-0000-4000-9000-000000000301'::uuid, 8, 2),
  ('00000000-0000-4000-9000-000000000302'::uuid, 5, 3),
  ('00000000-0000-4000-9000-000000000303'::uuid, 9, 1),
  ('00000000-0000-4000-9000-000000000304'::uuid, 10, 2),
  ('00000000-0000-4000-9000-000000000305'::uuid, 7, 4)
) as e(event_id, yes, no)
cross join lateral generate_series(1, e.yes + e.no) as g;

commit;

-- What was added (each count is the same every time you run this file).
select
  (select count(*) from public.ideas where is_seed) as sample_ideas,
  (select count(*) from public.posts where is_seed) as sample_posts,
  (select count(*) from public.events where is_seed) as sample_events,
  (select count(*) from public.profiles where is_seed) as sample_accounts,
  (select count(*) from public.rsvps r join public.profiles p on p.id = r.user_id where p.is_seed) as sample_event_answers;
