import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when a question or post opens for editing, while it loads. */
export default function Loading() {
  return <ModSkeleton kind="form" />;
}
