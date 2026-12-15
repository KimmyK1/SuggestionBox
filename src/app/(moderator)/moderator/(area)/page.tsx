import { redirect } from "next/navigation";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { requireStaffPage } from "@/server/moderator/guard";

export default async function ModeratorHome() {
  await requireStaffPage();
  redirect(moderatorPaths.queue);
}
