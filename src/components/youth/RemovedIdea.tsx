"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/i18n/I18nProvider";
import { useYouth } from "./YouthContext";

/*
 * Shown when /i/[shortId] points to an idea a moderator removed (brief 5.4).
 * Says so without the reason, then leaves the address on the Rösta tab.
 */
export function RemovedIdea() {
  const { toast } = useYouth();
  const { t } = useI18n();
  const router = useRouter();
  useEffect(() => {
    toast(t("removedIdea"));
    router.replace("/");
  }, [router, t, toast]);
  return null;
}
