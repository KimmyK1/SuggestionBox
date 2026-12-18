"use client";

import type { ReactNode } from "react";
import { m, useReducedMotion } from "motion/react";
import { useI18n } from "@/i18n/I18nProvider";
import { Icon, type IconName } from "@/components/ui/Icon";
import { GrabHandle, IconButton, NavBadge } from "@/components/ui/Badges";
import { BackButton } from "@/components/ui/Button";
import { Tag } from "@/components/ui/Tag";
import { cn } from "@/components/ui/cn";
import type { Tab } from "./YouthContext";

/*
 * App header: wordmark with "Bromma" under it, settings gear on the right.
 * Signed in on a shared device (plan U4): a "Logga ut" button next to the gear, with a small "Delad enhet" label.
 */
export function AppHeader({ onSettings, onSharedSignOut }: { onSettings: () => void; onSharedSignOut?: () => void }) {
  const { t } = useI18n();
  return (
    <header className="flex flex-none items-center justify-between gap-3 border-b border-header-line bg-header px-5 pt-[calc(6px+env(safe-area-inset-top))] pb-3.5">
      <div className="text-[20px] leading-none font-extrabold tracking-[-0.02em] text-wordmark">
        {t("app.name")}
        <small className="mt-[3px] block text-[12px] leading-normal font-bold tracking-normal text-wordmark-sub">
          {t("app.area")}
        </small>
      </div>
      <div className="flex items-center gap-2">
        {onSharedSignOut && (
          <div className="flex flex-col items-end">
            <button
              type="button"
              onClick={onSharedSignOut}
              className="h-10 cursor-pointer rounded-ib border border-header-btn-line bg-header-btn px-3.5 text-[14px] font-bold text-header-btn-ink transition-transform duration-150 active:scale-[0.96]"
            >
              {t("auth.sharedSignOut")}
            </button>
            <span className="mt-0.5 text-[11px] leading-none font-semibold text-wordmark-sub">{t("auth.sharedLabel")}</span>
          </div>
        )}
        <IconButton aria-label={t("settings")} onClick={onSettings}>
          <Icon name="gear" size={20} stroke={1.8} />
        </IconButton>
      </div>
    </header>
  );
}

/* "Du loggas ut snart" on a shared device (plan U4). Any tap hides it. */
export function SharedWarning({ secondsLeft }: { secondsLeft: number | null }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="pointer-events-none absolute inset-x-4 top-[calc(76px+env(safe-area-inset-top))] z-[9]">
      {secondsLeft !== null && (
        <div className="flex items-center gap-3 rounded-group border border-line bg-surface px-4 py-3 shadow-(--shadow-card-drag)">
          <div className="flex-1">
            <p className="text-[15px] leading-normal font-bold text-ink">{t("auth.sharedWarnTitle")}</p>
            <p className="mt-0.5 text-[13.5px] leading-[1.4] font-medium text-muted">{t("auth.sharedWarnBody")}</p>
          </div>
          {/* The seconds are shown, not read out every second. */}
          <span aria-hidden className="text-[20px] font-extrabold text-ink tabular-nums">
            {t("auth.sharedWarnLeft", { n: secondsLeft })}
          </span>
        </div>
      )}
    </div>
  );
}

type NavItem = { tab: Tab; icon: IconName; label: string; badge?: number };

/* Bottom navigation: Rösta | Frågor | (+) | Events | Mina idéer. */
export function BottomNav({
  tab,
  openQuestions,
  onTab,
  onAdd,
}: {
  tab: Tab;
  openQuestions: number;
  onTab: (tab: Tab) => void;
  onAdd: () => void;
}) {
  const { t } = useI18n();
  const items: NavItem[] = [
    { tab: "vote", icon: "vote", label: t("nav.vote") },
    { tab: "questions", icon: "q", label: t("nav.questions"), badge: openQuestions },
    { tab: "events", icon: "ev", label: t("nav.events") },
    { tab: "mine", icon: "mine", label: t("nav.mine") },
  ];
  const button = (item: NavItem) => {
    const on = item.tab === tab;
    return (
      <button
        key={item.tab}
        type="button"
        aria-current={on ? "page" : undefined}
        data-tour={item.tab}
        onClick={() => onTab(item.tab)}
        className={cn(
          "flex min-h-11 min-w-[62px] cursor-pointer flex-col items-center gap-1 border-0 bg-transparent text-[11px] leading-normal font-semibold transition-colors duration-200",
          on ? "text-primary" : "text-nav-off",
        )}
      >
        <span className={cn("relative inline-flex", on && "-mx-3 -my-0.5 rounded-[10px] bg-mint px-3 py-0.5")}>
          <Icon
            name={item.icon}
            className={cn("transition-transform duration-[250ms] ease-[cubic-bezier(.3,1.5,.5,1)]", on && "-translate-y-px")}
          />
          {item.badge ? <NavBadge count={item.badge} /> : null}
        </span>
        {item.label}
      </button>
    );
  };
  return (
    <nav className="flex h-[calc(60px+max(24px,env(safe-area-inset-bottom)))] flex-none items-start justify-around border-t border-line bg-nav px-1.5 pt-2.5">
      {items.slice(0, 2).map(button)}
      <button
        type="button"
        aria-label={t("nav.add")}
        data-tour="add"
        onClick={onAdd}
        className={cn(
          /* Round and raised above the bar (phase 14b): the ring in the bar colour makes a notch in the top line. */
          "-mt-[23px] grid h-[62px] w-[62px] flex-none cursor-pointer place-items-center rounded-full border-[5px] border-nav bg-primary text-on-primary shadow-(--shadow-plus)",
          "transition-[transform,background-color] duration-150 hover:bg-primary-hover active:scale-[0.92]",
          "[&_svg]:transition-transform [&_svg]:duration-300 [&_svg]:ease-[cubic-bezier(.3,1.5,.5,1)] hover:[&_svg]:rotate-90",
        )}
      >
        <Icon name="plus" size={26} stroke={2.4} />
      </button>
      {items.slice(2).map(button)}
    </nav>
  );
}

/* Toast above the navigation (.toast), and above open sheets (phase 14b). */
export function Toast({ message, on }: { message: string; on: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "pointer-events-none absolute bottom-[calc(98px+max(0px,env(safe-area-inset-bottom)-24px))] left-1/2 z-[20] max-w-[90%] overflow-hidden rounded-full bg-toast px-4 py-[9px] text-[13px] leading-normal font-semibold text-ellipsis whitespace-nowrap text-on-toast",
        "transition-[transform,opacity] duration-300 ease-soft",
        on ? "-translate-x-1/2 translate-y-0 opacity-100" : "-translate-x-1/2 translate-y-5 opacity-0",
      )}
    >
      {message}
    </div>
  );
}

/*
 * Bottom sheet with scrim (.scrim, .sheet). "full" is the full-height version.
 * layer "top" stacks over a base sheet (sign-in, Settings pages); the base sheet is "covered" (inert) meanwhile.
 * Since phase 14b Motion moves it: up on a soft spring with no bounce, down on a quick ease (done well inside
 * SHEET_MS, after which the sheet is removed). With reduced motion it only fades.
 */
const sheetOpen = { type: "spring", stiffness: 500, damping: 46, mass: 1, restDelta: 0.5 } as const;
const sheetClose = { duration: 0.26, ease: [0.4, 0, 0.9, 0.55] } as const;
const sheetFade = { duration: 0.2, ease: "easeOut" } as const;

export function Sheet({
  open,
  full,
  onClose,
  label,
  layer = "base",
  covered,
  children,
}: {
  open: boolean;
  full?: boolean;
  onClose: () => void;
  label: string;
  layer?: "base" | "top";
  covered?: boolean;
  children: ReactNode;
}) {
  const still = Boolean(useReducedMotion());
  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className={cn(
          "absolute inset-0 bg-scrim transition-opacity duration-300",
          layer === "top" ? "z-[12]" : "z-10",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <m.div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-layer={layer}
        inert={covered}
        className={cn(
          "absolute inset-x-0 bottom-0 flex flex-col will-change-transform",
          layer === "top" ? "z-[13]" : "z-[11]",
          "rounded-t-sheet bg-sheet shadow-(--shadow-sheet) outline-none",
          full ? "top-0 pt-[env(safe-area-inset-top)]" : "max-h-[91%]",
        )}
        initial={still ? { opacity: 0, y: "0%" } : { y: "100%" }}
        animate={still ? { opacity: open ? 1 : 0, y: "0%" } : { y: open ? "0%" : "100%" }}
        transition={still ? sheetFade : open ? sheetOpen : sheetClose}
      >
        {children}
      </m.div>
    </>
  );
}

/* Sheet top with grab handle and "Tillbaka" (.sh with .back). */
export function SheetBack({ onClose, action }: { onClose: () => void; action?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex-none px-5 pt-2.5 pb-1.5">
      <GrabHandle />
      <div className="flex items-center justify-between gap-2.5">
        <BackButton onClick={onClose} data-autofocus>
          <Icon name="left" size={20} stroke={2.2} />
          {t("back")}
        </BackButton>
        {action}
      </div>
    </div>
  );
}

/* Sheet top with grab handle, title and close button (.sh with .shead). */
export function SheetTitle({ title, onClose, icon }: { title: string; onClose: () => void; icon?: IconName }) {
  const { t } = useI18n();
  return (
    <div className="flex-none px-5 pt-2.5 pb-1.5">
      <GrabHandle />
      <div className="flex items-center justify-between gap-2.5">
        <h2 className={cn("text-sheet-title", icon && "flex items-center gap-3")}>
          {icon && <TitleTile icon={icon} />}
          {title}
        </h2>
        <CloseButton onClick={onClose} label={t("close")} />
      </div>
    </div>
  );
}

/* Sheet close button (phase 14b): small, round, no border. The touch area stays 44px. */
function CloseButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      data-autofocus
      className="relative grid h-8 w-8 flex-none cursor-pointer place-items-center rounded-full bg-tag-neutral text-ink transition-transform duration-150 after:absolute after:-inset-1.5 after:content-[] active:scale-90"
    >
      <Icon name="x" size={16} stroke={2.4} />
    </button>
  );
}

/* Scrolling sheet body (.sb2). */
export function SheetBody({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("no-scrollbar overflow-y-auto px-5 pt-1 pb-[calc(30px+env(safe-area-inset-bottom))]", className)}>
      {children}
    </div>
  );
}

/*
 * Seed content is always labelled, in every build (brief rule 6), so sample rows left in a database can never
 * pass as real ones. Remove them before launch with supabase/remove-sample-content.sql.
 */
export function SampleTag({ isSeed, onColour, className }: { isSeed: boolean; onColour?: boolean; className?: string }) {
  const { t } = useI18n();
  if (!isSeed) return null;
  return (
    <Tag tone="neutral" onColour={onColour} className={className}>
      {t("sample")}
    </Tag>
  );
}

/* Page title and subtitle on the Frågor, Events and Mina idéer tabs (h1.t, .sub). */
/* The mint tile before a page or sheet title (phase 18, plan Z3 point 5). Decorative. */
function TitleTile({ icon }: { icon: IconName }) {
  return (
    <span aria-hidden="true" className="grid h-10 w-10 flex-none place-items-center rounded-[13px] bg-mint text-mint-text">
      <Icon name={icon} size={21} />
    </span>
  );
}

export function PageTitle({ title, sub, icon }: { title: string; sub: string; icon?: IconName }) {
  return (
    <>
      <h1 className={cn("mt-1 mb-1 text-page-title", icon && "flex items-center gap-3")}>
        {icon && <TitleTile icon={icon} />}
        {title}
      </h1>
      <p className="mb-[18px] text-[14px] text-muted">{sub}</p>
    </>
  );
}
