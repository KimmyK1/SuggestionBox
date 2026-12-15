import { ModeratorQueueScreen } from "@/components/screens/ModeratorQueueScreen";
import { queueTabFromSlug } from "@/lib/moderator";
import { getQueue } from "@/server/moderator/data";
import { requireStaffPage } from "@/server/moderator/guard";

/* Kö (brief 5.15): tabs Ej granskat, Pausade and Anmälda. The tab is in the URL (?flik=pausade). */
export default async function ModeratorQueuePage({ searchParams }: PageProps<"/moderator/ko">) {
  const staff = await requireStaffPage();
  const { flik } = await searchParams;
  const queue = await getQueue(staff, queueTabFromSlug(typeof flik === "string" ? flik : undefined));
  return <ModeratorQueueScreen queue={queue} />;
}
