import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { cn } from "./cn";

export type TagTone = "default" | "indigo" | "amber" | "neutral" | "category";

const onSurface: Record<TagTone, string> = {
  /* Thin outline so green status tags ("Samlar röster") stand out on tinted cards too (phase 14b). */
  default: "bg-mint text-mint-text ring-1 ring-inset ring-primary/35",
  indigo: "bg-indigo-soft text-indigo-tag",
  amber: "bg-amber-soft text-amber-text",
  neutral: "bg-tag-neutral text-muted",
  category: "bg-mint text-mint-text",
};

/* Tags on a coloured card or hero (.card.col, .hero). The glass tag keeps white text at 8.6:1 or more (plan Z6). */
const onColour: Record<TagTone, string> = {
  default: "bg-glass-tag text-white",
  category: "bg-glass-tag text-white",
  indigo: "bg-white text-indigo-on-white",
  amber: "bg-white text-amber-on-white",
  neutral: "bg-white/90 text-ink-on-white",
};

/** Small pill tag (.tag). */
export function Tag({
  tone = "default",
  onColour: coloured,
  icon,
  iconSize = 13,
  children,
  className,
}: {
  tone?: TagTone;
  onColour?: boolean;
  /** Icon before the text (phase 18). Decorative: the text carries the meaning. */
  icon?: IconName;
  /** 13 by default, 14 on the swipe card and the idea hero. */
  iconSize?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "whitespace-nowrap rounded-full px-2.5 py-[5px] text-[12px] leading-normal font-bold",
        coloured ? onColour[tone] : onSurface[tone],
        icon && "inline-flex items-center gap-1",
        className,
      )}
    >
      {icon && <Icon name={icon} size={iconSize} className="flex-none" />}
      {children}
    </span>
  );
}
