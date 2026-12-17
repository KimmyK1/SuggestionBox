import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when Idéer opens, while the list loads. */
export default function Loading() {
  return <ModSkeleton kind="list" />;
}
