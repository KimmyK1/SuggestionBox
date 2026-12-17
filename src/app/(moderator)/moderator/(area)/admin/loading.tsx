import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when Admin opens, while the staff list loads. */
export default function Loading() {
  return <ModSkeleton kind="list" />;
}
