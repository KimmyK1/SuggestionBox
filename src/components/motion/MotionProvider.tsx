"use client";

import type { ReactNode } from "react";
import { LazyMotion, MotionConfig } from "motion/react";

const loadFeatures = () => import("./features").then((mod) => mod.default);

/*
 * Motion for the youth app (phase 14b). LazyMotion with strict: only the small m components are allowed, and the
 * animation features load in their own chunk. reducedMotion "user": when the device asks for reduced motion,
 * Motion drops movement and keeps fades. The swipe deck reads the same setting for its own animations.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
