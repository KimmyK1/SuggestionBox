import type { Metadata } from "next";
import { InviteAnswerScreen } from "@/components/screens/InviteAnswerScreen";
import { checkInviteLink, lookupInvite } from "@/server/events/invite";

/*
 * Answer from an event invite (brief 5.14, plan Q1-8): opened from the Ja and Nej links in the email, no sign-in.
 * Opening the page changes nothing; the button does (link checkers in email programs open links).
 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function InviteAnswerPage({ searchParams }: PageProps<"/mejl/svar">) {
  const { t, a, s, l } = await searchParams;
  const link = checkInviteLink(t, a, s);
  const view = await lookupInvite(link);
  return (
    <InviteAnswerScreen
      link={link}
      view={view === "error" ? null : view}
      failed={view === "error"}
      lang={l === "en" || l === "sv" ? l : null}
    />
  );
}
