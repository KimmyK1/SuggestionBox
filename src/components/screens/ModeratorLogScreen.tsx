"use client";

import Link from "next/link";
import { removeReasons, statuses, type Status } from "@/config/app";
import { isDepartmentKey } from "@/lib/departments";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, formatDateTime, formatMonth, PageHeader } from "@/components/moderator/ModUi";
import { moderatorPaths } from "@/lib/moderatorAccess";
import type { LogEntry } from "@/lib/moderator";

/* Moderation log (NEW, brief 5.15): who did what, when and why. Newest first, page by page. */

/** Merge rows (plan N1-37): the kept idea and the merged ones; a dismissed suggestion lists its ideas. */
function MergeTitles({ action, titles }: { action: string; titles: string[] }) {
  const { t } = useI18n();
  if (action === "dismiss_merge") return <span className="font-semibold">{titles.join(" + ")}</span>;
  const [kept, ...merged] = titles;
  return (
    <div className="text-[13.5px] leading-[1.45]">
      <div>
        <span className="text-muted">{t("mod.log.kept")}: </span>
        <span className="font-semibold">{kept}</span>
      </div>
      <div>
        <span className="text-muted">{t("mod.log.merged")}: </span>
        {merged.join(", ")}
      </div>
    </div>
  );
}
export function ModeratorLogScreen({ entries, page, hasMore }: { entries: LogEntry[]; page: number; hasMore: boolean }) {
  const { t, tp, locale } = useI18n();

  const actionLabel = (action: string) =>
    action in { mark_reviewed: 1, reports_dismissed: 1, approve: 1, edit: 1, remove: 1, invite: 1, reinvite: 1, deactivate: 1, reactivate: 1, merge: 1, dismiss_merge: 1, undo_merge: 1, post_create: 1, post_edit: 1, post_publish: 1, post_close: 1, post_unschedule: 1, post_delete: 1, answer_hide: 1, answer_unhide: 1, status: 1, council_reply: 1, council_reply_remove: 1, send_top: 1, reset_mfa: 1, handler: 1, handler_remove: 1 }
      ? t(`mod.log.actions.${action}` as Parameters<typeof t>[0])
      : action;

  /** "personal_details: note" becomes "Personliga uppgifter: note"; a hold rule shows its name. */
  const reasonLabel = (entry: LogEntry) => {
    if (!entry.reason) return null;
    if (entry.action === "status") {
      if (entry.reason === "new" || entry.reason === "under_review") return t(`statusModerator.${entry.reason}`);
      return (statuses as readonly string[]).includes(entry.reason) ? t(`status.${entry.reason as Status}`) : entry.reason;
    }
    if (entry.action === "handler") {
      return isDepartmentKey(entry.reason) ? t(`departments.${entry.reason}.name` as Parameters<typeof t>[0]) : entry.reason;
    }
    if (entry.action === "send_top") {
      const count = Number.parseInt(entry.reason, 10);
      return Number.isFinite(count) ? tp("mod.log.sentCount", count) : entry.reason;
    }
    if (entry.action === "approve") {
      return entry.reason in { personnummer: 1, phone: 1, email: 1, link: 1 } ? t(`mod.rules.${entry.reason}` as Parameters<typeof t>[0]) : entry.reason;
    }
    const [key, ...rest] = entry.reason.split(": ");
    const known = (removeReasons as readonly string[]).includes(key) ? t(`removeReasons.${key}` as Parameters<typeof t>[0]) : key;
    return rest.length ? `${known}: ${rest.join(": ")}` : known;
  };

  return (
    <>
      <PageHeader title={t("mod.log.title")} intro={t("mod.log.intro")} tour="mod-log-page" />
      <Card className="overflow-x-auto">
        {entries.length === 0 ? (
          <p className="px-5 py-10 text-center text-[14px] font-semibold text-muted">{t("mod.log.empty")}</p>
        ) : (
          <table className="w-full min-w-[820px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-line text-[12.5px] font-bold text-muted">
                <th scope="col" className="py-2.5 pr-4 pl-4">{t("mod.log.columns.time")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.log.columns.who")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.log.columns.action")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.log.columns.target")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.log.columns.reason")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-b border-line align-top last:border-b-0">
                  <td className="py-3 pr-4 pl-4 whitespace-nowrap text-muted">{formatDateTime(e.createdAt, locale)}</td>
                  <td className="py-3 pr-4 font-semibold whitespace-nowrap">{e.actorName ?? t("mod.log.unknownActor")}</td>
                  <td className="py-3 pr-4 whitespace-nowrap">{actionLabel(e.action)}</td>
                  <td className="max-w-[380px] py-3 pr-4">
                    {e.mergeTitles ? (
                      <MergeTitles action={e.action} titles={e.mergeTitles} />
                    ) : e.cycleMonth ? (
                      <span className="font-semibold first-letter:uppercase">{t("mod.top.title")}, {formatMonth(e.cycleMonth, locale)}</span>
                    ) : e.targetLabel ? (
                      e.targetShortId ? (
                        <a href={`/i/${e.targetShortId}`} target="_blank" rel="noreferrer" className="font-semibold text-primary underline-offset-2 hover:underline">
                          {e.targetLabel}
                        </a>
                      ) : (
                        <span className="font-semibold">{e.targetLabel}</span>
                      )
                    ) : (
                      <span className="text-muted">{t("mod.log.missingTarget")}</span>
                    )}
                    {e.before && (
                      <details className="mt-1.5 text-[13px]">
                        <summary className="cursor-pointer font-semibold text-muted">{t("mod.log.original")}</summary>
                        <div className="mt-1.5 rounded-sm-btn bg-soft px-3 py-2">
                          <div className="font-bold">{e.before.title}</div>
                          {e.before.description && <p className="mt-1 whitespace-pre-line text-(color:--color-body)">{e.before.description}</p>}
                        </div>
                      </details>
                    )}
                  </td>
                  <td className="max-w-[280px] py-3 pr-4 text-(color:--color-body)">{reasonLabel(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {(page > 0 || hasMore) && (
        <nav className="mt-3 flex gap-2" aria-label={t("mod.log.title")}>
          {page > 0 && (
            <Link className="min-h-10 rounded-sm-btn border border-line bg-surface px-3.5 py-2 text-[14px] font-bold" href={`${moderatorPaths.log}?sida=${page - 1}`}>
              {t("mod.log.newer")}
            </Link>
          )}
          {hasMore && (
            <Link className="min-h-10 rounded-sm-btn border border-line bg-surface px-3.5 py-2 text-[14px] font-bold" href={`${moderatorPaths.log}?sida=${page + 1}`}>
              {t("mod.log.older")}
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
