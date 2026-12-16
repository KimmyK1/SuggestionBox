import { ModeratorDuplicatesScreen } from "@/components/screens/ModeratorDuplicatesScreen";
import { ModeratorQueueScreen } from "@/components/screens/ModeratorQueueScreen";
import { duplicatesSlug, queueTabFromSlug } from "@/lib/moderator";
import { getDuplicates, getQueue, getQueueCounts } from "@/server/moderator/data";
import { requireStaffPage } from "@/server/moderator/guard";

/*
 * Kö (brief 5.9, 5.15): tabs Ej granskat, Pausade, Anmälda and Dubbletter. The tab is in the URL (?flik=pausade).
 * Duplicate suggestions are computed only when their tab is open (plan N1-28).
 */
export default async function ModeratorQueuePage({ searchParams }: PageProps<"/moderator/ko">) {
  const staff = await requireStaffPage();
  const { flik } = await searchParams;
  const slug = typeof flik === "string" ? flik : undefined;
  if (slug === duplicatesSlug) {
    const [counts, duplicates] = await Promise.all([getQueueCounts(staff), getDuplicates(staff)]);
    return (
      <ModeratorDuplicatesScreen
        data={duplicates}
        counts={{ ...counts, duplicates: duplicates.groups.length }}
        isAdmin={staff.role === "admin"}
      />
    );
  }
  const queue = await getQueue(staff, queueTabFromSlug(slug));
  return <ModeratorQueueScreen queue={queue} />;
}
