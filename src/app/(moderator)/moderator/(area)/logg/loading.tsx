import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when Logg opens, while the rows load. */
export default function Loading() {
  return <ModSkeleton kind="list" />;
}
