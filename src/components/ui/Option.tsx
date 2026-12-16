import type { ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

/** Radio row for one-choice questions (.opt). */
export function Option({ on, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      className={cn(
        "mb-2 flex w-full cursor-pointer items-center gap-3 rounded-option border px-4 py-3.5 text-left text-[15px] leading-normal font-semibold text-ink",
        "transition-[border-color,background-color,transform] duration-[150ms,150ms,120ms] active:scale-[0.985]",
        on ? "border-primary bg-option-on" : "border-line bg-surface",
        className,
      )}
      {...rest}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid h-5 w-5 flex-none place-items-center rounded-full border-[1.5px] transition-colors duration-150",
          on ? "border-primary" : "border-radio",
        )}
      >
        {on && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
      </span>
      {children}
    </button>
  );
}

/** Scale 1 to 5 (.scale). */
export function ScaleButtons({
  value,
  onChange,
  label,
}: {
  value: number | null;
  onChange: (n: number) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-5 gap-2">
      {[1, 2, 3, 4, 5].map((n) => {
        const on = value === n;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(n)}
            className={cn(
              "aspect-square cursor-pointer rounded-option border text-scale",
              "transition-[background-color,color,transform] duration-[150ms,150ms,120ms] active:scale-[0.93]",
              on ? "border-primary bg-primary text-on-primary" : "border-line bg-surface text-ink",
            )}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}

/** Checkbox row for multiple-choice questions (phase 14): the .opt row with a square box and a tick. */
export function CheckOption({ on, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      className={cn(
        "mb-2 flex w-full cursor-pointer items-center gap-3 rounded-option border px-4 py-3.5 text-left text-[15px] leading-normal font-semibold text-ink",
        "transition-[border-color,background-color,transform] duration-[150ms,150ms,120ms] active:scale-[0.985]",
        on ? "border-primary bg-option-on" : "border-line bg-surface",
        className,
      )}
      {...rest}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid h-5 w-5 flex-none place-items-center rounded-[6px] border-[1.5px] transition-colors duration-150",
          on ? "border-primary bg-primary text-on-primary" : "border-radio",
        )}
      >
        {on && (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="m5 12.5 4.5 4.5L19 7" />
          </svg>
        )}
      </span>
      {children}
    </button>
  );
}
