import { notFound } from "next/navigation";
import { OpenIdea } from "@/components/youth/OpenIdea";
import { getIdeaByShortId } from "@/server/youth/data";

/* Direct link to an idea: the app opens with the idea detail on top of the Rösta tab. */
export default async function IdeaPage({ params }: PageProps<"/i/[shortId]">) {
  const { shortId } = await params;
  const idea = await getIdeaByShortId(shortId);
  if (!idea) notFound();
  return <OpenIdea idea={idea} />;
}
