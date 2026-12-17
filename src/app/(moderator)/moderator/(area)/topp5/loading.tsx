import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when Månadens topp 5 opens, while the months load. */
export default function Loading() {
  return <ModSkeleton kind="list" />;
}
