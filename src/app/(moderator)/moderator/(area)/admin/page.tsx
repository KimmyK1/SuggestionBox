import { ModeratorAdminScreen } from "@/components/screens/ModeratorAdminScreen";
import { getStaff } from "@/server/moderator/data";
import { requireStaffPage } from "@/server/moderator/guard";

/* Admin (brief 5.15): admins only. A moderator gets the same 404 as a youth account. */
export default async function ModeratorAdminPage() {
  const staff = await requireStaffPage({ admin: true });
  const members = await getStaff(staff);
  return <ModeratorAdminScreen members={members} />;
}
