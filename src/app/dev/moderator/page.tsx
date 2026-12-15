import { notFound } from "next/navigation";
import { ModeratorPreviewScreen } from "@/components/screens/ModeratorPreviewScreen";
import { queueTabFromSlug } from "@/lib/moderator";

/* Development only: the moderator queue with sample rows (phase 6), for review before polishing. 404 in production. */
export default async function ModeratorPreviewPage({ searchParams }: PageProps<"/dev/moderator">) {
  if (process.env.NODE_ENV === "production") notFound();
  const { flik } = await searchParams;
  return <ModeratorPreviewScreen tab={queueTabFromSlug(typeof flik === "string" ? flik : undefined)} />;
}
