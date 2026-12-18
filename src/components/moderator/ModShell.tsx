"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, use, useState, useSyncExternalStore, type ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cn } from "@/components/ui/cn";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { moderatorSignOut } from "@/server/moderator/authActions";
import { storageKeys } from "@/config/app";
import { forgetTourStep, ModTour, tourInProgress } from "./ModTour";
import { ModeratorTheme } from "./ModeratorTheme";
import { ModSettings } from "./ModSettings";
import { showModTour } from "./settingsMenu";
import { areaTourPage, areaTourPaths, tourSteps, type TourPage } from "./tourSteps";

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

/* The queue count arrives after the frame (the layout does not wait for it), so the badge fills in on its own. */
function QueueBadge({ total, current }: { total: number | Promise<number>; current: boolean }) {
  const n = typeof total === "number" ? total : use(total);
  if (!n) return null;
  return (
    <span
      className={cn(
        "min-w-6 rounded-full px-1.5 text-center text-[12px] leading-[20px] font-bold",
        /* 10% white: 20% fell to 4.12:1 under white text on the Opal light primary (phase 18). */
        current ? "bg-white/10 text-on-primary" : "bg-amber text-on-amber",
      )}
    >
      {n}
    </span>
  );
}

/*
 * Moderator area frame (NEW, brief 7.5): left sidebar with the wordmark, the pages and the signed-in
 * staff member; content up to 1280px wide. Only the pages that work are listed. The sidebar links are
 * prefetched as soon as they show (each page's loading skeleton, not its data, which would be stale by the click),
 * so a click shows the new page at once.
 */
export function ModShell({
  userId,
  role,
  name,
  queueTotal,
  tour: tourPlace,
  children,
}: {
  userId: string;
  role: "moderator" | "admin";
  name: string | null;
  /** A number, or the count still on its way from the server. */
  queueTotal: number | Promise<number>;
  /** Review pages under /dev: the page they show and where their other pages are. The real area works it out from the path. */
  tour?: { page: TourPage | null; paths: Partial<Record<TourPage, string>> };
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
  const [tour, setTour] = useState<"auto" | "replay" | "off">(() => (tourInProgress() ? "replay" : "auto"));
  const showTour = showModTour(tour, seen);
  const tourPaths = tourPlace?.paths ?? areaTourPaths;
  const endTour = (finished: boolean) => {
    saveTourSeen(userId);
    setTour("off");
    /* Kom igång on the last step goes back to Kö, where the work starts. */
    if (finished && tourPaths.queue) router.push(tourPaths.queue);
  };
  /* Always from the first step; the tour opens Kö itself. */
  const replayTour = () => {
    forgetTourStep();
    setTour("replay");
  };
  const items: { href: string; label: string; icon: IconName; tour: string; queue?: boolean }[] = [
    { href: moderatorPaths.queue, label: t("mod.nav.queue"), icon: "check", tour: "mod-queue", queue: true },
    { href: moderatorPaths.ideas, label: t("mod.nav.ideas"), icon: "spark", tour: "mod-ideas" },
    { href: moderatorPaths.top, label: t("mod.nav.top"), icon: "done", tour: "mod-top" },
    { href: moderatorPaths.posts, label: t("mod.nav.posts"), icon: "q", tour: "mod-posts" },
    { href: moderatorPaths.events, label: t("mod.nav.events"), icon: "ev", tour: "mod-events" },
    { href: moderatorPaths.stats, label: t("mod.nav.stats"), icon: "chart", tour: "mod-stats" },
    { href: moderatorPaths.log, label: t("mod.nav.log"), icon: "vote", tour: "mod-log" },
    ...(role === "admin" ? [{ href: moderatorPaths.admin, label: t("mod.nav.admin"), icon: "lock" as const, tour: "mod-admin" }] : []),
  ];

  return (
    <div className="flex min-h-dvh bg-bg text-[14px] leading-[1.45] text-ink">
      {/* The moderator theme, also on the review pages under /dev, which are outside the moderator layout. */}
      <ModeratorTheme />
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
                prefetch="shell"
                data-tour={item.tour}
                className={cn(
                  "flex min-h-11 items-center gap-2.5 rounded-sm-btn px-3 text-[14.5px] font-bold transition-colors duration-200",
                  current ? "bg-primary text-on-primary" : "text-header-btn-ink hover:bg-header-btn",
                )}
              >
                <Icon name={item.icon} size={18} />
                <span className="flex-1">{item.label}</span>
                {item.queue && (
                  <Suspense fallback={null}>
                    <QueueBadge total={queueTotal} current={current} />
                  </Suspense>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-header-line px-2 pt-4">
          <div className="truncate font-bold">{name ?? t("mod.area")}</div>
          <div className="text-[12.5px] text-wordmark-sub">{t(`mod.roles.${role}`)}</div>
          <div className="mt-3">
            <ModSettings onReplayTour={replayTour} />
          </div>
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
      {showTour && (
        <ModTour
          key={tour}
          steps={tourSteps(role === "admin")}
          page={tourPlace ? tourPlace.page : areaTourPage(path)}
          paths={tourPaths}
          onDone={endTour}
        />
      )}
    </div>
  );
}
