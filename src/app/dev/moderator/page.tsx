import { notFound } from "next/navigation";
import { ModeratorPreviewScreen } from "@/components/screens/ModeratorPreviewScreen";
import { duplicatesSlug, queueTabFromSlug } from "@/lib/moderator";

/*
 * Development only: the moderator queue with sample rows (phase 6) and the Dubbletter tab (phase 7, ?flik=dubbletter),
 * for review before polishing. 404 in production.
 */
export default async function ModeratorPreviewPage({ searchParams }: PageProps<"/dev/moderator">) {
  if (process.env.NODE_ENV === "production") notFound();
  const { flik } = await searchParams;
  const slug = typeof flik === "string" ? flik : undefined;
  return <ModeratorPreviewScreen tab={slug === duplicatesSlug ? "duplicates" : queueTabFromSlug(slug)} />;
}
