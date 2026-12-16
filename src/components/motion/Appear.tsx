"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { m } from "motion/react";

/* Shared easing for the youth app (the design file's sheet curve). */
export const EASE_SOFT: [number, number, number, number] = [0.2, 0.85, 0.25, 1];

const noop = () => () => {};

/*
 * False on the server and while the page hydrates, true afterwards. Entrances only play once the page is live,
 * so the server HTML is never sent half transparent (it stays readable before the script loads).
 */
export function useHydrated() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/*
 * A list item that fades up when the list appears (phase 14b). index staggers the items a little; from the
 * ninth item on they come together, so a long list is never slow. With reduced motion only the fade is left.
 */
export function Rise({ index = 0, className, children }: { index?: number; className?: string; children: ReactNode }) {
  const live = useHydrated();
  return (
    <m.div
      className={className}
      initial={live ? { opacity: 0, y: 10 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: EASE_SOFT, delay: Math.min(index, 8) * 0.035 }}
    >
      {children}
    </m.div>
  );
}

const tabOrder: readonly string[] = ["vote", "questions", "events", "mine"];

/*
 * The content of one tab. On a tab change the new content slides in a few pixels from the side of the tab it
 * came from, and fades in (phase 14b). The old content goes at once, so the switch never waits.
 * order: the tabs from left to right (the bottom navigation by default; also used for Swipa / Topplista and
 * På gång / Blev av).
 */
export function TabPane({
  tab,
  order = tabOrder,
  className,
  children,
}: {
  tab: string;
  order?: readonly string[];
  className?: string;
  children: ReactNode;
}) {
  const live = useHydrated();
  const [last, setLast] = useState(tab);
  const [from, setFrom] = useState(0);
  if (last !== tab) {
    setFrom(order.indexOf(tab) > order.indexOf(last) ? 1 : -1);
    setLast(tab);
  }
  return (
    <m.div
      key={tab}
      className={className}
      initial={live ? { opacity: 0, x: from * 16 } : false}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.28, ease: EASE_SOFT }}
    >
      {children}
    </m.div>
  );
}
