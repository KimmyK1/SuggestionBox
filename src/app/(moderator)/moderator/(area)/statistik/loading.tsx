import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when Statistik opens, while the numbers load. */
export default function Loading() {
  return <ModSkeleton kind="stats" />;
}
