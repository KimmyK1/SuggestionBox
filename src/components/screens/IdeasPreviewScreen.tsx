"use client";

import { useEffect, useState, type ReactNode } from "react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { celebrate, installCelebrations, type Celebration } from "@/components/motion/celebrate";
import { Button } from "@/components/ui/Button";
import { ErrorLine } from "@/components/ui/Fields";
import { MyIdeaCard } from "@/components/youth/MyIdeaCard";
import { emptyDraft, type IdeaDraft, type MyIdea, type SimilarIdea } from "@/lib/ideas";
import { YouthContext, type YouthContextValue } from "@/components/youth/YouthContext";
import type { IdeaItem } from "@/lib/youth";
import { DeleteIdeaSheet } from "./DeleteIdeaSheet";
import { IdeaDetailSheet } from "./IdeaDetailSheet";
import { VoteScreen } from "./VoteScreen";
import { NewIdeaSheet } from "./NewIdeaSheet";
import { ReportSheet } from "./ReportSheet";

/*
 * Development only (/dev/ideas): the New idea sheet, the Mina idéer card states and the delete confirmation,
 * for review before polishing. "Posta" and "Ta bort idén" call the real server actions: look, do not press.
 */

function Frame({ label, full, children }: { label: string; full?: boolean; children: ReactNode }) {
  return (
    <figure className="m-0">
      <figcaption className="mb-2 text-label text-muted">{label}</figcaption>
      <div className="relative h-[844px] w-[390px] overflow-hidden rounded-[24px] border border-line bg-bg">
        <div className="absolute inset-0 bg-scrim" />
        <div
          className={`absolute inset-x-0 bottom-0 flex flex-col rounded-t-sheet bg-sheet shadow-(--shadow-sheet) ${full ? "top-0" : "max-h-[91%]"}`}
        >
          {children}
        </div>
      </div>
    </figure>
  );
}

const base: MyIdea = {
  id: "00000000-0000-4000-8000-000000000001",
  shortId: "preview1",
  title: "Grillplats i parken",
  description: null,
  category: "ute",
  place: "parken",
  status: "new",
  statusReason: null,
  councilReply: null,
  handledBy: null,
  outcome: null,
  statusChangedAt: null,
  postedAt: "2026-12-15T10:00:00Z",
  totalVotes: 0,
  cycle: null,
  isSeed: false,
  visibility: "public",
  removedReason: null,
  merge: null,
};

const samples: MyIdea[] = [
  base,
  { ...base, id: "2", title: "Ring mig på 070 123 45 67 om fotbollen", category: "sport", visibility: "held" },
  { ...base, id: "3", title: "Öppna fritidsgården på söndagar", category: "social", status: "sent_to_council", handledBy: "mariehalls_fritidsgard", councilReply: { sv: "Vi provar söndagsöppet under våren.", en: "We will try Sunday opening this spring." } },
  { ...base, id: "4", title: "Wifi i parken vid Brommaplan", category: "tech", status: "not_now" },
  { ...base, id: "5", title: "Det här var elakt", category: "annat", visibility: "removed", removedReason: "bullying" },
  {
    ...base,
    id: "6",
    title: "Bowla på fredagar",
    category: "sport",
    merge: { kept: { ...base, id: "7", shortId: "kept1", title: "Bowlingkväll för unga", category: "sport", status: "under_review", totalVotes: 19 } },
  },
];

const similarSamples: SimilarIdea[] = [
  { ...base, id: "8", shortId: "sim1", title: "Bowlingkväll för unga", description: "En kväll i månaden med billig bowling för oss under 18.", category: "sport", totalVotes: 14, voted: false },
  { ...base, id: "9", shortId: "sim2", title: "Bowla på fredagar", description: null, category: "sport", totalVotes: 6, voted: true },
];

const sampleVote = async () => {
  await new Promise((r) => setTimeout(r, 400));
  return true;
};

const noop = () => {};

/* Phase 15: the idea detail with who handles it. Only what the detail reads is filled in; its buttons do nothing. */
const detailContext = {
  closeSheet: noop,
  data: { competing: [], madeIt: [], notNow: [], events: [] },
  openEvent: noop,
  signedIn: false,
  whenSignedIn: noop,
  voted: () => false,
  live: (idea: IdeaItem) => idea,
  setVote: noop,
  openReport: noop,
  reported: () => false,
  myIdeas: null,
  toast: noop,
} as unknown as YouthContextValue;

/* Phase 15: Topplista with real ideas first and sample ideas in their own section at the end. */
const ranked = (id: string, title: string, counted: number, rank: number, eligible: boolean, isSeed: boolean): IdeaItem => ({
  ...base,
  id,
  shortId: id,
  title,
  totalVotes: counted,
  cycle: { counted, rank, eligible },
  isSeed,
});
const boardContext = {
  ...(detailContext as object),
  voteMode: "board",
  goTab: noop,
  openDetail: noop,
  openNewIdea: noop,
  data: {
    cycle: { daysLeft: 16, topN: 5, minVotes: 10, leaderVotes: 48, cutoffVotes: null },
    competing: [
      ranked("r1", "Längre öppet i sporthallen", 23, 1, true, false),
      ranked("r2", "Fler soptunnor vid Brommaplan", 11, 2, true, false),
      ranked("r3", "Matlagningskurs på fritidsgården", 4, 3, false, false),
      ranked("s1", "Senare bussar hem från Brommaplan på helger", 48, 4, false, true),
      ranked("s2", "Replokal med trummor på fritidsgården", 37, 5, false, true),
    ],
  },
} as unknown as YouthContextValue;

const handledSamples: IdeaItem[] = [
  { ...base, id: "h1", shortId: "h1", title: "Fler bänkar i parken", category: "ute", status: "sent_to_council", handledBy: "parkavdelningen", councilReply: { sv: "Vi ställer ut fem nya bänkar i april.", en: "We will put out five new benches in April." } },
  { ...base, id: "h2", shortId: "h2", title: "Prova på klättring", category: "sport", status: "accepted", handledBy: "annat" },
  { ...base, id: "h3", shortId: "h3", title: "Längre öppet på fredagar", category: "social", status: "sent_to_council", handledBy: null },
];

export function IdeasPreviewScreen() {
  const [draft, setDraft] = useState<IdeaDraft>(emptyDraft);
  const [linked, setLinked] = useState<IdeaDraft>({ ...emptyDraft, promptId: "q" });
  useEffect(() => installCelebrations(), []);
  return (
    <MotionProvider>
      <main className="min-h-dvh bg-page p-6 text-ink">
        <h1 className="mb-1 text-page-title">Posting ideas (phase 4)</h1>
        <ErrorLine className="mb-4" message="Development only. Posta and Ta bort call the real server actions: look, do not press." />
        {/* Phase 14b step 3: the celebrations, without posting, voting or answering for real. */}
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <span className="text-label text-muted">Celebrations (tap here, the small ones start where you tap):</span>
          {(["post", "vote", "answer"] satisfies Celebration[]).map((kind) => (
            <Button key={kind} small variant="secondary" onClick={() => celebrate(kind)}>
              {kind === "post" ? "Posted an idea" : kind === "vote" ? "Voted" : "Answered a poll"}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-start gap-6">
          <Frame label="1. Ny idé (+)" full>
            <NewIdeaSheet
              draft={draft}
              onDraft={setDraft}
              question={null}
              onClose={noop}
              onPosted={noop}
              onSeeMine={noop}
              onSignedOut={noop}
              toast={noop}
            />
          </Frame>
          <Frame label="2. Ny idé från Svara" full>
            <NewIdeaSheet
              draft={linked}
              onDraft={setLinked}
              question={{
                id: "q",
                kind: "council_question",
                source: "council",
                title: { sv: "Vad saknas i Bromma på helgerna?", en: "What is missing in Bromma at weekends?" },
                answerType: null,
                options: [],
                scaleLow: null,
                scaleHigh: null,
                whatNext: null,
                estSeconds: 15,
                daysLeft: 3,
                closed: false,
                results: null,
                fewAnswers: false,
                myAnswer: null,
                isSeed: false,
              }}
              onClose={noop}
              onPosted={noop}
              onSeeMine={noop}
              onSignedOut={noop}
              toast={noop}
            />
          </Frame>
          <figure className="m-0 w-[390px]">
            <figcaption className="mb-2 text-label text-muted">3. Mina idéer: kortens lägen</figcaption>
            <div className="rounded-[24px] border border-line bg-bg px-5 py-4">
              {samples.map((idea) => (
                <MyIdeaCard
                  key={idea.id}
                  idea={idea}
                  onOpen={idea.visibility === "public" ? noop : undefined}
                  onDelete={!idea.merge && idea.status === "new" && idea.visibility !== "removed" ? noop : undefined}
                />
              ))}
            </div>
          </figure>
          <YouthContext.Provider value={boardContext}>
            <Frame label="10. Topplista med exempel (fas 15)" full>
              <div className="no-scrollbar overflow-y-auto px-5 pt-4">
                <VoteScreen />
              </div>
            </Frame>
          </YouthContext.Provider>
          <YouthContext.Provider value={detailContext}>
            {handledSamples.map((idea, i) => (
              <Frame key={idea.id} label={`9${"abc"[i]}. Idédetalj, vem som hanterar (fas 15)`} full>
                <IdeaDetailSheet idea={idea} />
              </Frame>
            ))}
          </YouthContext.Provider>
          <Frame label="5. Publicerad" full>
            <NewIdeaSheet draft={emptyDraft} onDraft={noop} question={null} onClose={noop} onPosted={noop} onSeeMine={noop} onSignedOut={noop} toast={noop} initialResult={{ held: false, idea: base }} />
          </Frame>
          <Frame label="6. Pausad" full>
            <NewIdeaSheet draft={emptyDraft} onDraft={noop} question={null} onClose={noop} onPosted={noop} onSeeMine={noop} onSignedOut={noop} toast={noop} initialResult={{ held: true, idea: samples[1] }} />
          </Frame>
          <Frame label="8. Liknande idéer (fas 7)" full>
            <NewIdeaSheet
              draft={{ ...emptyDraft, title: "Bowling för unga", category: "sport" }}
              onDraft={noop}
              question={null}
              onClose={noop}
              onPosted={noop}
              onSeeMine={noop}
              onSignedOut={noop}
              toast={noop}
              onVote={sampleVote}
              initialSimilar={similarSamples}
            />
          </Frame>
          <Frame label="4. Ta bort idén">
            <DeleteIdeaSheet idea={base} onClose={noop} onDeleted={noop} />
          </Frame>
          <Frame label="7. Anmäl idén (fas 6)">
            <ReportSheet idea={samples[2]} onClose={noop} onDone={noop} />
          </Frame>
        </div>
      </main>
    </MotionProvider>
  );
}
