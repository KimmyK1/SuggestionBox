import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { cn } from "./cn";

/**
 * Empty state (phase 14b), one pattern for every empty list in the youth app: an icon in a soft round background,
 * a short heading, one line of text and a button that leads somewhere useful.
 */
export function EmptyState({
  icon,
  art,
  title,
  body,
  actions,
  className,
}: {
  icon: IconName;
  /** A picture shown instead of the round icon (phase 18: IdeasArt on Mina idéer signed out). */
  art?: ReactNode;
  title: string;
  body: string;
  /** One button, or two side by side (the first is the main one). */
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-1 animate-fade flex-col items-center justify-center px-5 py-10 text-center", className)}>
      {art ?? (
        <span aria-hidden="true" className="grid h-16 w-16 place-items-center rounded-full bg-mint text-primary">
          <Icon name={icon} size={28} stroke={1.9} />
        </span>
      )}
      <h3 className="mt-4 text-[20px] leading-[1.2] font-extrabold text-balance">{title}</h3>
      <p className="mt-1.5 max-w-[300px] text-[14px] leading-[1.45] font-medium text-muted">{body}</p>
      {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}
