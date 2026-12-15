import { ModeratorLogScreen } from "@/components/screens/ModeratorLogScreen";
import { getLog } from "@/server/moderator/data";
import { requireStaffPage } from "@/server/moderator/guard";

/* Moderation log (brief 5.15): every moderator action, newest first. */
export default async function ModeratorLogPage({ searchParams }: PageProps<"/moderator/logg">) {
  const staff = await requireStaffPage();
  const { sida } = await searchParams;
  const page = Math.min(Math.max(Number.parseInt(typeof sida === "string" ? sida : "0", 10) || 0, 0), 10000);
  const log = await getLog(staff, page);
  return <ModeratorLogScreen entries={log.entries} page={page} hasMore={log.hasMore} />;
}
