"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { Locale } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/components/ui/cn";
import { moderatorPaths } from "@/lib/moderatorAccess";
import type { ModActionResult } from "@/lib/moderator";

/*
 * Building blocks of the moderator area (NEW, brief 7.5: desktop-first, denser, same tokens).
 * Surfaces, borders, radii and the pine primary come from the youth app; text is 14px instead of 15px.
 */

/** Month name and year, for example "december 2026", from a "2026-12-01" date. */
export function formatMonth(month: string, locale: Locale): string {
  const [year, number] = month.split("-").map((part) => Number.parseInt(part, 10));
  if (!year || !number) return month;
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "sv-SE", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(Date.UTC(year, number - 1, 1)),
  );
}

/** Date and time in Stockholm time, for example "15 dec. 14:05". The year shows when it is not this year. */
export function formatDateTime(iso: string, locale: Locale): string {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "sv-SE", {
    timeZone: "Europe/Stockholm",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** tour: the moderator tour's mark on this header (data-tour). */
export function PageHeader({ title, intro, tour, children }: { title: string; intro?: string; tour?: string; children?: ReactNode }) {
  return (
    <header data-tour={tour} className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-sheet-title">{title}</h1>
        {intro && <p className="mt-1.5 max-w-[640px] text-[14px] leading-[1.45] text-muted">{intro}</p>}
      </div>
      {children}
    </header>
  );
}

/** White card with the list card border and radius. tour: the moderator tour's mark (data-tour). */
export function Card({ children, className, tour }: { children: ReactNode; className?: string; tour?: string }) {
  return (
    <section data-tour={tour} className={cn("rounded-list border border-line bg-surface", className)}>
      {children}
    </section>
  );
}

/** Tabs as links (the tab is in the URL), drawn like the segmented control with a count after each label. */
export function TabLinks({
  label,
  tabs,
}: {
  label: string;
  /** count null: not computed (the Dubbletter tab is only counted when it is open). */
  /** tour: the moderator tour's mark on this tab (phase 15). */
  tabs: readonly { href: string; label: string; count: number | null; current: boolean; tour?: string }[];
}) {
  return (
    <nav aria-label={label} className="inline-flex rounded-seg bg-seg-track p-[3px]">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.current ? "page" : undefined}
          data-tour={tab.tour}
          className={cn(
            "flex min-h-10 items-center gap-2 rounded-seg-pill px-4 text-[14px] leading-normal font-bold transition-colors duration-200",
            tab.current ? "bg-primary text-on-primary" : "text-seg-off hover:text-ink",
          )}
        >
          {tab.label}
          {tab.count !== null && (
            <span
              className={cn(
                "min-w-6 rounded-full px-1.5 py-px text-center text-[12px] font-bold",
                /* 10% white: 20% fell to 4.12:1 under white text on the Opal light primary (phase 18). */
                tab.current ? "bg-white/10 text-on-primary" : "bg-surface text-ink",
              )}
            >
              {tab.count}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

/** Small action button for table rows (36px high, 13.5px text). */
export function RowButton({
  tone = "default",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "default" | "primary" | "danger" }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-sm-btn border px-3 text-[13.5px] leading-normal font-bold whitespace-nowrap",
        "transition-[background-color,border-color] duration-200 disabled:cursor-not-allowed disabled:opacity-60",
        tone === "primary" && "border-transparent bg-primary text-on-primary hover:bg-primary-hover",
        tone === "danger" && "border-line bg-surface text-red hover:border-red",
        tone === "default" && "border-line bg-surface text-ink hover:border-line-hover",
        className,
      )}
      {...rest}
    />
  );
}

/**
 * Modal dialog on the native <dialog> element: focus moves in, Escape closes, the page behind is inert,
 * and focus goes back to the button that opened it.
 */
export function ModDialog({
  open,
  title,
  onClose,
  children,
  wide = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Room for a list of ideas (Slå ihop). */
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={cn(
        "m-auto rounded-sheet border border-line bg-sheet p-0 text-ink backdrop:bg-scrim",
        wide ? "w-[min(820px,calc(100vw-32px))]" : "w-[min(560px,calc(100vw-32px))]",
      )}
    >
      {open && (
        <div className="p-6">
          <h2 className="mb-3 text-sheet-title">{title}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}

/**
 * Runs one action at a time inside a transition (phase 16). `optimistic` changes the list at once, before the
 * server answers (useOptimistic in the screen); the change stays until the page data that the action sends back
 * arrives in the same transition, or falls away by itself when the action fails. The server action calls
 * refresh(), so its reply already carries the current page: no second request. Only when the request itself
 * failed does the page ask again. An ended session goes to the sign-in page.
 */
export function useActionRunner<R extends { ok: true } | { ok: false; error: string }>(onError: (result: Extract<R, { ok: false }>) => string) {
  const router = useRouter();
  const [pending, startAction] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  const act = (key: string, action: () => Promise<R>, done: (result: Extract<R, { ok: true }>) => string, optimistic?: () => void): Promise<boolean> => {
    if (busyId || pending) return Promise.resolve(false);
    setBusyId(key);
    setMessage(null);
    return new Promise((resolve) => {
      startAction(async () => {
        optimistic?.();
        let failed = false;
        const result = await action().catch((): R => {
          failed = true;
          return { ok: false, error: "generic" } as R;
        });
        startTransition(() => {
          setBusyId(null);
          if (result.ok) setMessage({ text: done(result as Extract<R, { ok: true }>), tone: "ok" });
          else if (result.error === "session") router.replace(moderatorPaths.login);
          else setMessage({ text: onError(result as Extract<R, { ok: false }>), tone: "error" });
          if (failed) router.refresh();
        });
        resolve(result.ok);
      });
    });
  };

  return { act, busyId, busy: busyId !== null || pending, message, setMessage };
}

/** useActionRunner for the moderator actions that answer with ModActionResult. */
export function useModActions() {
  const { t } = useI18n();
  const runner = useActionRunner<ModActionResult>((result) => t(`mod.errors.${result.error}`));
  return {
    ...runner,
    act: (key: string, action: () => Promise<ModActionResult>, done: string, optimistic?: () => void) =>
      runner.act(key, action, () => done, optimistic),
  };
}

/** Short message after an action, read out by screen readers. */
export function StatusLine({ message, tone = "ok" }: { message: string | null; tone?: "ok" | "error" }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn("min-h-5 text-[13.5px] leading-normal font-semibold", tone === "error" ? "text-red" : "text-primary")}
    >
      {message ?? ""}
    </p>
  );
}
