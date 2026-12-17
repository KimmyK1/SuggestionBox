import { notFound } from "next/navigation";
import { ModeratorPreviewScreen } from "@/components/screens/ModeratorPreviewScreen";
import { duplicatesSlug, queueTabFromSlug } from "@/lib/moderator";
import { parsePeriod } from "@/lib/stats";

/*
 * Development only: the moderator queue with sample rows (phase 6) and the Dubbletter tab (phase 7, ?flik=dubbletter),
 * Idéer (?flik=ideer) and Månadens topp 5 (?flik=topp5) from phase 9, Events (?flik=events) from phase 10, Statistik
 * (?flik=statistik, &period=manader for 12 months) from phase 11, Datarensning on the admin page (?flik=rensning) from phase 12,
 * for review before polishing. Phase 16: Logg (?flik=logg), Admin (?flik=admin) and the loading skeletons
 * (?flik=laddar), so the whole moderator tour can be walked here. 404 in production.
 */
export default async function ModeratorPreviewPage({ searchParams }: PageProps<"/dev/moderator">) {
  if (process.env.NODE_ENV === "production") notFound();
  const { flik, period } = await searchParams;
  const slug = typeof flik === "string" ? flik : undefined;
  const tab =
    slug === duplicatesSlug
      ? "duplicates"
      : slug === "ideer"
        ? "ideas"
        : slug === "topp5"
          ? "top"
          : slug === "events"
            ? "events"
            : slug === "statistik"
              ? "stats"
              : slug === "rensning"
                ? "retention"
                : slug === "logg"
                  ? "log"
                  : slug === "admin"
                    ? "admin"
                    : slug === "laddar"
                      ? "loading"
                      : queueTabFromSlug(slug);
  return <ModeratorPreviewScreen tab={tab} period={parsePeriod(period)} />;
}
