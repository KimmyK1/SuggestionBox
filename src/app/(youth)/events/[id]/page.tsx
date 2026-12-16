import type { Metadata } from "next";
import { OpenEvent } from "@/components/youth/OpenEvent";
import { getTranslator } from "@/i18n/server";
import { getPublicEventTitle } from "@/server/youth/data";

/*
 * Shared link to an event (phase 14): the app opens on Events with the event in view. Works signed out.
 * The page title names the event so the link preview in a chat shows it.
 */
export async function generateMetadata({ params }: PageProps<"/events/[id]">): Promise<Metadata> {
  const { id } = await params;
  const [{ t }, title] = await Promise.all([getTranslator(), getPublicEventTitle(id)]);
  if (!title) return {};
  return { title: `${title} · ${t("app.name")}`, openGraph: { title, siteName: t("app.name") } };
}

export default async function EventPage({ params }: PageProps<"/events/[id]">) {
  const { id } = await params;
  return <OpenEvent eventId={id} />;
}
