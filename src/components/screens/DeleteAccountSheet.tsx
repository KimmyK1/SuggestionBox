"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { ErrorLine } from "@/components/ui/Fields";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import type { AuthError, Viewer } from "@/lib/auth";
import { deleteAccount } from "@/server/auth/actions";

/*
 * Delete account confirmation (brief 5.6, NEW). Says exactly what is deleted and what stays,
 * then deletes on "Radera mitt konto". The destructive button is the outline style in red (both themes pass AA).
 */
export function DeleteAccountSheet({ onClose, onDeleted }: { onClose: () => void; onDeleted: (viewer: Viewer) => void }) {
  const { t, dict } = useI18n();
  const [error, setError] = useState<AuthError | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await deleteAccount().catch(() => ({ ok: false as const, error: "generic" as const }));
    setBusy(false);
    if (result.ok) onDeleted(result.viewer);
    else setError(result.error);
  };

  return (
    <>
      <SheetTitle title={t("auth.deleteTitle")} onClose={onClose} />
      <SheetBody>
        <p className="text-[15px] leading-[1.5] font-semibold">{t("auth.deleteIntro")}</p>
        <ul className="mt-3 flex flex-col gap-2 text-[15px] leading-[1.5]">
          {dict.auth.deleteList.map((line) => (
            <li key={line} className="relative pl-4 before:absolute before:top-[0.6em] before:left-0 before:h-1.5 before:w-1.5 before:rounded-full before:bg-red">
              {line}
            </li>
          ))}
        </ul>
        <div className="mt-[22px] flex gap-2.5">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("auth.cancel")}
          </Button>
          <Button variant="secondary" className="border-red text-red" onClick={confirm} disabled={busy}>
            {busy ? t("auth.deleting") : t("auth.deleteConfirm")}
          </Button>
        </div>
        <ErrorLine message={error ? t(`auth.errors.${error}`) : null} />
      </SheetBody>
    </>
  );
}
