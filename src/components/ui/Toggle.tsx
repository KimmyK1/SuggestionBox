"use client";

import { Icon, type IconName } from "./Icon";
import { cn } from "./cn";

type ToggleProps<T extends string> = {
  options: readonly { value: T; label: string; icon?: IconName }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  /** Icon above the label instead of before it (phase 18, plan Z3 point 3: the help choice, whose second label wraps). */
  stacked?: boolean;
};

/** Two-way toggle (.tg), for example Nej tack / Ja, gärna. */
export function Toggle<T extends string>({ options, value, onChange, label, stacked }: ToggleProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-seg bg-toggle-track p-[3px]">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex-1 basis-0 cursor-pointer rounded-seg-pill border-0 p-[9px] text-center text-chip font-bold transition-colors duration-200",
              on ? "bg-toggle-on text-ink shadow-(--shadow-toggle)" : "bg-transparent text-muted",
              o.icon && (stacked ? "flex flex-col items-center justify-center gap-1" : "flex items-center justify-center gap-[7px]"),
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

/** On/off switch (.sw). */
export function Switch({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn(
        "relative h-8 w-[52px] flex-none cursor-pointer rounded-full border-0 transition-colors duration-[250ms]",
        on ? "bg-primary" : "bg-switch-off",
      )}
    >
      <i
        className={cn(
          "absolute top-[3px] left-[3px] h-[26px] w-[26px] rounded-full bg-white shadow-(--shadow-knob) transition-transform duration-[320ms] ease-switch",
          on && "translate-x-5",
        )}
      />
    </button>
  );
}
