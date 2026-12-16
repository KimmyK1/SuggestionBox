import { notFound } from "next/navigation";
import { PostsPreviewScreen } from "@/components/screens/PostsPreviewScreen";

/* Development only: the phase 8 screens (Frågor, the question sheet, Frågor och inlägg) with sample content. 404 in production. */
export default async function QuestionsPreviewPage({ searchParams }: PageProps<"/dev/questions">) {
  if (process.env.NODE_ENV === "production") notFound();
  const { vy } = await searchParams;
  const views = ["youth", "list", "form", "new", "results", "multi", "texts"] as const;
  const view = views.find((v) => v === vy) ?? "youth";
  return <PostsPreviewScreen view={view} />;
}
