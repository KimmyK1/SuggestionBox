"use client";

import { useEffect } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { useYouth } from "./YouthContext";

/*
 * Opens Events with this event in view when the app was loaded from a shared link, /events/[id] (phase 14).
 * A cancelled or past event is no longer in the list: the tab opens with a short message instead.
 */
export function OpenEvent({ eventId }: { eventId: string }) {
  const { data, openEvent, toast } = useYouth();
  const { t } = useI18n();
  useEffect(() => {
    if (data.events.some((e) => e.id === eventId)) openEvent(eventId, { fromUrl: true });
    else toast(t("share.eventGone"));
    // Only when the address changes, not when the loaded data refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);
  return null;
}
