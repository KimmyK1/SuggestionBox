"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { ErrorLine } from "@/components/ui/Fields";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import type { MyIdea } from "@/lib/ideas";
import { deleteMyIdea } from "@/server/ideas/actions";

/*
 * Confirmation before deleting an own idea while it is still Ny (decision Q24, NEW).
 * Built like the delete account confirmation: the destructive button is the red outline style.
 */
export function DeleteIdeaSheet({
  idea,
  onClose,
  onDeleted,
}: {
  idea: MyIdea;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await deleteMyIdea({ id: idea.id }).catch(() => ({ ok: false as const, error: "generic" as const }));
    setBusy(false);
    if (result.ok) onDeleted(idea.id);
    else setError(result.error === "notAllowed" ? t("deleteIdeaError") : t(`postErrors.${result.error === "signedOut" ? "generic" : result.error}`));
  };

  return (
    <>
      <SheetTitle title={t("deleteIdeaTitle")} onClose={onClose} />
      <SheetBody>
        <p className="text-[15px] leading-[1.5] font-semibold">{idea.title}</p>
        <p className="mt-2 text-[15px] leading-[1.5] text-(color:--color-body)">{t("deleteIdeaBody")}</p>
        <div className="mt-[22px] flex gap-2.5">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("auth.cancel")}
          </Button>
          <Button variant="secondary" className="border-red text-red" onClick={confirm} disabled={busy}>
            {busy ? t("deleteIdeaBusy") : t("deleteIdeaConfirm")}
          </Button>
        </div>
        <ErrorLine message={error} />
      </SheetBody>
    </>
  );
}
