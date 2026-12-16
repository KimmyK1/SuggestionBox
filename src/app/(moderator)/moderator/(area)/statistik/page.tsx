import { ModeratorStatsScreen } from "@/components/screens/ModeratorStatsScreen";
import { parsePeriod } from "@/lib/stats";
import { requireStaffPage } from "@/server/moderator/guard";
import { getStats } from "@/server/moderator/statsData";

/* Statistik (brief 5.15 point 6, plan section R). "?period=manader" shows the last 12 months, otherwise 12 weeks. */
export default async function ModeratorStatsPage({ searchParams }: PageProps<"/moderator/statistik">) {
  const staff = await requireStaffPage();
  const { period } = await searchParams;
  const data = await getStats(staff, parsePeriod(period));
  return <ModeratorStatsScreen data={data} />;
}
