import { ModeratorIdeasScreen } from "@/components/screens/ModeratorIdeasScreen";
import { getIdeas, ideaFiltersFrom } from "@/server/moderator/ideasData";
import { requireStaffPage } from "@/server/moderator/guard";

/* Idéer (brief 5.15 point 2, plan P1-1): every idea with search, filters, status and the youth council's reply. */
export default async function ModeratorIdeasPage({ searchParams }: PageProps<"/moderator/ideer">) {
  const staff = await requireStaffPage();
  const data = await getIdeas(staff, ideaFiltersFrom(await searchParams));
  return <ModeratorIdeasScreen data={data} />;
}
