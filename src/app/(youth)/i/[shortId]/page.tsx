import { notFound, redirect } from "next/navigation";
import { OpenIdea } from "@/components/youth/OpenIdea";
import { RemovedIdea } from "@/components/youth/RemovedIdea";
import { getIdeaByShortId, resolveIdeaLink } from "@/server/youth/data";

/*
 * Direct link to an idea: the app opens with the idea detail on top of the Rösta tab.
 * A removed idea shows "Den här idén har tagits bort." without the reason (brief 5.4).
 * A merged idea redirects to the idea it was merged into, which shows a short note (brief 5.4, plan N1-23).
 */
export default async function IdeaPage({ params, searchParams }: PageProps<"/i/[shortId]">) {
  const { shortId } = await params;
  const merged = (await searchParams).ihop === "1";
  const idea = await getIdeaByShortId(shortId);
  if (idea) return <OpenIdea idea={idea} mergedNote={merged} />;
  const link = await resolveIdeaLink(shortId);
  if (link?.kind === "merged") redirect(`/i/${encodeURIComponent(link.shortId)}?ihop=1`);
  if (link?.kind === "removed") return <RemovedIdea />;
  notFound();
}
