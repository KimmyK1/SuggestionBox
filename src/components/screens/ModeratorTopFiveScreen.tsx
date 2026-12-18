"use client";

import { useState } from "react";
import { cycle as cycleConfig, statuses, type Status } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, formatDateTime, formatMonth, ModDialog, PageHeader, StatusLine, useModActions } from "@/components/moderator/ModUi";
import { Button } from "@/components/ui/Button";
import { Tag } from "@/components/ui/Tag";
import { statusTone } from "@/components/youth/status";
import type { TopCycle, TopFiveData } from "@/lib/moderator";
import { sendTopFive } from "@/server/moderator/ideaActions";

/*
 * Månadens topp 5 (NEW, brief 5.15 point 3, plan P1-4): closed months waiting to be sent to the youth council,
 * with the ideas that will be sent, and the months already sent. Sending happens once per month and cannot
 * be undone. "preview" shows the screen on the review page: the dialog opens, but nothing is sent.
 */

export function ModeratorTopFiveScreen({ data, preview = false }: { data: TopFiveData; preview?: boolean }) {
  const { t, tp, locale } = useI18n();
  const { act, busy, busyId, message } = useModActions();
  const [confirm, setConfirm] = useState<TopCycle | null>(null);
  const toSend = confirm ? confirm.entries.filter((e) => e.willSend).length : 0;

  return (
    <>
      <PageHeader title={t("mod.top.title")} intro={t("mod.top.intro")} tour="mod-top-page" />
      <StatusLine message={message?.text ?? null} tone={message?.tone} />

      {data.waiting.length === 0 && data.sent.length === 0 && (
        <Card className="px-5 py-10 text-center text-[14px] font-semibold text-muted">{t("mod.top.empty")}</Card>
      )}

      {data.waiting.map((c) => {
        const count = c.entries.filter((e) => e.willSend).length;
        return (
          <section key={c.id} className="mb-6" aria-labelledby={`top-${c.id}`}>
            <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id={`top-${c.id}`} className="text-[17px] font-extrabold first-letter:uppercase">
                  {formatMonth(c.month, locale)}
                </h2>
                <p className="text-[13px] font-semibold text-amber-tag">{t("mod.top.waiting")}</p>
              </div>
              {count > 0 && (
                <Button small className="min-h-11 px-5" disabled={busy} onClick={() => setConfirm(c)}>
                  {busyId === c.id ? t("mod.top.sendBusy") : t("mod.top.send")}
                </Button>
              )}
            </div>
            <EntriesTable cycle={c} />
            {c.entries.some((e) => !e.willSend) && <p className="mt-2 text-[13px] text-muted">{t("mod.top.skippedHint")}</p>}
          </section>
        );
      })}

      {data.sent.length > 0 && (
        <section aria-labelledby="top-history">
          <h2 id="top-history" className="mt-2 mb-3 text-[17px] font-extrabold">
            {t("mod.top.history")}
          </h2>
          {data.sent.map((c) => (
            <div key={c.id} className="mb-5">
              <h3 className="text-[15px] font-bold first-letter:uppercase">{formatMonth(c.month, locale)}</h3>
              {c.sentAt && (
                <p className="mb-2 text-[13px] text-muted">
                  {c.sentBy
                    ? t("mod.top.sentBy", { date: formatDateTime(c.sentAt, locale), name: c.sentBy })
                    : t("mod.top.sentAt", { date: formatDateTime(c.sentAt, locale) })}
                </p>
              )}
              <EntriesTable cycle={c} sent />
            </div>
          ))}
        </section>
      )}

      <ModDialog open={confirm !== null} title={t("mod.top.confirmTitle")} onClose={() => setConfirm(null)}>
        {confirm && (
          <>
            <p className="text-[14.5px] leading-normal">{tp("mod.top.confirm", toSend)}</p>
            <div className="mt-5 flex gap-2.5">
              <Button variant="secondary" onClick={() => setConfirm(null)} disabled={busy}>
                {t("mod.cancel")}
              </Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  const target = confirm;
                  if (preview) return setConfirm(null);
                  setConfirm(null);
                  await act(target.id, () => sendTopFive({ cycleId: target.id }), tp("mod.top.done", toSend));
                }}
              >
                {t("mod.top.send")}
              </Button>
            </div>
          </>
        )}
      </ModDialog>
    </>
  );
}

function EntriesTable({ cycle, sent = false }: { cycle: TopCycle; sent?: boolean }) {
  const { t } = useI18n();
  if (cycle.entries.length === 0) {
    return <Card className="px-5 py-6 text-[14px] font-semibold text-muted">{t("mod.top.none", { n: cycleConfig.minVotes })}</Card>;
  }
  const statusLabel = (status: string) =>
    status === "new" || status === "under_review" ? t(`statusModerator.${status}`) : (statuses as readonly string[]).includes(status) ? t(`status.${status as Status}`) : status;
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left text-[14px]">
        <thead>
          <tr className="border-b border-line text-[12.5px] font-bold text-muted">
            <th scope="col" className="w-16 py-2.5 pr-4 pl-4">{t("mod.top.columns.rank")}</th>
            <th scope="col" className="py-2.5 pr-4">{t("mod.top.columns.idea")}</th>
            <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.top.columns.votes")}</th>
            <th scope="col" className="py-2.5 pr-4">{t("mod.top.columns.now")}</th>
            {!sent && <th scope="col" className="py-2.5 pr-4">{t("mod.top.columns.send")}</th>}
          </tr>
        </thead>
        <tbody>
          {cycle.entries.map((e) => (
            <tr key={e.ideaId} className="border-b border-line last:border-b-0">
              <td className="py-3 pr-4 pl-4 font-mono font-bold">{e.rank}</td>
              <td className="py-3 pr-4 font-bold">
                {e.visibility === "public" && !e.merged ? (
                  <a href={`/i/${e.shortId}`} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                    {e.title}
                  </a>
                ) : (
                  e.title
                )}
              </td>
              <td className="py-3 pr-4 text-right font-mono font-bold">{e.votesAtClose}</td>
              <td className="py-3 pr-4 whitespace-nowrap">
                {e.visibility === "public" && !e.merged ? (
                  <Tag tone={(statuses as readonly string[]).includes(e.status) ? statusTone[e.status as Status] : "neutral"}>
                    {statusLabel(e.status)}
                  </Tag>
                ) : (
                  <Tag tone="neutral">{t(`mod.ideas.visibility.${e.visibility}`)}</Tag>
                )}
              </td>
              {!sent && (
                <td className="py-3 pr-4 text-[13.5px] font-semibold">
                  {e.willSend ? t("mod.top.yes") : <span className="text-muted">{t("mod.top.skipped")}</span>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
