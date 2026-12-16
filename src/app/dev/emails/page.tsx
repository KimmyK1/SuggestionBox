import { notFound } from "next/navigation";
import { EmailPreviewScreen } from "@/components/screens/EmailPreviewScreen";

/*
 * Development only (phase 9): the status digest in Swedish and English, the Notiser sheet, the unsubscribe page
 * and a dry run of the sender. Nothing here sends an email. 404 in production.
 */
export default function EmailPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <EmailPreviewScreen />;
}
