"use client";

import { Icon, type IconName } from "./Icon";
import { cn } from "./cn";

type Option<T extends string> = { value: T; label: string; icon?: IconName };

type SegmentedProps<T extends string> = {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  /** Icon above the label instead of before it (phase 18: the help choice in Ny idé, whose second label wraps). */
  stacked?: boolean;
  className?: string;
};

/** Segmented control with the sliding pine pill (.seg). */
export function Segmented<T extends string>({ options, value, onChange, label, stacked, className }: SegmentedProps<T>) {
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  return (
    <div role="tablist" aria-label={label} className={cn("relative flex flex-none rounded-seg bg-seg-track p-[3px]", className)}>
      <span
        aria-hidden="true"
        className="absolute top-[3px] bottom-[3px] left-[3px] rounded-seg-pill bg-primary transition-transform duration-300 ease-seg"
        style={{
          width: `calc((100% - 6px) / ${options.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative z-[1] flex-1 cursor-pointer rounded-seg-pill border-0 bg-transparent p-[9px] text-[14px] leading-normal font-bold transition-colors duration-200",
              on ? "text-on-primary" : "text-seg-off",
              o.icon && (stacked ? "flex flex-col items-center gap-1" : "flex items-center justify-center gap-[7px]"),
            )}
          >
            {o.icon && <Icon name={o.icon} size={stacked ? 18 : 16} className="flex-none" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
