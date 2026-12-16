"use client";

import { retention } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, formatDateTime } from "@/components/moderator/ModUi";
import { reportKeys, retentionRules, type RetentionOverview } from "@/lib/retention";

/*
 * Datarensning (NEW, plan section S) on the admin page: the retention rules from the config, what the next nightly
 * run would do (a dry run, nothing is changed) and the latest real runs. Read only, no buttons.
 */
export function RetentionSection({ overview }: { overview: RetentionOverview }) {
  const { t, tp, locale } = useI18n();
  const preview = overview.preview;
  const lines = preview ? reportKeys.filter((k) => preview.counts[k] > 0) : [];

  return (
    <section aria-labelledby="retention-title" className="mt-10">
      <h2 id="retention-title" className="text-q-title">
        {t("mod.admin.retention.title")}
      </h2>
      <p className="mt-1 mb-4 max-w-[720px] text-[14px] text-muted">{t("mod.admin.retention.intro")}</p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="mb-3 text-[15px] font-bold">{t("mod.admin.retention.previewTitle")}</h3>
          {!preview ? (
            <p className="text-[14px] text-muted">{t("mod.admin.retention.previewError")}</p>
          ) : lines.length === 0 ? (
            <p className="text-[14px] text-muted">{t("mod.admin.retention.previewEmpty")}</p>
          ) : (
            <table className="w-full border-collapse text-left text-[14px]">
              <tbody>
                {lines.map((k) => (
                  <tr key={k} className="border-b border-line last:border-b-0">
                    <th scope="row" className="py-2 pr-4 font-semibold">
                      {t(`mod.admin.retention.counts.${k}`)}
                    </th>
                    <td className="py-2 text-right font-bold tabular-nums">{preview.counts[k]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {preview && preview.waiting > 0 && (
            <p className="mt-3 text-[13px] text-muted">
              {tp("mod.admin.retention.waiting", preview.waiting, { max: retention.maxAccountsPerRun })}
            </p>
          )}

          <h3 className="mt-6 mb-2 text-[15px] font-bold">{t("mod.admin.retention.lastTitle")}</h3>
          {overview.runs.length === 0 ? (
            <p className="text-[14px] text-muted">{t("mod.admin.retention.lastEmpty")}</p>
          ) : (
            <ul className="text-[14px]">
              {overview.runs.map((run) => (
                <li key={run.at} className="flex justify-between gap-4 border-b border-line py-2 last:border-b-0">
                  <span className="text-muted">{formatDateTime(run.at, locale)}</span>
                  <span className="font-semibold">{tp("mod.admin.retention.lastRow", run.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <h3 className="mb-3 text-[15px] font-bold">{t("mod.admin.retention.rulesTitle")}</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-[14px] leading-[1.45] text-(color:--color-body)">
            {retentionRules.map((rule) => (
              <li key={rule.key}>{tp(`mod.admin.retention.rules.${rule.key}`, rule.n(retention))}</li>
            ))}
          </ul>
        </Card>
      </div>
    </section>
  );
}
