"use client";

import { cn } from "./cn";

type ToggleProps<T extends string> = {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
};

/** Two-way toggle (.tg), for example Bara idén / Jag vill hjälpa till att planera. */
export function Toggle<T extends string>({ options, value, onChange, label }: ToggleProps<T>) {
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
              "flex-1 cursor-pointer rounded-seg-pill border-0 p-[9px] text-chip font-bold transition-colors duration-200",
              on ? "bg-toggle-on text-ink shadow-(--shadow-toggle)" : "bg-transparent text-muted",
            )}
          >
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
