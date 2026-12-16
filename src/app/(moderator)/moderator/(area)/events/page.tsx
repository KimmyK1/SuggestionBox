import { ModeratorEventsScreen } from "@/components/screens/ModeratorEventsScreen";
import { getEvents } from "@/server/moderator/eventsData";
import { requireStaffPage } from "@/server/moderator/guard";

/* Events (brief 5.15 point 5, plan section Q). "?ide=<id>" opens Nytt event with that idea picked (from Idéer). */
export default async function ModeratorEventsPage({ searchParams }: PageProps<"/moderator/events">) {
  const staff = await requireStaffPage();
  const { ide } = await searchParams;
  const data = await getEvents(staff, typeof ide === "string" ? ide : null);
  return <ModeratorEventsScreen data={data} />;
}
