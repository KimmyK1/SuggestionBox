import type { ReactNode } from "react";
import { cn } from "./cn";

/** Green info box (.info), for example "Vad händer sen?". */
export function InfoBox({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("mt-4 rounded-box border border-success-line bg-success-soft px-3.5 py-[13px] text-info", className)}>
      {label && <b className="mb-0.5 block text-[12.5px] leading-normal font-bold text-primary">{label}</b>}
      {children}
    </div>
  );
}

/** Youth council reply (.reply). */
export function ReplyBox({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("mt-3.5 rounded-box border border-indigo-line bg-indigo-soft px-3.5 py-[13px] text-info text-reply-text", className)}>
      <b className="mb-[3px] block text-[12px] leading-normal font-bold text-indigo">{label}</b>
      {children}
    </div>
  );
}

/** Fact box in the idea detail (.fact). */
export function Fact({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="rounded-fact border border-line bg-fact px-3 py-2.5">
      <b className="block text-fact">{value}</b>
      <span className="text-[13px] leading-normal font-medium text-muted">{label}</span>
    </div>
  );
}
