"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cn } from "@/components/ui/cn";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { moderatorSignOut } from "@/server/moderator/authActions";

/*
 * Moderator area frame (NEW, brief 7.5): left sidebar with the wordmark, the pages and the signed-in
 * staff member; content up to 1280px wide. Only the pages that work are listed.
 */
export function ModShell({
  role,
  name,
  queueTotal,
  children,
}: {
  role: "moderator" | "admin";
  name: string | null;
  queueTotal: number;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const path = usePathname();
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
      <aside className="sticky top-0 flex h-dvh w-[232px] flex-none flex-col border-r border-header-line bg-header px-4 py-5">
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
          <form action={moderatorSignOut} className="mt-3">
            <button
              type="submit"
              className="min-h-10 w-full cursor-pointer rounded-sm-btn border border-header-btn-line bg-header-btn px-3 text-[14px] font-bold text-header-btn-ink"
            >
              {t("mod.signOut")}
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-8 py-7">
        <div className="mx-auto max-w-[1280px]">{children}</div>
      </main>
    </div>
  );
}
