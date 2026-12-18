/**
 * All settings that might change live here.
 * Labels for keys below are in src/i18n/sv.json and en.json.
 * Content pools that are data rather than UI text (generator suggestions,
 * places, synonyms) are kept here with both languages side by side.
 */

import type { IconName } from "@/components/ui/Icon";

export type Locale = "sv" | "en";
export type Bilingual = { sv: string; en: string };

export const locales: readonly Locale[] = ["sv", "en"] as const;
export const defaultLocale: Locale = "sv";

/* Categories: key, fill colour, text colour on tints (tokens in globals.css) and icon (phase 18, plan Z2). */
export const categories = [
  { key: "sport", color: "var(--color-cat-sport)", text: "var(--color-cat-sport-text)", icon: "volleyball" },
  { key: "kultur", color: "var(--color-cat-kultur)", text: "var(--color-cat-kultur-text)", icon: "drama" },
  { key: "konst", color: "var(--color-cat-konst)", text: "var(--color-cat-konst-text)", icon: "palette" },
  { key: "musik", color: "var(--color-cat-musik)", text: "var(--color-cat-musik-text)", icon: "music" },
  { key: "ute", color: "var(--color-cat-ute)", text: "var(--color-cat-ute-text)", icon: "trees" },
  { key: "tech", color: "var(--color-cat-tech)", text: "var(--color-cat-tech-text)", icon: "gamepad-2" },
  { key: "social", color: "var(--color-cat-social)", text: "var(--color-cat-social-text)", icon: "users" },
  { key: "halsa", color: "var(--color-cat-halsa)", text: "var(--color-cat-halsa-text)", icon: "heart-pulse" },
  { key: "transport", color: "var(--color-cat-transport)", text: "var(--color-cat-transport-text)", icon: "bus" },
  { key: "skola", color: "var(--color-cat-skola)", text: "var(--color-cat-skola-text)", icon: "graduation-cap" },
  { key: "annat", color: "var(--color-cat-annat)", text: "var(--color-cat-annat-text)", icon: "shapes" },
] as const satisfies readonly { key: string; color: string; text: string; icon: IconName }[];
export type CategoryKey = (typeof categories)[number]["key"];

/* Statuses (exact set from brief section 3). Stored values in the database. */
export const statuses = [
  "new",
  "under_review",
  "sent_to_council",
  "accepted",
  "planned",
  "done",
  "not_now",
] as const;
export type Status = (typeof statuses)[number];

/* Icons for statuses and for the card states that are not statuses (phase 18, plan Z2). Screens read them from here. */
export const statusIcons = {
  new: "heart",
  under_review: "eye",
  sent_to_council: "send",
  accepted: "circle-check",
  planned: "calendar-clock",
  done: "party-popper",
  not_now: "circle-pause",
  held: "hourglass",
  removed: "ban",
  merged: "merge",
} as const satisfies Record<Status | "held" | "removed" | "merged", IconName>;

/*
 * Status stepper (decision Q4): 5 steps.
 * filled: how many steps are done (pine) for each status.
 * The council step is shown as current (indigo) while an idea is with the council.
 * Planned means Beslut is done and Klar is next.
 * Not now fills up to Beslut, which is then labelled "Inte just nu".
 */
export const stepper = {
  steps: ["posted", "review", "council", "decision", "done"] as const,
  councilStep: 2,
  /** The icon in each step circle (phase 18, plan Z2). */
  icons: { posted: "send", review: "eye", council: "users-round", decision: "flag", done: "party-popper" } satisfies Record<
    "posted" | "review" | "council" | "decision" | "done",
    IconName
  >,
  filled: {
    new: 1,
    under_review: 2,
    sent_to_council: 2,
    accepted: 4,
    planned: 4,
    not_now: 4,
    done: 5,
  } satisfies Record<Status, number>,
};

/* Question and post sources. Colour tokens in globals.css (decision Q6). "on" is text on the full colour (a chosen chip). Icon: phase 18. */
export const sources = [
  { key: "council", color: "var(--color-src-council)", text: "var(--color-src-council-text)", on: "var(--color-on-src-council)", icon: "users-round" },
  { key: "kom", color: "var(--color-src-kom)", text: "var(--color-src-kom-text)", on: "var(--color-on-src-kom)", icon: "landmark" },
  { key: "fg", color: "var(--color-src-fg)", text: "var(--color-src-fg-text)", on: "var(--color-on-src-fg)", icon: "house" },
  { key: "pol", color: "var(--color-src-pol)", text: "var(--color-src-pol-text)", on: "var(--color-on-src-pol)", icon: "ballot" },
] as const satisfies readonly { key: string; color: string; text: string; on: string; icon: IconName }[];
export type SourceKey = (typeof sources)[number]["key"];

/* Optional place on an idea (decision Q1). Fixed list, no free text. "Hela Bromma" first (owner, phase 1). */
export const places: readonly { key: string; name: Bilingual }[] = [
  { key: "hela", name: { sv: "Hela Bromma", en: "All of Bromma" } },
  { key: "brommaplan", name: { sv: "Brommaplan", en: "Brommaplan" } },
  { key: "islandstorget", name: { sv: "Islandstorget", en: "Islandstorget" } },
  { key: "mariehall", name: { sv: "Mariehälls fritidsgård", en: "Mariehäll youth centre" } },
  { key: "sporthallen", name: { sv: "Sporthallen", en: "The sports hall" } },
  { key: "parken", name: { sv: "Parken", en: "The park" } },
];

/* Event date badge colours rotate through these (fill and text). */
export const eventColors = [
  { color: "var(--color-ev-0)", text: "var(--color-ev-0-text)", month: "var(--color-ev-0-month)" },
  { color: "var(--color-ev-1)", text: "var(--color-ev-1-text)", month: "var(--color-ev-1-month)" },
  { color: "var(--color-ev-2)", text: "var(--color-ev-2-text)", month: "var(--color-ev-2-month)" },
] as const;

/* Monthly cycle (brief 5.2, 5.5 and decisions Q15 to Q17). */
export const cycle = {
  topN: 5,
  minVotes: 10,
  voteWindowMonths: 3,
  timeZone: "Europe/Stockholm",
  /** Tie for the last place: the idea that reached that vote count first wins. */
  tieRule: "first_to_reach" as const,
};

/* Limits (brief 5.7). */
export const limits = {
  ideaTitleMin: 4,
  ideaTitleMax: 60,
  ideaDescriptionMax: 280,
  ideasPerDay: 3,
  ideasPerWeek: 10,
  textAnswerMax: 300,
  codeRequestsPerEmailPerHour: 5,
  codeRequestsPerIpPerHour: 20,
  reportsPerUserPerDay: 10,
  /** Swipe deck: skipped ideas come back after this many days (stored in localStorage only). */
  skipDays: 7,
  /** "Skicka ny kod" becomes available after this many seconds. */
  resendCodeAfterSeconds: 60,
  codeLength: 6,
  codeValidMinutes: 10,
  sessionDays: 90,
  /** Shared device (plan U4): the sign-in ends after this many minutes without a tap or keypress. */
  sharedIdleMinutes: 30,
  /** Shared device: "Du loggas ut snart" shows this many minutes before the end. */
  sharedWarnMinutes: 1,
  /** Shared device: the sign-in ends when the app was hidden (switched away, closed, screen locked) this long. */
  sharedHiddenMinutes: 5,
};

/*
 * App emails (brief 5.14, plan section P). Sign-in codes and moderator invites are sent by Supabase and do not
 * count here, but they share Brevo's 300 emails a day, so the app keeps to dailyCap and leaves the rest for them.
 * digestHour, digestMinGapHours and cycle.timeZone are mirrored as defaults in the SQL function queue_status_digest.
 */
export const email = {
  /** App emails per rolling 24 hours. */
  dailyCap: 200,
  /** Emails per call of the sender route (pg_cron calls it every 5 minutes while something is due). */
  batchPerRun: 30,
  /** Status digests go out at this hour, Stockholm time. At most one digest per person per day. */
  digestHour: 17,
  /** A new digest waits at least this long after the person's last one. */
  digestMinGapHours: 20,
  /** Ideas listed in one digest; the rest are counted ("and 3 more"). */
  digestMaxItems: 10,
  /** Tries per email before it is marked failed. The wait doubles after each try. */
  maxAttempts: 5,
  retryBaseMinutes: 15,
  /** A claimed email is hidden from other sender runs for this long. */
  leaseMinutes: 10,
  /** "Glömt lösenord" requests per email and per IP address per hour. */
  resetsPerEmailPerHour: 3,
  resetsPerIpPerHour: 10,
};

/*
 * Retention (brief section 9, plan section S, defaults to confirm with the municipality).
 * The nightly job hmo-retention in supabase/cron.sql uses the same values (a unit test checks that they agree).
 */
export const retention = {
  /** Sign-in codes expire in Supabase Auth; the app never stores them. */
  signInCodeMinutes: 10,
  /** An account that never finished sign-in (no consent) is deleted after this long without activity. */
  unfinishedAccountHours: 24,
  /** An account is deleted after this long without signing in... */
  inactiveAccountMonths: 12,
  /** ...and gets a notice email this many days before. Nothing is deleted until the notice went out. */
  inactiveNoticeDaysBefore: 14,
  /** RSVPs and invite links are deleted this long after the event; the counts stay on the event. */
  rsvpDaysAfterEvent: 90,
  /** Sent emails are deleted this long after sending; cancelled and failed ones after the last try. */
  outboxDaysAfterSend: 30,
  moderationBeforeTextDays: 30,
  moderationLogMonths: 12,
  rateLimitEventsHours: 1,
  /** The weekly posting limit looks back 7 days. */
  postLogDays: 7,
  /** Handled reports are deleted this long after they were handled. */
  reportMonths: 12,
  /** Poll answers are unlinked from the person this long after the poll closed. */
  answerUnlinkMonths: 12,
  /** Ideas removed by a moderator are deleted this long after the removal (not when in a top 5, an event or a merge). */
  removedIdeaMonths: 12,
  mergeUndoDays: 7,
  /** At most this many accounts of each kind are deleted per night. */
  maxAccountsPerRun: 50,
  /** Reports of earlier runs are kept this long. */
  runReportMonths: 12,
};

/* Local hold rules (brief 5.8). Simple text matching on the server. */
export const holdRules = {
  enabled: true,
  /** Checked in this order; the first match is the rule the moderator sees. */
  rules: ["personnummer", "phone", "email", "link"] as const,
  /** Phone numbers: digits after removing spaces, dashes and brackets (Swedish numbers with a leading 0). */
  phoneDigitsMin: 8,
  phoneDigitsMax: 10,
  /** Links without http or www are caught when they end in one of these domain endings. */
  linkTlds: [
    "se", "nu", "com", "net", "org", "eu", "io", "co", "me", "gg", "tv", "app", "info", "biz", "xyz",
    "ly", "to", "be", "link", "live", "online", "site", "shop", "dk", "no", "fi", "de", "uk",
  ] as const,
};
export type HoldRule = (typeof holdRules.rules)[number];

/* Reasons a moderator can pick when removing an idea (brief 5.8). Labels in i18n. */
/* Reasons a moderator can pick when hiding a text answer to a poll (plan O4-3). Labels in i18n (removeReasons). */
export const answerHideReasons = ["personal_details", "bullying", "hate", "other"] as const;

export const removeReasons = ["personal_details", "bullying", "hate", "not_bromma", "duplicate", "other"] as const;

/* Reasons a youth can pick when reporting an idea (decision Q8). Labels in i18n. Owner to confirm. */
export const reportReasons = ["personal_details", "mean", "not_an_idea", "other"] as const;

/*
 * Who handles an idea from Skickad till ungdomsrådet on (phase 15). Admins edit this list: add, remove or reorder
 * entries here and add the names under "departments" in src/i18n/sv.json and en.json. A key is stored on the idea,
 * so keep a key once it is in use (lower case letters, digits and _ only). "other" entries (Annat) are shown to
 * youth without a name ("Skickad vidare"). An idea with no department, or a key that is no longer listed, shows
 * as Ungdomsrådet, the first entry.
 */
export const departments: readonly { key: string; other?: boolean }[] = [
  { key: "ungdomsradet" },
  { key: "parkavdelningen" },
  { key: "mariehalls_fritidsgard" },
  { key: "mojligheternas_hus" },
  { key: "faltassistenterna" },
  { key: "stadsdelsnamnden" },
  { key: "annat", other: true },
];
/** Statuses that keep a department; Ny and Under granskning clear it (the database does the same). */
export const departmentStatuses = ["sent_to_council", "accepted", "planned", "done", "not_now"] as const satisfies readonly Status[];

/* Moderator area (brief 4, 5.15). */
export const moderator = {
  /** A moderator session ends this many hours after the password sign-in (stricter than the youth 90 days). */
  sessionHours: 12,
  passwordMin: 12,
  /** Supabase hashes at most 72 bytes of a password. */
  passwordMax: 72,
  signInsPerEmailPerHour: 10,
  signInsPerIpPerHour: 30,
  /** Two-factor code attempts per account per hour (on top of Supabase's own limits). */
  codeTriesPerHour: 10,
  invitesPerAdminPerHour: 20,
  displayNameMax: 60,
  removeNoteMax: 300,
  /**
   * Statuses a moderator can set by hand (plan P1-2, Q1-3, Q1-4). Planerad only comes from an event.
   * Klar needs an outcome text and is only offered for ideas that are Antagen, Planerad or Klar.
   */
  settableStatuses: ["new", "under_review", "sent_to_council", "accepted", "not_now", "done"] as const satisfies readonly Status[],
  /** Statuses from which an idea can be marked Klar. */
  doneFrom: ["accepted", "planned", "done"] as const satisfies readonly Status[],
  /** Inte just nu reason and the youth council's reply (the database checks 600 too). */
  statusReasonMax: 280,
  councilReplyMax: 600,
  /** Sent months listed on Månadens topp 5. */
  sentCyclesShown: 3,
  /** Rows per queue tab and per log page. */
  pageSize: 50,
  /** Youth are shown as "Användare 4F9A": this many characters of a keyed hash of the user id. */
  handleLength: 4,
  /** Name of the app in authenticator apps. */
  totpIssuer: "Hear Me Out",
};

/*
 * Events (brief 5.11, 5.14, 5.15 point 5, plan section Q). The database checks the same limits.
 * Times are entered and shown in cycle.timeZone (Stockholm).
 */
export const events = {
  titleMax: 80,
  descriptionMax: 400,
  placeMax: 80,
  /** Outcome text written when an idea is marked Klar (decision Q13). */
  outcomeMax: 280,
  /** An event can start at most this many days ahead. */
  maxDaysAhead: 365,
  /** Length used in the calendar file when an event has no end time (plan Q3-7). */
  defaultDurationMinutes: 120,
  /** The end may be at most this many hours after the start. */
  maxDurationHours: 24,
  /** A change email waits this long so quick edits give one email, but never past this long before the start (plan Q5-4). */
  changeDelayMinutes: 10,
  /** Statuses an idea must have to get an event (an Antagen idea becomes Planerad). */
  ideaStatuses: ["accepted", "planned"] as const satisfies readonly Status[],
  /** Characters of the answer link signature (base64url of an HMAC-SHA256). */
  signatureLength: 22,
  /** Answers through the in-app row per person per hour (each event takes one answer, this only stops scripts). */
  rsvpsPerHour: 60,
  /** Past and cancelled events listed on the moderator page. */
  pastShown: 50,
};

/*
 * Statistik (brief 4, 5.15 point 6, plan section R). Every count from 1 to minCount - 1 is shown as
 * "färre än 5"; the period is counted in cycle.timeZone (Stockholm), weeks start on Monday.
 */
export const stats = {
  /** Smallest count shown as a number (brief 4: fewer than 5 people is "färre än 5"). */
  minCount: 5,
  /** Weeks in the period "Senaste 12 veckorna". */
  weeks: 12,
  /** Months in the period "Senaste 12 månaderna". */
  months: 12,
  /** Ideas listed under Top ideas. */
  topIdeas: 10,
  /** Polls listed under Poll results. */
  pollsShown: 20,
  /** Events listed under Events. */
  eventsShown: 30,
};

/* Privacy text version. Bump when the consent text changes. */
export const privacy = {
  consentVersion: "2026-12-v2",
  minAge: 13,
  /**
   * Filled in when the municipality confirms. Until then development builds
   * show these as clearly marked config values.
   */
  organisation: "",
  contact: "",
};

/* Feature switches. */
export const features = {
  reports: true,
  duplicateHint: true,
  emailUpdates: true,
};

/* Similarity search for duplicates (brief 5.9). Words in a group are treated as the same word. */
export const synonyms: readonly string[][] = [
  ["bowla", "bowling", "bowlingkväll"],
  ["gaming", "gamingturnering", "spel", "tv-spel", "esport", "e-sport"],
  ["fritidsgård", "fritidsgården", "fritis", "gården"],
  ["film", "filmkväll", "bio", "utomhusbio"],
];
export const similarityThreshold = 0.35;

/* Merging duplicates (brief 5.9, plan section N). The undo window is retention.mergeUndoDays. */
export const merging = {
  /** Suggestion groups shown in the Dubbletter tab at a time. */
  groupsShown: 20,
  /** Most ideas in one suggested group, the kept idea included. */
  maxGroupSize: 6,
  /** Similar pairs read from the database before grouping. */
  pairsRead: 400,
  /** Ideas listed in the Slå ihop dialog. */
  searchResults: 8,
  /** Duplicate hint before posting (decision Q9): at most this many similar ideas. */
  duplicateHintMax: 2,
  /** Duplicate hint lookups per person per hour. */
  duplicateChecksPerHour: 30,
  /** Merges listed with Ångra (admins) under the Dubbletter tab. */
  recentMergesShown: 20,
};

/* Idea generator (brief 5.5): 5 generator categories, each mapped to a form category. */
export const generatorCategories = ["sport", "kultur", "ute", "tech", "social"] as const satisfies readonly CategoryKey[];
export const generatorSuggestionsShown = 3;
export const generatorPools: Record<(typeof generatorCategories)[number], Bilingual[]> = {
  sport: [
    { sv: "Padelturnering för unga", en: "Youth padel tournament" },
    { sv: "Gratis klättring en gång i månaden", en: "Free climbing once a month" },
    { sv: "Kvällsfotboll i sporthallen", en: "Evening football in the sports hall" },
    { sv: "Prova på boxning", en: "Try-out boxing sessions" },
    { sv: "Skateworkshop med instruktör", en: "Skate workshop with an instructor" },
    { sv: "Spontanidrott på söndagar", en: "Drop-in sports on Sundays" },
  ],
  kultur: [
    { sv: "Öppen scen på fritidsgården", en: "Open mic at the youth centre" },
    { sv: "Musikstudio som man kan boka", en: "A music studio you can book" },
    { sv: "Graffitikurs med en riktig artist", en: "Graffiti class with a real artist" },
    { sv: "Filmkväll där vi röstar fram filmen", en: "Movie night where we vote for the film" },
    { sv: "Rap- och poesiworkshop", en: "Rap and poetry workshop" },
    { sv: "Fotokurs med mobilen", en: "Phone photography course" },
  ],
  ute: [
    { sv: "Grillplats i parken", en: "A barbecue spot in the park" },
    { sv: "Belysning i skateparken", en: "Lights in the skate park" },
    { sv: "Sittplatser med tak vid Brommaplan", en: "Covered seating at Brommaplan" },
    { sv: "Loppis utomhus på våren", en: "Outdoor flea market in spring" },
    { sv: "Discgolfbana", en: "A disc golf course" },
    { sv: "Kvällsbad vid Mälaren på sommaren", en: "Evening swims by Lake Mälaren in summer" },
  ],
  tech: [
    { sv: "Gamingturnering varje månad", en: "Monthly gaming tournament" },
    { sv: "LAN-helg på fritidsgården", en: "LAN weekend at the youth centre" },
    { sv: "Kodkväll för nybörjare", en: "Coding night for beginners" },
    { sv: "VR-hörna att testa", en: "A VR corner to try out" },
    { sv: "E-sportlag för Bromma", en: "An esports team for Bromma" },
    { sv: "Fler laddplatser och bättre wifi", en: "More charging spots and better wifi" },
  ],
  social: [
    { sv: "Fikakväll varje fredag", en: "Fika night every Friday" },
    { sv: "Laga mat tillsammans", en: "Cooking together" },
    { sv: "Brädspelskväll", en: "Board game night" },
    { sv: "Hängrum med soffor efter skolan", en: "A chill room with sofas after school" },
    { sv: "Utflykt till Gröna Lund", en: "A trip to Gröna Lund" },
    { sv: "Kompisaktiviteter för nya i Bromma", en: "Meet-up activities for people new to Bromma" },
  ],
};

/* Storage keys (localStorage and cookies). */
export const storageKeys = {
  /** "1" once the language step has been answered. */
  onboarded: "hmo.onboarded",
  /** "1" once the guided tour has been finished or skipped (phase 15). */
  tour: "hmo.tour",
  /** Moderator tour (phase 15): JSON list of the staff ids that have finished or skipped it on this device. */
  modTour: "hmo.modTour",
  theme: "hmo.theme",
  /** The moderator area's own theme (phase 17): "dark" or "light", light when missing. Kept apart from the youth app's choice. */
  modTheme: "hmo.modTheme",
  locale: "hmo.locale",
  skips: "hmo.skips",
  /** "1" once the first swipe or button press has hidden the Swipa hint (phase 14b). */
  swipeHint: "hmo.swipeHint",
  localeCookie: "hmo_locale",
  /** "1" when this device is a shared device (the switch on the sign-in sheet starts on). Kept after sign-out. */
  sharedDevice: "hmo.shared",
  /** Shared sign-in: "1" (httpOnly, ends with the browser). */
  sharedCookie: "hmo_shared",
  /** Shared sign-in: last activity in seconds since 1970 (httpOnly, ends with the browser). */
  sharedSeenCookie: "hmo_seen",
  /** Shared sign-in: when the page was hidden, milliseconds since 1970 (written by the page). */
  sharedHiddenCookie: "hmo_hidden",
};

/* Estimated answer time per question type, in seconds, when a moderator leaves it empty. */
export const defaultEstSeconds = { choice: 15, multi: 20, scale: 10, text: 60 } as const;

/* Questions, polls and info posts (brief 5.10, 5.15 point 4, plan section O). The database checks the same limits. */
export const posts = {
  titleMin: 4,
  titleMax: 140,
  bodyMax: 600,
  whatNextMax: 400,
  optionsMin: 2,
  optionsMax: 6,
  optionMax: 80,
  scaleLabelMax: 40,
  /** "ca N sek" a moderator can enter. */
  estSecondsMax: 600,
  /** Latest deadline, counted from the opening. */
  maxOpenDays: 120,
  /** Default deadline for a new post, in days from today. */
  defaultOpenDays: 7,
  /** Text answers per page on the results page. */
  textAnswersPageSize: 50,
  /** Young people see the counts of a poll only once this many have answered (plan O4-1). */
  resultsMinAnswers: 5,
  /** Note a moderator may add when hiding a text answer. */
  hideNoteMax: 300,
  /** Answers a person may send per hour (each poll takes one answer only, this only stops scripts). */
  answersPerHour: 60,
};
