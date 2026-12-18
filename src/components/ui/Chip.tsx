import type { ButtonHTMLAttributes, CSSProperties } from "react";
import { Icon, type IconName } from "./Icon";
import { cn } from "./cn";

type ChipProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  on?: boolean;
  /** Category colour. When set, the chip is tinted with it (.chip.cc). */
  color?: string;
  /** Text colour on the tint (contrast adjusted). Defaults to the colour. */
  textColor?: string;
  /** Text colour on the full colour when the chip is chosen. Defaults to white. */
  onTextColor?: string;
  /** Icon before the text (phase 18), in the text colour, also when chosen. */
  icon?: IconName;
};

/** Selectable pill (.chip). */
export function Chip({ on, color, textColor, onTextColor, icon, className, style, type = "button", children, ...rest }: ChipProps) {
  const tinted = Boolean(color);
  return (
    <button
      type={type}
      aria-pressed={on}
      style={tinted ? ({ "--cc": color, "--cc-text": textColor, "--cc-on": onTextColor, ...style } as CSSProperties) : style}
      className={cn(
        "cursor-pointer rounded-full border px-[13px] py-2 text-chip",
        "transition-[background-color,color,border-color,transform] duration-[150ms,150ms,150ms,120ms] active:scale-95",
        tinted
          ? on
            ? "border-[var(--cc)] bg-[var(--cc)] text-[var(--cc-on,#fff)]"
            : "chip-tint text-on-tint"
          : on
            ? "border-primary bg-primary text-on-primary"
            : "border-line bg-surface text-ink",
        icon && "inline-flex items-center gap-1.5",
        className,
      )}
      {...rest}
    >
      {icon && <Icon name={icon} size={15} className="flex-none" />}
      {children}
    </button>
  );
}
