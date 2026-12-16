import { ModeratorTopFiveScreen } from "@/components/screens/ModeratorTopFiveScreen";
import { getTopFive } from "@/server/moderator/ideasData";
import { requireStaffPage } from "@/server/moderator/guard";

/* Månadens topp 5 (brief 5.15 point 3, plan P1-4): send each closed month's top 5 to the youth council once. */
export default async function ModeratorTopFivePage() {
  const staff = await requireStaffPage();
  const data = await getTopFive(staff);
  return <ModeratorTopFiveScreen data={data} />;
}
