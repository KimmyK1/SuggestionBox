"use client";

import { useEffect } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import type { IdeaItem } from "@/lib/youth";
import { useYouth } from "./YouthContext";

/*
 * Opens the idea detail when the app was loaded from /i/[shortId]. After a redirect from a merged idea
 * (?ihop=1) it also shows "Den här idén har slagits ihop med en liknande idé." (brief 5.4) and drops the
 * marker from the address, so a reload or a shared link does not repeat it.
 */
export function OpenIdea({ idea, mergedNote = false }: { idea: IdeaItem; mergedNote?: boolean }) {
  const { openDetail, toast } = useYouth();
  const { t } = useI18n();
  useEffect(() => {
    openDetail(idea, { fromUrl: true });
    if (mergedNote) {
      toast(t("merged"));
      window.history.replaceState(window.history.state, "", `/i/${encodeURIComponent(idea.shortId)}`);
    }
  }, [idea, mergedNote, openDetail, t, toast]);
  return null;
}
