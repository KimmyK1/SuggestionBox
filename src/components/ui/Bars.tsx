"use client";

import { useEffect, useState } from "react";
import { cn } from "./cn";

/** Thin progress bar (.bar). Use onColour inside a coloured card. */
export function ProgressBar({
  value,
  onColour,
  fill,
  className,
}: {
  /** 0 to 1 */
  value: number;
  onColour?: boolean;
  /** Custom fill colour, for example the category colour in the leaderboard. */
  fill?: string;
  className?: string;
}) {
  const pct = `${Math.max(0, Math.min(1, value)) * 100}%`;
  return (
    <div className={cn("my-3 mb-2.5 h-1.5 overflow-hidden rounded-full", onColour ? "bg-white/[0.22]" : "bg-bar-track", className)}>
      <i
        className={cn("block h-full rounded-full transition-[width] duration-500 ease-soft", onColour ? "bg-white" : !fill && "bg-amber")}
        style={{ width: pct, background: fill }}
      />
    </div>
  );
}

/** Poll result row (.res). The user's own answer is marked with a check and the primary colour. */
export function ResultBar({ label, value, share, mine }: { label: string; value: string; share: number; mine?: boolean }) {
  // Starts at 0 and grows to its share two frames after mount (as in the design file).
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setGrown(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);
  return (
    <div className="mb-3">
      <div className="mb-1.5 flex justify-between text-[14px] leading-normal font-semibold">
        <span>
          {label}
          {mine && <span className="text-primary"> ✓</span>}
        </span>
        <b className="font-extrabold">{value}</b>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-bar-track">
        <i
          className={cn("block h-full rounded-full transition-[width] duration-700 ease-soft", mine ? "bg-primary" : "bg-result-bar")}
          style={{ width: grown ? `${Math.max(0, Math.min(1, share)) * 100}%` : "0%" }}
        />
      </div>
    </div>
  );
}
