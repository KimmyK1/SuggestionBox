"use client";

import { useState } from "react";
import { reportReasons } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { ErrorLine } from "@/components/ui/Fields";
import { Option } from "@/components/ui/Option";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import type { ReportResult } from "@/lib/ideas";
import type { ReportReasonKey } from "@/lib/moderator";
import type { IdeaItem } from "@/lib/youth";
import { reportIdea } from "@/server/reports/actions";

/*
 * "Anmäl idén" (decision Q8, NEW): optional reason from the config list, then Skicka anmälan.
 * Built like the other confirmation sheets (top layer, the poll option rows for the reasons).
 */
export function ReportSheet({
  idea,
  onClose,
  onDone,
}: {
  idea: IdeaItem;
  onClose: () => void;
  /** Called when the idea now counts as reported by this person; the message is shown as a toast. */
  onDone: (ideaId: string, message: string | null) => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState<ReportReasonKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await reportIdea({ ideaId: idea.id, reason }).catch((): ReportResult => ({ ok: false, error: "generic" }));
    setBusy(false);
    if (result.ok) return onDone(idea.id, t("report.thanks"));
    if (result.error === "already") return onDone(idea.id, t("report.errors.already"));
    setError(t(`report.errors.${result.error === "signedOut" ? "generic" : result.error}`));
  };

  return (
    <>
      <SheetTitle title={t("report.title")} onClose={onClose} />
      <SheetBody>
        <p className="text-[15px] leading-[1.5] font-semibold">{idea.title}</p>
        <p className="mt-2 text-[15px] leading-[1.5] text-(color:--color-body)">{t("report.body")}</p>
        <div role="radiogroup" aria-label={t("report.reasonLabel")} className="mt-[18px]">
          <div className="mb-2 text-label">{t("report.reasonLabel")}</div>
          {reportReasons.map((key) => (
            <Option key={key} on={reason === key} onClick={() => setReason(reason === key ? null : key)}>
              {t(`report.reasons.${key}`)}
            </Option>
          ))}
        </div>
        <div className="mt-[14px] flex gap-2.5">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("auth.cancel")}
          </Button>
          <Button onClick={send} disabled={busy}>
            {busy ? t("report.busy") : t("report.send")}
          </Button>
        </div>
        <ErrorLine message={error} />
      </SheetBody>
    </>
  );
}
