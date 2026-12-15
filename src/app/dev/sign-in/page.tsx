import { notFound } from "next/navigation";
import { SignInPreviewScreen } from "@/components/screens/SignInPreviewScreen";

/* Development only: the new sign-in screens side by side (phase 3). 404 in production. */
export default function SignInPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <SignInPreviewScreen />;
}
