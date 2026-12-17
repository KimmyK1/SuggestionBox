import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when Kö opens, while the queue loads (prefetched by the sidebar link). */
export default function Loading() {
  return <ModSkeleton kind="queue" />;
}
