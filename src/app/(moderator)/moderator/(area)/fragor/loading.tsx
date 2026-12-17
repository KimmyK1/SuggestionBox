import { ModSkeleton } from "@/components/moderator/ModSkeleton";

/* Shown at once when Frågor och inlägg opens, while the list loads. */
export default function Loading() {
  return <ModSkeleton kind="listAction" />;
}
