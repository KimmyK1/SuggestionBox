import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when Events opens, while the events load. */
export default function Loading() {
  return <ModSkeleton kind="listAction" />;
}
