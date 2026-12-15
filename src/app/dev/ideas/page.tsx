import { notFound } from "next/navigation";
import { IdeasPreviewScreen } from "@/components/screens/IdeasPreviewScreen";

/* Development only: the posting screens and Mina idéer card states (phase 4). 404 in production. */
export default function IdeasPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <IdeasPreviewScreen />;
}
