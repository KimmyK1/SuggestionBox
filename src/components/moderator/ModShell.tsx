"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cn } from "@/components/ui/cn";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { moderatorSignOut } from "@/server/moderator/authActions";
import { storageKeys } from "@/config/app";
import { ModTour } from "./ModTour";

/* Staff ids that finished or skipped the moderator tour on this device (phase 15). */
function tourSeenIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKeys.modTour) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function saveTourSeen(userId: string) {
  try {
    const ids = tourSeenIds().filter((id) => id !== userId);
    localStorage.setItem(storageKeys.modTour, JSON.stringify([...ids, userId].slice(-20)));
  } catch {
    // Blocked storage: the tour shows again next time, nothing else breaks.
  }
}

const noSubscribe = () => () => {};

/*
 * Moderator area frame (NEW, brief 7.5): left sidebar with the wordmark, the pages and the signed-in
 * staff member; content up to 1280px wide. Only the pages that work are listed.
 */
export function ModShell({
  userId,
  role,
  name,
  queueTotal,
  children,
}: {
  userId: string;
  role: "moderator" | "admin";
  name: string | null;
  queueTotal: number;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const path = usePathname();
  const router = useRouter();
  /* Seen on this device? The server value says yes, so the tour only appears after hydration. */
  const seen = useSyncExternalStore(
    noSubscribe,
    () => tourSeenIds().includes(userId),
    () => true,
  );
  const [tour, setTour] = useState<"auto" | "replay" | "off">("auto");
  const showTour = tour === "replay" || (tour === "auto" && !seen);
  const endTour = () => {
    saveTourSeen(userId);
    setTour("off");
  };
  const replayTour = () => {
    /* Kö has the Dubbletter tab; the review pages under /dev stay where they are. */
    if (path.startsWith(moderatorPaths.root) && !path.startsWith(moderatorPaths.queue)) router.push(moderatorPaths.queue);
    setTour("replay");
  };
  const tourMarks: Record<string, string> = {
    [moderatorPaths.queue]: "mod-queue",
    [moderatorPaths.ideas]: "mod-ideas",
    [moderatorPaths.top]: "mod-top",
  };
  const items: { href: string; label: string; icon: IconName; badge?: number }[] = [
    { href: moderatorPaths.queue, label: t("mod.nav.queue"), icon: "check", badge: queueTotal },
    { href: moderatorPaths.ideas, label: t("mod.nav.ideas"), icon: "spark" },
    { href: moderatorPaths.top, label: t("mod.nav.top"), icon: "done" },
    { href: moderatorPaths.posts, label: t("mod.nav.posts"), icon: "q" },
    { href: moderatorPaths.events, label: t("mod.nav.events"), icon: "ev" },
    { href: moderatorPaths.stats, label: t("mod.nav.stats"), icon: "chart" },
    { href: moderatorPaths.log, label: t("mod.nav.log"), icon: "vote" },
    ...(role === "admin" ? [{ href: moderatorPaths.admin, label: t("mod.nav.admin"), icon: "lock" as const }] : []),
  ];

  return (
    <div className="flex min-h-dvh bg-bg text-[14px] leading-[1.45] text-ink">
      <aside inert={showTour} className="sticky top-0 flex h-dvh w-[232px] flex-none flex-col border-r border-header-line bg-header px-4 py-5">
        <div className="px-2 text-[20px] leading-none font-extrabold tracking-[-0.02em] text-wordmark">
          {t("app.name")}
          <small className="mt-[3px] block text-[12px] leading-normal font-bold tracking-normal text-wordmark-sub">
            {t("mod.area")}
          </small>
        </div>
        <nav aria-label={t("mod.menu")} className="mt-6 flex flex-col gap-1">
          {items.map((item) => {
            const current = path === item.href || path.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={current ? "page" : undefined}
                data-tour={tourMarks[item.href]}
                className={cn(
                  "flex min-h-11 items-center gap-2.5 rounded-sm-btn px-3 text-[14.5px] font-bold transition-colors duration-200",
                  current ? "bg-primary text-on-primary" : "text-header-btn-ink hover:bg-header-btn",
                )}
              >
                <Icon name={item.icon} size={18} />
                <span className="flex-1">{item.label}</span>
                {item.badge ? (
                  <span
                    className={cn(
                      "min-w-6 rounded-full px-1.5 text-center text-[12px] leading-[20px] font-bold",
                      current ? "bg-white/20 text-on-primary" : "bg-amber text-on-amber",
                    )}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-header-line px-2 pt-4">
          <div className="truncate font-bold">{name ?? t("mod.area")}</div>
          <div className="text-[12.5px] text-wordmark-sub">{t(`mod.roles.${role}`)}</div>
          <button
            type="button"
            onClick={replayTour}
            className="mt-3 -mx-2 min-h-10 w-[calc(100%+16px)] cursor-pointer rounded-sm-btn px-2 text-left text-[14px] font-bold text-header-btn-ink hover:bg-header-btn"
          >
            {t("mod.tour.again")}
          </button>
          <form action={moderatorSignOut} className="mt-1">
            <button
              type="submit"
              className="min-h-10 w-full cursor-pointer rounded-sm-btn border border-header-btn-line bg-header-btn px-3 text-[14px] font-bold text-header-btn-ink"
            >
              {t("mod.signOut")}
            </button>
          </form>
        </div>
      </aside>
      <main inert={showTour} className="min-w-0 flex-1 px-8 py-7">
        <div className="mx-auto max-w-[1280px]">{children}</div>
      </main>
      {showTour && <ModTour key={tour} onDone={endTour} />}
    </div>
  );
}
