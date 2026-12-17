import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when the results of a question open, while they load. */
export default function Loading() {
  return <ModSkeleton kind="list" />;
}
