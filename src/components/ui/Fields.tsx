"use client";

import { useState, type ComponentPropsWithRef, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";
import { cn } from "./cn";

/*
 * Form fields for the sign-in screens (NEW, built from the tokens):
 * one-line input (radius 14, input surface, like the design's .inp but in Figtree),
 * the code boxes (JetBrains Mono like .inp) and a checkbox row (same box as the poll option, .opt).
 */

/** Field label (.lab). */
export function FieldLabel({
  htmlFor,
  icon,
  children,
  className,
}: {
  htmlFor: string;
  /** Icon before the text (phase 18), muted. */
  icon?: IconName;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label htmlFor={htmlFor} className={cn("mb-2 block text-label", icon && "flex items-center gap-[7px]", className)}>
      {icon && <Icon name={icon} size={15} className="flex-none text-muted" />}
      {children}
    </label>
  );
}

export function TextInput({ className, invalid, ...rest }: ComponentPropsWithRef<"input"> & { invalid?: boolean }) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(
        "w-full rounded-input border bg-input px-3.5 py-3 text-[16px] leading-normal text-ink transition-colors duration-200 placeholder:text-placeholder",
        invalid ? "border-red" : "border-line focus:border-primary",
        className,
      )}
      {...rest}
    />
  );
}

/** Multi-line field (design textarea): 112px high, radius 16, 16/1.45 text. */
export function TextArea({
  className,
  invalid,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return (
    <textarea
      aria-invalid={invalid || undefined}
      className={cn(
        "block h-28 w-full resize-none rounded-textarea border bg-input px-3.5 py-[13px] text-[16px] leading-[1.45] text-ink transition-colors duration-200 placeholder:text-placeholder",
        invalid ? "border-red" : "border-line focus:border-primary",
        className,
      )}
      {...rest}
    />
  );
}

/** Live character counter under a field (.small, right aligned). */
export function Counter({ id, count, max }: { id?: string; count: number; max: number }) {
  return (
    <div className="flex justify-end">
      <span id={id} className={cn("text-[13px] leading-normal font-medium", count > max ? "text-red" : "text-muted")}>
        {count}/{max}
      </span>
    </div>
  );
}

/**
 * Code entry: one real input (so paste, autofill from the keyboard and screen readers work)
 * drawn as separate boxes. Paste of "123 456" or "123-456" keeps only the digits.
 */
export function CodeInput({
  id,
  value,
  onChange,
  length,
  label,
  invalid,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  length: number;
  label: string;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, length - 1);
  return (
    <div className="relative">
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, length))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        aria-label={label}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        data-initial-focus
        className="absolute inset-0 z-[1] h-full w-full cursor-text text-transparent caret-transparent opacity-0 outline-none"
      />
      <div aria-hidden="true" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}>
        {Array.from({ length }, (_, i) => {
          const isActive = focused && i === active;
          return (
            <div
              key={i}
              className={cn(
                "grid h-14 place-items-center rounded-input border bg-input font-mono text-[22px] font-bold text-ink transition-colors duration-150",
                invalid ? "border-red" : isActive ? "border-primary" : "border-line",
                isActive && "outline-2 outline-offset-2 outline-indigo",
                disabled && "opacity-60",
              )}
            >
              {value[i] ?? ""}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Checkbox row (built like the poll option .opt, with a square box). */
export function CheckRow({
  checked,
  onChange,
  invalid,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  invalid?: boolean;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex w-full cursor-pointer items-center gap-3 rounded-option border px-4 py-3.5 text-[15px] leading-normal font-semibold text-ink",
        "transition-[border-color,background-color] duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-indigo",
        checked ? "border-primary bg-option-on" : invalid ? "border-red bg-surface" : "border-line bg-surface",
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-invalid={invalid || undefined}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          "grid h-5 w-5 flex-none place-items-center rounded-[6px] border-[1.5px] transition-colors duration-150",
          checked ? "border-primary bg-primary text-on-primary" : "border-radio",
        )}
      >
        {checked && <Icon name="check" size={14} stroke={3} />}
      </span>
      {children}
    </label>
  );
}

/** Error line under a form (.err): 13/600 red, space kept so the layout does not jump. */
export function ErrorLine({ message, className }: { message: string | null; className?: string }) {
  return (
    <p role="alert" className={cn("mt-2 min-h-[18px] text-[13px] font-semibold text-red", className)}>
      {message ?? ""}
    </p>
  );
}

/** Small note (.note): 12.5px muted. */
export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("mt-2 text-[12.5px] leading-normal text-muted", className)}>{children}</p>;
}
