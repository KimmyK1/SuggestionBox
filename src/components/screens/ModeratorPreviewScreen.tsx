"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { ModShell } from "@/components/moderator/ModShell";
import type { DuplicateIdea, DuplicatesData, MergeSearchResult, QueueData, QueueIdea, QueueTab } from "@/lib/moderator";
import { ModeratorDuplicatesScreen } from "./ModeratorDuplicatesScreen";
import { ModeratorQueueScreen } from "./ModeratorQueueScreen";

/*
 * Development only (/dev/moderator): the moderator frame and queue with sample rows (phase 6) and the
 * Dubbletter tab and Slå ihop dialog (phase 7), for review before polishing. The dialog search uses sample
 * results; the other buttons call the real server actions, which refuse without a moderator session: look, do not press.
 */

const base: QueueIdea = {
  id: "00000000-0000-4000-8000-000000000101",
  shortId: "preview1",
  title: "Grillplats i parken",
  description: "Det finns inget ställe att grilla på i Bromma. En grillplats i parken vore perfekt på sommaren.",
  category: "ute",
  place: "parken",
  status: "new",
  visibility: "public",
  heldRule: null,
  authorHandle: "4F9A",
  createdAt: "2026-12-15T09:12:00Z",
  reviewed: false,
  reports: [],
  mergedCount: 0,
};

const samples: Record<QueueTab, QueueIdea[]> = {
  unreviewed: [
    base,
    { ...base, id: "00000000-0000-4000-8000-000000000102", title: "Öppna fritidsgården på söndagar", description: null, category: "social", place: "mariehall", authorHandle: "B07C", createdAt: "2026-12-15T10:40:00Z", mergedCount: 2 },
    { ...base, id: "00000000-0000-4000-8000-000000000103", title: "Fler cykelställ vid Brommaplan", description: "Det är alltid fullt efter skolan.", category: "transport", place: "brommaplan", authorHandle: null, createdAt: "2026-12-15T11:05:00Z" },
  ],
  held: [
    { ...base, id: "00000000-0000-4000-8000-000000000104", title: "Fotbollslag för tjejer", description: "Ring mig på 070 123 45 67 om du vill vara med!", category: "sport", visibility: "held", heldRule: "phone", authorHandle: "E21D" },
    { ...base, id: "00000000-0000-4000-8000-000000000105", title: "Kolla in vår sida insta.se/brommadans", description: null, category: "kultur", visibility: "held", heldRule: "link", authorHandle: "77AA" },
  ],
  reported: [
    {
      ...base,
      id: "00000000-0000-4000-8000-000000000106",
      title: "Stäng skolan för alltid",
      description: null,
      category: "skola",
      place: null,
      reviewed: true,
      reports: [
        { handle: "C3F0", reason: "not_an_idea", createdAt: "2026-12-15T12:00:00Z" },
        { handle: "9D12", reason: null, createdAt: "2026-12-15T11:00:00Z" },
      ],
    },
  ],
};

const idea = (n: number, patch: Partial<DuplicateIdea>): DuplicateIdea => ({
  id: `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`,
  shortId: `dup${n}`,
  title: "",
  description: null,
  category: "sport",
  status: "new",
  authorHandle: "A1B2",
  postedAt: "2026-12-10T15:00:00Z",
  totalVotes: 0,
  inTopNow: false,
  ...patch,
});

const bowling = idea(1, { title: "Bowlingkväll för unga", description: "En kväll i månaden med billig bowling för oss under 18.", totalVotes: 14, inTopNow: true, authorHandle: "4F9A", postedAt: "2026-12-02T18:20:00Z" });
const bowling2 = idea(2, { title: "Bowla på fredagar", description: "Kan fritidsgården boka bowlinghallen på fredagar?", totalVotes: 6, authorHandle: "B07C", postedAt: "2026-12-09T12:10:00Z" });
const bowling3 = idea(3, { title: "Bowling med kompisar", description: null, totalVotes: 1, authorHandle: null, postedAt: "2026-12-14T16:45:00Z" });
const skate = idea(4, { title: "Skatepark vid Brommaplan", description: "En riktig skatepark med ramper.", category: "ute", status: "sent_to_council", totalVotes: 31, authorHandle: "E21D", postedAt: "2026-10-28T10:00:00Z" });
const skate2 = idea(5, { title: "Bygg en skateramp", description: "Gärna nära tunnelbanan.", category: "ute", totalVotes: 3, authorHandle: "77AA", postedAt: "2026-12-13T09:30:00Z" });
const wifi = idea(6, { title: "Gratis wifi i parken", description: null, category: "tech", totalVotes: 2, authorHandle: "C3F0" });

const duplicates: DuplicatesData = {
  groups: [
    { key: "g1", similarity: 0.71, main: bowling, members: [bowling2, bowling3], combinedVotes: 19 },
    { key: "g2", similarity: 0.48, main: skate, members: [skate2], combinedVotes: 33 },
  ],
  recentMerges: [
    {
      id: "00000000-0000-4000-8000-000000000301",
      decidedAt: "2026-12-14T13:05:00Z",
      decidedBy: "Exempel Moderator",
      main: { title: "Längre öppettider på biblioteket", shortId: "lib1" },
      others: [{ title: "Biblioteket borde stänga senare", shortId: "lib2" }],
      undoUntil: "2026-12-21T13:05:00Z",
    },
  ],
};

/** Sample answer for the Slå ihop dialog: the row idea and three similar ideas. */
async function sampleSearch(input: { ideaId: string; query: string }): Promise<MergeSearchResult> {
  await new Promise((r) => setTimeout(r, 300));
  const row = [...samples.unreviewed, ...samples.reported].find((i) => i.id === input.ideaId) ?? base;
  const source = idea(9, { id: row.id, shortId: row.shortId, title: row.title, description: row.description, category: row.category, totalVotes: 4, authorHandle: row.authorHandle, postedAt: row.createdAt });
  const all = [skate, wifi, bowling2];
  const q = input.query.toLowerCase();
  return { ok: true, source, ideas: q ? all.filter((i) => i.title.toLowerCase().includes(q)) : all };
}

export function ModeratorPreviewScreen({ tab }: { tab: QueueTab | "duplicates" }) {
  const { t } = useI18n();
  const counts = { unreviewed: 3, held: 2, reported: 1, duplicates: null };
  return (
    <ModShell role="admin" name="Exempel Moderator" queueTotal={6}>
      <p className="mb-4 inline-block rounded-full bg-amber-soft px-3 py-1 text-[12px] font-bold text-amber-text">{t("sample")}</p>
      {tab === "duplicates" ? (
        <ModeratorDuplicatesScreen data={duplicates} counts={{ ...counts, duplicates: duplicates.groups.length }} isAdmin basePath="/dev/moderator" />
      ) : (
        <ModeratorQueueScreen queue={{ tab, items: samples[tab], counts } satisfies QueueData} basePath="/dev/moderator" search={sampleSearch} />
      )}
    </ModShell>
  );
}
