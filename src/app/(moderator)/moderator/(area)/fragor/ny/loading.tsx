import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when a new question or post opens. */
export default function Loading() {
  return <ModSkeleton kind="form" />;
}
