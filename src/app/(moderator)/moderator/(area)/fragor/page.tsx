import { ModeratorPostsScreen } from "@/components/screens/ModeratorPostsScreen";
import { getTranslator } from "@/i18n/server";
import { postTabFromSlug } from "@/lib/posts";
import { requireStaffPage } from "@/server/moderator/guard";
import { getPosts } from "@/server/moderator/postsData";

/* Frågor och inlägg (brief 5.15 point 4): the list, one tab at a time. */
export default async function ModeratorPostsPage({ searchParams }: PageProps<"/moderator/fragor">) {
  const staff = await requireStaffPage();
  const { flik, klart } = await searchParams;
  const tab = postTabFromSlug(typeof flik === "string" ? flik : undefined);
  const [{ posts, counts }, { t }] = await Promise.all([getPosts(staff, tab), getTranslator()]);
  const notice = klart === "publicerad" ? t("mod.posts.done.published") : klart === "sparad" ? t("mod.posts.done.saved") : null;
  return <ModeratorPostsScreen tab={tab} posts={posts} counts={counts} notice={notice} />;
}
