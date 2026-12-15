"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { ModShell } from "@/components/moderator/ModShell";
import type { QueueData, QueueIdea, QueueTab } from "@/lib/moderator";
import { ModeratorQueueScreen } from "./ModeratorQueueScreen";

/*
 * Development only (/dev/moderator): the moderator frame and queue with sample rows, for review before
 * polishing. The buttons call the real server actions, which refuse without a moderator session: look, do not press.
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
};

const samples: Record<QueueTab, QueueIdea[]> = {
  unreviewed: [
    base,
    { ...base, id: "00000000-0000-4000-8000-000000000102", title: "Öppna fritidsgården på söndagar", description: null, category: "social", place: "mariehall", authorHandle: "B07C", createdAt: "2026-12-15T10:40:00Z" },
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

export function ModeratorPreviewScreen({ tab }: { tab: QueueTab }) {
  const { t } = useI18n();
  const queue: QueueData = {
    tab,
    items: samples[tab],
    counts: { unreviewed: 3, held: 2, reported: 1 },
  };
  return (
    <ModShell role="admin" name="Exempel Moderator" queueTotal={6}>
      <p className="mb-4 inline-block rounded-full bg-amber-soft px-3 py-1 text-[12px] font-bold text-amber-text">{t("sample")}</p>
      <ModeratorQueueScreen queue={queue} basePath="/dev/moderator" />
    </ModShell>
  );
}
