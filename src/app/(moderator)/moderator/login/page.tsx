import { redirect } from "next/navigation";
import { ModeratorSignInScreen } from "@/components/screens/ModeratorSignInScreen";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { signInPageAccess } from "@/server/moderator/guard";

/* Moderator sign-in (brief 5.15). A youth account gets a 404 here too; signed-in staff go straight on. */
export default async function ModeratorLoginPage() {
  const access = await signInPageAccess();
  if (access === "allow") redirect(moderatorPaths.queue);
  return <ModeratorSignInScreen mode="signIn" initial={access === "secondFactor" ? "secondFactor" : "email"} />;
}
