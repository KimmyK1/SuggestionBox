import { notFound } from "next/navigation";
import { OpenIdea } from "@/components/youth/OpenIdea";
import { RemovedIdea } from "@/components/youth/RemovedIdea";
import { getIdeaByShortId, isRemovedIdea } from "@/server/youth/data";

/*
 * Direct link to an idea: the app opens with the idea detail on top of the Rösta tab.
 * A removed idea shows "Den här idén har tagits bort." without the reason (brief 5.4).
 */
export default async function IdeaPage({ params }: PageProps<"/i/[shortId]">) {
  const { shortId } = await params;
  const idea = await getIdeaByShortId(shortId);
  if (idea) return <OpenIdea idea={idea} />;
  if (await isRemovedIdea(shortId)) return <RemovedIdea />;
  notFound();
}
