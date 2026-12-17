"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { ModShell } from "@/components/moderator/ModShell";
import { previewTourPaths } from "./ModeratorPreviewScreen";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { celebrate, installCelebrations } from "@/components/motion/celebrate";
import { ErrorLine } from "@/components/ui/Fields";
import { YouthContext, type YouthContextValue } from "@/components/youth/YouthContext";
import { countsFrom, oneLanguage, shownResults, type AnswerInput, type AnswerResult, type EditablePost, type ModPost, type PostActionResult, type PostResults } from "@/lib/posts";
import type { InfoPost, Question, YouthData } from "@/lib/youth";
import { ModeratorPostFormScreen } from "./ModeratorPostFormScreen";
import { ModeratorPostResultsScreen } from "./ModeratorPostResultsScreen";
import { ModeratorPostsScreen } from "./ModeratorPostsScreen";
import { QuestionSheet } from "./QuestionSheet";
import { QuestionsScreen } from "./QuestionsScreen";

/*
 * Development only (/dev/questions): the phase 8 screens with sample content, for review before polishing.
 * Youth frames answer with a sample reply (nothing is saved). Dölj and Visa igen on the text answers are samples too. The other
 * moderator buttons call the real server actions, which refuse without a moderator session: look, do not press.
 * Every sample has its English texts, as the seed does (plan O4-5).
 */

function Frame({ label, sheet, children }: { label: string; sheet?: boolean; children: ReactNode }) {
  return (
    <figure className="m-0">
      <figcaption className="mb-2 text-label text-muted">{label}</figcaption>
      <div className="relative h-[844px] w-[390px] overflow-hidden rounded-[24px] border border-line bg-bg">
        {sheet ? (
          <>
            <div className="absolute inset-0 bg-scrim" />
            <div className="absolute inset-0 flex flex-col rounded-t-sheet bg-sheet shadow-(--shadow-sheet)">{children}</div>
          </>
        ) : (
          <div className="no-scrollbar h-full overflow-y-auto px-5 pt-4 pb-5">{children}</div>
        )}
      </div>
    </figure>
  );
}

const poll: Question = {
  id: "00000000-0000-4000-8000-000000000401",
  kind: "poll",
  source: "kom",
  title: { sv: "Var känner du dig otrygg i Bromma på kvällen?", en: "Where do you feel unsafe in Bromma in the evening?" },
  answerType: "choice",
  options: [
    { sv: "Brommaplan", en: "Brommaplan" },
    { sv: "Vid busshållplatser", en: "At bus stops" },
    { sv: "I parker", en: "In parks" },
    { sv: "På vägen hem från skolan", en: "On the way home from school" },
    { sv: "Ingenstans", en: "Nowhere" },
  ],
  scaleLow: null,
  scaleHigh: null,
  whatNext: { sv: "Svaren används när stadsdelen planerar ny belysning 2027.", en: "The answers are used when the district plans new street lighting in 2027." },
  estSeconds: 30,
  daysLeft: 5,
  closed: false,
  results: null,
  fewAnswers: false,
  myAnswer: null,
  isSeed: false,
};
const scale: Question = {
  ...poll,
  id: "00000000-0000-4000-8000-000000000402",
  source: "pol",
  title: { sv: "Hur viktigt är det för dig med fler gratis aktiviteter på helger?", en: "How important are more free activities at weekends to you?" },
  answerType: "scale",
  options: [],
  scaleLow: { sv: "Inte viktigt", en: "Not important" },
  scaleHigh: { sv: "Jätteviktigt", en: "Very important" },
  daysLeft: 8,
};
const text: Question = {
  ...poll,
  id: "00000000-0000-4000-8000-000000000403",
  title: { sv: "Vad skulle få dig att testa en aktivitet du aldrig gjort förut?", en: "What would make you try an activity you have never done before?" },
  answerType: "text",
  options: [],
  whatNext: { sv: "Vi läser alla svar och sammanfattar dem på ungdomsrådets nästa möte.", en: "We read every answer and sum them up at the next youth council meeting." },
  daysLeft: 0,
};
const multi: Question = {
  ...poll,
  id: "00000000-0000-4000-8000-000000000408",
  source: "fg",
  title: { sv: "Vad vill du göra på fritidsgården i vår?", en: "What do you want to do at the youth centre this spring?" },
  answerType: "multi",
  options: [
    { sv: "Måla och teckna", en: "Paint and draw" },
    { sv: "Spela musik", en: "Play music" },
    { sv: "Laga mat", en: "Cook" },
    { sv: "Gaming", en: "Gaming" },
    { sv: "Dansa", en: "Dance" },
  ],
  whatNext: { sv: "De tre populäraste blir kvällar på Mariehäll i mars.", en: "The three most popular become evenings at Mariehäll in March." },
  estSeconds: 20,
  daysLeft: 9,
};
const multiAnswered: Question = {
  ...multi,
  id: "00000000-0000-4000-8000-000000000409",
  myAnswer: { kind: "multi", values: [0, 3] },
  results: [31, 18, 22, 40, 9],
  respondents: 58,
};
const answered: Question = { ...poll, id: "00000000-0000-4000-8000-000000000404", myAnswer: { kind: "choice", value: 1 }, results: [42, 62, 37, 28, 19] };
const answeredText: Question = { ...text, id: "00000000-0000-4000-8000-000000000405", myAnswer: { kind: "text" } };
const fewAnswers: Question = { ...scale, id: "00000000-0000-4000-8000-000000000407", myAnswer: { kind: "scale", value: 4 }, results: null, fewAnswers: true };
const closed: Question = {
  ...poll,
  id: "00000000-0000-4000-8000-000000000406",
  source: "fg",
  title: { sv: "Gamingturnering eller filmkväll i december?", en: "Gaming tournament or film night in December?" },
  options: [{ sv: "Gamingturnering", en: "Gaming tournament" }, { sv: "Filmkväll", en: "Film night" }],
  whatNext: { sv: "Det blev gamingturnering, fredag 11 december på Mariehäll.", en: "It is a gaming tournament, Friday 11 December at Mariehäll." },
  daysLeft: null,
  closed: true,
  results: [63, 36],
};

const info: InfoPost[] = [
  {
    id: "00000000-0000-4000-8000-000000000410",
    source: "fg",
    title: { sv: "Fritidsgården har julstängt 24 till 26 december", en: "The youth centre is closed 24 to 26 December" },
    body: { sv: "Vi öppnar igen fredag 27 december klockan 15. God jul!", en: "We open again on Friday 27 December at 3 pm. Merry Christmas!" },
    publishedAt: "2026-12-15T10:00:00Z",
    isSeed: false,
  },
];

// As the server sends them: one language per post.
const polls = [poll, multi, scale, text, answered, multiAnswered, answeredText, closed].map((q) => oneLanguage(q));

/** A sample reply: the poll counts plus the person's own answer. */
async function sampleAnswer(q: Question, input: AnswerInput): Promise<AnswerResult> {
  await new Promise((r) => setTimeout(r, 500));
  if (input.text !== undefined) return { ok: true, myAnswer: { kind: "text" }, results: null, fewAnswers: false };
  if (input.choices !== undefined) {
    // Multiple choice: 40 people answered before, each option picked by some of them, plus this person.
    const counts = q.options.map((_, k) => 6 + k * 5 + (input.choices?.includes(k) ? 1 : 0));
    return { ok: true, myAnswer: { kind: "multi", values: input.choices }, ...shownResults(counts, undefined, 41) };
  }
  const base = q.answerType === "scale" ? [3, 5, 12, 20, 31] : q.options.map((_, k) => 10 + k * 7);
  const counts = countsFrom(q.answerType, q.options.length, base.map((answers, k) => ({ value: q.answerType === "scale" ? k + 1 : k, answers }))) ?? [];
  const value = input.scale ?? input.choice ?? 0;
  const index = q.answerType === "scale" ? value - 1 : value;
  counts[index] = (counts[index] ?? 0) + 1;
  return { ok: true, myAnswer: { kind: q.answerType === "scale" ? "scale" : "choice", value }, ...shownResults(counts) };
}

/**
 * Just enough of the youth app for the Frågor screens. Without a submitAnswer of its own, answers sent from the list
 * are kept, like the app keeps answers sent in a visit (phase 14b: polls answered in the card).
 */
function FakeYouth({
  children,
  latestQuestion = (q: Question) => q,
  submitAnswer,
}: {
  children: ReactNode;
  latestQuestion?: (q: Question) => Question;
  submitAnswer?: (q: Question, input: AnswerInput) => Promise<AnswerResult>;
}) {
  const noop = () => {};
  useEffect(() => installCelebrations(), []);
  const [sent, setSent] = useState<Readonly<Record<string, Extract<AnswerResult, { ok: true }>>>>({});
  const shown = polls.map((q) => {
    const r = sent[q.id];
    return r ? { ...q, myAnswer: r.myAnswer, results: r.results, fewAnswers: r.fewAnswers, respondents: r.respondents } : q;
  });
  const keep = async (q: Question, input: AnswerInput): Promise<AnswerResult> => {
    const result = await sampleAnswer(q, input);
    if (result.ok) {
      celebrate("answer");
      setSent((old) => ({ ...old, [q.id]: result }));
    }
    return result;
  };
  const value = {
    data: { info, polls: shown } as unknown as YouthData,
    signedIn: true,
    polls: shown,
    latestQuestion,
    submitAnswer: submitAnswer ?? keep,
    whenSignedIn: (action: () => void) => action(),
    requireSignIn: noop,
    openQuestion: noop,
    closeSheet: noop,
    toast: noop,
  } as unknown as YouthContextValue;
  return (
    <YouthContext.Provider value={value}>
      <MotionProvider>{children}</MotionProvider>
    </YouthContext.Provider>
  );
}

/** A question sheet that keeps the sample answer it got, like the app keeps answers sent in a visit. */
function AnsweringSheet({ question }: { question: Question }) {
  const [q, setQ] = useState(question);
  return (
    <FakeYouth
      latestQuestion={() => q}
      submitAnswer={async (x, input) => {
        const result = await sampleAnswer(x, input);
        if (result.ok) setQ((old) => ({ ...old, myAnswer: result.myAnswer, results: result.results, fewAnswers: result.fewAnswers, respondents: result.respondents }));
        return result;
      }}
    >
      <QuestionSheet question={q} />
    </FakeYouth>
  );
}

/* Moderator samples. */
const modPosts: ModPost[] = [
  { id: poll.id, kind: "poll", source: "kom", title: poll.title.sv, answerType: "choice", status: "published", phase: "open", opensAt: "2026-12-07T09:00:00Z", closesAt: "2026-12-21T22:59:00Z", answers: 187, linkedIdeas: 0, isSeed: false },
  { id: "00000000-0000-4000-8000-000000000420", kind: "council_question", source: "council", title: "Vad saknas i Bromma på helgerna?", answerType: null, status: "published", phase: "open", opensAt: "2026-12-12T08:00:00Z", closesAt: "2026-12-19T22:59:00Z", answers: 0, linkedIdeas: 4, isSeed: false },
  { id: info[0].id, kind: "info", source: "fg", title: info[0].title.sv, answerType: null, status: "published", phase: "open", opensAt: "2026-12-15T10:00:00Z", closesAt: "2026-12-27T14:00:00Z", answers: 0, linkedIdeas: 0, isSeed: false },
  { id: multi.id, kind: "poll", source: "fg", title: multi.title.sv, answerType: "multi", status: "published", phase: "open", opensAt: "2026-12-10T09:00:00Z", closesAt: "2026-12-25T22:59:00Z", answers: 58, linkedIdeas: 0, isSeed: false },
  { id: scale.id, kind: "poll", source: "pol", title: scale.title.sv, answerType: "scale", status: "published", phase: "scheduled", opensAt: "2026-12-20T08:00:00Z", closesAt: "2027-01-10T22:59:00Z", answers: 0, linkedIdeas: 0, isSeed: false },
];

const editPost: EditablePost = {
  id: poll.id,
  phase: "open",
  answers: 187,
  linkedIdeas: 0,
  locks: { kind: true, options: true, opens: true, closes: false },
  form: {
    kind: "poll",
    source: "kom",
    title: poll.title.sv,
    titleEn: poll.title.en ?? "",
    body: "",
    bodyEn: "",
    answerType: "choice",
    options: poll.options.map((o) => ({ sv: o.sv, en: o.en ?? "" })),
    scaleLow: "",
    scaleLowEn: "",
    scaleHigh: "",
    scaleHighEn: "",
    whatNext: poll.whatNext?.sv ?? "",
    whatNextEn: poll.whatNext?.en ?? "",
    estSeconds: "30",
    opensDate: "2026-12-07",
    opensTime: "10:00",
    closesDate: "2026-12-21",
    closesTime: "23:59",
  },
};

const newPost: EditablePost = {
  id: null,
  phase: "draft",
  answers: 0,
  linkedIdeas: 0,
  locks: { kind: false, options: false, opens: false, closes: false },
  form: { ...editPost.form, kind: "info", title: "", titleEn: "", body: "", options: [{ sv: "", en: "" }, { sv: "", en: "" }], whatNext: "", whatNextEn: "", estSeconds: "", opensDate: "", opensTime: "", closesDate: "2026-12-23", closesTime: "23:59" },
};

const choiceResults: PostResults = {
  post: { ...modPosts[0], options: poll.options, scaleLow: null, scaleHigh: null },
  counts: [42, 61, 37, 28, 19],
  respondents: 187,
  texts: [],
  visibleTexts: 0,
  page: 0,
  hasMore: false,
};
const textResults: PostResults = {
  post: { ...modPosts[0], id: text.id, title: text.title.sv, answerType: "text", answers: 4, options: [], scaleLow: null, scaleHigh: null },
  counts: null,
  respondents: 4,
  texts: [
    { id: "t1", text: "Om en kompis följer med. Och om det är gratis första gången.", rule: null, createdAt: "2026-12-15T18:20:00Z", hidden: null },
    { id: "t2", text: "Klättring! Sms:a mig på 070 123 45 67 om ni fixar det", rule: "phone", createdAt: "2026-12-15T16:02:00Z", hidden: null },
    { id: "t4", text: "Den här frågan är så dum, ni som gjort den är idioter", rule: null, createdAt: "2026-12-15T09:12:00Z", hidden: { reason: "bullying", note: "Inget svar på frågan.", at: "2026-12-15T10:00:00Z" } },
    { id: "t3", text: "Att det finns någon där som visar hur man gör,\nså man inte känner sig dum.", rule: null, createdAt: "2026-12-14T20:45:00Z", hidden: null },
  ],
  visibleTexts: 3,
  page: 0,
  hasMore: false,
};

const multiResults: PostResults = {
  post: { ...modPosts[3], options: multi.options, scaleLow: null, scaleHigh: null },
  counts: [31, 18, 22, 40, 9],
  respondents: 58,
  texts: [],
  visibleTexts: 0,
  page: 0,
  hasMore: false,
};

/** Dölj and Visa igen on the sample text answers: a sample reply, nothing is saved. */
async function sampleHide(): Promise<PostActionResult> {
  await new Promise((r) => setTimeout(r, 500));
  return { ok: true };
}

export function PostsPreviewScreen({ view }: { view: "youth" | "list" | "form" | "new" | "results" | "multi" | "texts" }) {
  const { t } = useI18n();
  const links: [typeof view, string][] = [
    ["youth", "Youth"],
    ["list", "Lista"],
    ["new", "Ny"],
    ["form", "Redigera"],
    ["results", "Resultat"],
    ["multi", "Flerval"],
    ["texts", "Textsvar"],
  ];
  const nav = (
    <nav className="mb-4 flex flex-wrap gap-3 text-[14px] font-bold">
      {links.map(([v, label]) => (
        <Link key={v} href={`/dev/questions?vy=${v}`} aria-current={v === view ? "page" : undefined} className={v === view ? "text-ink" : "text-primary underline"}>
          {label}
        </Link>
      ))}
    </nav>
  );

  if (view !== "youth") {
    return (
      <ModShell
        userId="preview"
        role="admin"
        name="Exempel Moderator"
        queueTotal={6}
        tour={{ page: view === "list" ? "posts" : view === "new" ? "postNew" : null, paths: previewTourPaths }}
      >
        {nav}
        <p className="mb-4 inline-block rounded-full bg-amber-soft px-3 py-1 text-[12px] font-bold text-amber-text">{t("sample")}</p>
        {view === "list" && <ModeratorPostsScreen tab="active" posts={modPosts} counts={{ active: 4, drafts: 1, closed: 3 }} notice={null} />}
        {view === "new" && <ModeratorPostFormScreen post={newPost} />}
        {view === "form" && <ModeratorPostFormScreen post={editPost} />}
        {view === "results" && <ModeratorPostResultsScreen results={choiceResults} isAdmin />}
        {view === "multi" && <ModeratorPostResultsScreen results={multiResults} isAdmin />}
        {view === "texts" && <ModeratorPostResultsScreen results={textResults} isAdmin hide={sampleHide} unhide={sampleHide} />}
      </ModShell>
    );
  }

  return (
    <main className="min-h-dvh bg-page p-6 text-ink">
      <h1 className="mb-1 text-page-title">Questions (phase 8)</h1>
      <ErrorLine className="mb-2" message="Development only. Answers here get a sample reply and are not saved." />
      {nav}
      <div className="flex flex-wrap items-start gap-6">
        <Frame label="1. Frågor, Öppna, with an info post">
          <FakeYouth>
            <QuestionsScreen />
          </FakeYouth>
        </Frame>
        <Frame label="2. One choice (pick one and send)" sheet>
          <AnsweringSheet question={oneLanguage(poll)} />
        </Frame>
        <Frame label="3. Scale (pick and send)" sheet>
          <AnsweringSheet question={oneLanguage(scale)} />
        </Frame>
        <Frame label="4. Text (closes today)" sheet>
          <AnsweringSheet question={oneLanguage(text)} />
        </Frame>
        <Frame label="5. Answered, own answer marked" sheet>
          <AnsweringSheet question={oneLanguage(answered)} />
        </Frame>
        <Frame label="6. Text, answered" sheet>
          <AnsweringSheet question={oneLanguage(answeredText)} />
        </Frame>
        <Frame label="7. Closed, signed out or not answered" sheet>
          <AnsweringSheet question={oneLanguage(closed)} />
        </Frame>
        <Frame label="8. Answered, fewer than 5 answers so far" sheet>
          <AnsweringSheet question={oneLanguage(fewAnswers)} />
        </Frame>
        <Frame label="9. Multiple choice (pick several and send)" sheet>
          <AnsweringSheet question={oneLanguage(multi)} />
        </Frame>
        <Frame label="10. Multiple choice, answered" sheet>
          <AnsweringSheet question={oneLanguage(multiAnswered)} />
        </Frame>
      </div>
    </main>
  );
}
