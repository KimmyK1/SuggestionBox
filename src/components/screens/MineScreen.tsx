"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { PageTitle } from "@/components/youth/Chrome";
import { useYouth } from "@/components/youth/YouthContext";

/*
 * Mina idéer (brief 5.12). Signed out: an empty state with "Logga in" (NEW).
 * Signed in: an empty state until posting arrives; the list with Granskas and Borttagen comes in phase 4.
 */
export function MineScreen() {
  const { t } = useI18n();
  const { requireSignIn, signedIn } = useYouth();
  return (
    <div className="flex flex-1 animate-fade flex-col">
      <PageTitle title={t("nav.mine")} sub={t("mineS")} />
      <div className="flex flex-1 flex-col items-center justify-center gap-2.5 p-5 text-center">
        <h3 className="text-[22px] leading-[1.15] font-extrabold text-balance">
          {signedIn ? t("mineEmptyTitle") : t("mineSignedOutTitle")}
        </h3>
        <p className="max-w-[300px] text-[14px] leading-[1.45] text-muted">{signedIn ? t("mineEmpty") : t("mineSignedOut")}</p>
        {!signedIn && (
          <Button small className="mt-2" onClick={requireSignIn}>
            {t("signIn")}
          </Button>
        )}
      </div>
    </div>
  );
}
