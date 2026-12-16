import { notFound } from "next/navigation";
import { z } from "zod";
import { ModeratorPostResultsScreen } from "@/components/screens/ModeratorPostResultsScreen";
import { requireStaffPage } from "@/server/moderator/guard";
import { getPostResults } from "@/server/moderator/postsData";

/* Results of a question: counts, and text answers for moderators only (brief 5.10, decision Q30). */
export default async function PostResultsPage({ params, searchParams }: PageProps<"/moderator/fragor/[id]/svar">) {
  const staff = await requireStaffPage();
  const [{ id }, { sida }] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const page = Math.min(Math.max(Number.parseInt(typeof sida === "string" ? sida : "0", 10) || 0, 0), 10000);
  const results = await getPostResults(staff, id, page);
  if (!results) notFound();
  return <ModeratorPostResultsScreen results={results} isAdmin={staff.role === "admin"} />;
}
