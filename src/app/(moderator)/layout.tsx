import type { Metadata } from "next";
import { ModeratorTheme } from "@/components/moderator/ModeratorTheme";

/*
 * Moderator area route group (brief 4, 7.5): its own layout, never linked from youth screens.
 * Access is checked in src/proxy.ts and again on the server in every page and server action.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function ModeratorGroupLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ModeratorTheme />
      {children}
    </>
  );
}
