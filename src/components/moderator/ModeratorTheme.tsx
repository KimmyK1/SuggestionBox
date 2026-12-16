"use client";

import { useLayoutEffect } from "react";
import { savedTheme, setThemeAttribute, startTheme } from "@/components/ui/theme";

/*
 * The moderator area is always light (owner, phase 14). A full page load is already light
 * from the boot script; this covers moving here from another page in the same visit, and
 * gives the youth app its own theme back when leaving.
 */
export function ModeratorTheme() {
  useLayoutEffect(() => {
    setThemeAttribute("light");
    return () => setThemeAttribute(startTheme(window.location.pathname, savedTheme()));
  }, []);
  return null;
}
