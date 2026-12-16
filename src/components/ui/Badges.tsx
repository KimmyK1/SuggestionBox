import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { cn } from "./cn";

/**
 * Square date block (.evc .date): the day large, the short month below. Events use the rotating event colours;
 * info posts (phase 14b) pass tinted with their source colour.
 */
export function DateBadge({
  day,
  month,
  color,
  textColor,
  monthColor,
  tinted,
}: {
  day: number | string;
  month: string;
  color: string;
  textColor?: string;
  monthColor?: string;
  /** A soft tint of the colour with the colour as text, instead of a solid fill. */
  tinted?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex h-[58px] w-[54px] flex-none flex-col items-center justify-center gap-1 self-start rounded-date text-[23px] leading-none font-extrabold tracking-[-0.02em] tabular-nums",
        tinted && "tint-14 text-on-tint",
      )}
      style={tinted ? ({ "--cc": color, "--cc-text": textColor } as CSSProperties) : { background: color, color: textColor }}
    >
      {day}
      <small className="text-[10.5px] leading-none font-bold tracking-normal uppercase" style={tinted ? undefined : { color: monthColor }}>
        {month}
      </small>
    </div>
  );
}

/** Amber count badge on a nav icon (.bdg). */
export function NavBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <i className="absolute -top-[5px] -right-[9px] box-content h-[17px] min-w-[17px] rounded-full border-2 border-nav bg-amber px-1 text-center text-[10.5px] leading-[17px] font-extrabold not-italic text-on-amber">
      {count}
    </i>
  );
}

/** Leaderboard rank badge (.li.lbr .pos). Filled for top 5, tinted for the rest. */
export function RankBadge({ rank, color, textColor, top }: { rank: number; color: string; textColor?: string; top?: boolean }) {
  return (
    <span
      style={{ "--cc": color, "--cc-text": textColor } as CSSProperties}
      className={cn(
        "grid h-[30px] w-[30px] flex-none place-items-center rounded-rank text-[14px] leading-normal font-extrabold",
        top ? "bg-[var(--cc)] text-white" : "tint-14 text-on-tint",
      )}
    >
      {rank}
    </span>
  );
}

/** Amber cycle pill (.cyc.pillc). */
export function CyclePill({ children }: { children: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2 self-start rounded-full bg-amber-soft py-1.5 pr-3 pl-2.5 text-[13px] leading-normal font-semibold text-cycle-text [&_b]:text-cycle-bold">
      <i className="h-[7px] w-[7px] flex-none rounded-full bg-amber" />
      <span>{children}</span>
    </div>
  );
}

/** Source dot and name on question cards (.src). */
export function SourceLine({ name, color }: { name: string; color: string }) {
  return (
    <div className="flex items-center gap-2 text-[12.5px] leading-normal font-semibold text-muted">
      <i className="h-2 w-2 flex-none rounded-full" style={{ background: color }} />
      {name}
    </div>
  );
}

/** Dashed indigo cutoff line after place 5 (.cut). */
export function CutLine({ children }: { children: ReactNode }) {
  return (
    <div className="mt-1.5 mb-4 flex items-center gap-2.5 text-[12px] leading-normal font-bold text-indigo before:flex-1 before:border-t before:border-dashed before:border-cut before:content-[''] after:flex-1 after:border-t after:border-dashed after:border-cut after:content-['']">
      {children}
    </div>
  );
}

/** Icon button (.ib), with the icon rotation on hover. "header" is the tinted header version, "sheet" the plain one in sheets. */
export function IconButton({
  className,
  tone = "header",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "header" | "sheet" }) {
  return (
    <button
      type="button"
      className={cn(
        "grid h-10 w-10 flex-none cursor-pointer place-items-center rounded-ib border",
        tone === "header" ? "border-header-btn-line bg-header-btn text-header-btn-ink" : "border-line bg-surface text-ink",
        "transition-[transform,background-color] duration-150 active:scale-[0.94]",
        "[&_svg]:transition-transform [&_svg]:duration-500 [&_svg]:ease-switch hover:[&_svg]:rotate-[40deg]",
        className,
      )}
      {...rest}
    />
  );
}

/** Toast (.toast). Static version for the token page; the live one comes in phase 2. */
export function ToastPill({ children }: { children: ReactNode }) {
  return (
    <div className="max-w-[90%] overflow-hidden rounded-full bg-toast px-4 py-[9px] text-[13px] leading-normal font-semibold text-ellipsis whitespace-nowrap text-on-toast">
      {children}
    </div>
  );
}

/** Sheet grab handle (.grab). */
export function GrabHandle() {
  return <div aria-hidden="true" className="mx-auto mb-3 h-[5px] w-10 rounded-full bg-grab" />;
}
