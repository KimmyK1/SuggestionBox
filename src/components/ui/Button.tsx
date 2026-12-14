import type { ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

type Variant = "primary" | "secondary";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  /** Small button (.btn.sm): 40px high, 14px text, radius 12, no flex grow. */
  small?: boolean;
};

const base =
  "inline-flex items-center justify-center gap-2 border text-btn cursor-pointer " +
  "transition-[transform,background-color,box-shadow] duration-[120ms,200ms,200ms] active:scale-[0.97] " +
  "disabled:cursor-not-allowed disabled:opacity-60";

const variants: Record<Variant, string> = {
  primary: "border-transparent bg-primary text-on-primary hover:bg-primary-hover",
  secondary: "bg-surface border-line-strong text-ink",
};

export function Button({ variant = "primary", small, className, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        base,
        variants[variant],
        small ? "flex-none min-h-10 px-3.5 py-2 text-[14px] rounded-sm-btn" : "flex-1 min-h-[52px] p-3.5 rounded-btn",
        className,
      )}
      {...rest}
    />
  );
}

/** Outline vote button in the idea detail (.vb). Filled when voted. */
export function VoteButton({ on, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn(
        "min-h-11 rounded-input border border-primary px-[18px] py-2.5 text-btn cursor-pointer",
        "transition-[transform,background-color,color] duration-[120ms,200ms,200ms] active:scale-95",
        on ? "bg-primary text-on-primary" : "bg-surface text-primary",
        className,
      )}
      {...rest}
    />
  );
}

/** Text button with a back chevron (.back). */
export function BackButton({ className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex min-h-11 items-center gap-1 border-0 bg-transparent py-2 text-btn text-primary cursor-pointer",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
