import { notFound } from "next/navigation";
import { z } from "zod";
import { ModeratorPostFormScreen } from "@/components/screens/ModeratorPostFormScreen";
import { requireStaffPage } from "@/server/moderator/guard";
import { getEditablePost } from "@/server/moderator/postsData";

/* Edit a question, poll or info post. What may no longer change is read only (plan O1-10 to O1-12). */
export default async function EditPostPage({ params }: PageProps<"/moderator/fragor/[id]">) {
  const staff = await requireStaffPage();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const post = await getEditablePost(staff, id);
  if (!post) notFound();
  // The key resets the form when the page data changes (after a refresh).
  return <ModeratorPostFormScreen key={JSON.stringify(post)} post={post} />;
}
