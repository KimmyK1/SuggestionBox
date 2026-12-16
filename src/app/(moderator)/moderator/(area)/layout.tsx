import { ModShell } from "@/components/moderator/ModShell";
import { getQueueTotal } from "@/server/moderator/data";
import { requireStaffPage } from "@/server/moderator/guard";

/*
 * Frame of the moderator pages. The check here only decides what the frame shows: every page below
 * checks again itself, because a layout does not re-run for every page and does not protect it.
 */
export default async function ModeratorAreaLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaffPage();
  const queueTotal = await getQueueTotal(staff).catch(() => 0);
  return (
    <ModShell userId={staff.userId} role={staff.role} name={staff.displayName} queueTotal={queueTotal}>
      {children}
    </ModShell>
  );
}
