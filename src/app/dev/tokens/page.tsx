import { notFound } from "next/navigation";
import { TokensScreen } from "@/components/screens/TokensScreen";

/* Development only: the design token test page (phase 1). 404 in production. */
export default function TokensPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <TokensScreen />;
}
