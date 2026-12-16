import type { Metadata } from "next";
import { UnsubscribeScreen } from "@/components/screens/UnsubscribeScreen";

/*
 * Avsluta prenumeration (brief 5.14, plan P1-9): opened from the link in every email, no sign-in.
 * Opening the page changes nothing; the button does (link checkers in email programs open links).
 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function UnsubscribePage({ searchParams }: PageProps<"/mejl/avsluta">) {
  const { t, l } = await searchParams;
  return (
    <UnsubscribeScreen
      token={typeof t === "string" ? t : null}
      lang={l === "en" || l === "sv" ? l : null}
    />
  );
}
