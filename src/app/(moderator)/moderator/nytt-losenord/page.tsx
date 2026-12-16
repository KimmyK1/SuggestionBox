import { ModeratorSignInScreen } from "@/components/screens/ModeratorSignInScreen";
import { guardOpenPage } from "@/server/moderator/guard";

/*
 * New password page (decision P6-2, plan P1-10). The "Reset password" email links here with a one-time token.
 * The token is only used when the person presses Fortsätt (see acceptRecovery), never on page load.
 */
export default async function ModeratorResetPasswordPage({ searchParams }: PageProps<"/moderator/nytt-losenord">) {
  await guardOpenPage();
  const { token_hash: token } = await searchParams;
  return <ModeratorSignInScreen mode="reset" initial="reset" tokenHash={typeof token === "string" ? token : null} />;
}
