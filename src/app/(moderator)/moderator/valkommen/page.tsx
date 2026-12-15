import { ModeratorSignInScreen } from "@/components/screens/ModeratorSignInScreen";
import { guardOpenPage } from "@/server/moderator/guard";

/*
 * Welcome page for invited moderators (brief 5.15). The invite email links here with a one-time token.
 * The token is only used when the person presses Fortsätt (see acceptInvite), never on page load.
 */
export default async function ModeratorWelcomePage({ searchParams }: PageProps<"/moderator/valkommen">) {
  await guardOpenPage();
  const { token_hash: token } = await searchParams;
  return <ModeratorSignInScreen mode="welcome" initial="invite" tokenHash={typeof token === "string" ? token : null} />;
}
