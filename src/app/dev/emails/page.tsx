import { notFound } from "next/navigation";
import { EmailPreviewScreen } from "@/components/screens/EmailPreviewScreen";

/*
 * Development only (phases 9 and 10): the status digest and the event invite in Swedish and English, the Notiser
 * sheet, the unsubscribe page, the invite answer page and a dry run of the sender. Nothing here sends an email.
 * 404 in production.
 */
export default function EmailPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <EmailPreviewScreen />;
}
