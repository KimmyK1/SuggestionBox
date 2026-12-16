"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/components/ui/cn";
import { copyWithTextField, shareLink, shareUrl } from "@/lib/share";
import { useYouth } from "./YouthContext";

/*
 * "Dela" (phase 14): opens the phone's share sheet, or copies the link where there is none.
 * The shared address opens for signed-out visitors too (/i/[shortId] and /events/[id]).
 */
export function ShareButton({
  path,
  title,
  variant = "link",
  className,
}: {
  path: string;
  title: string;
  /** "link": small text button (sheet header). "block": full-width outline button (event card). */
  variant?: "link" | "block";
  className?: string;
}) {
  const { t } = useI18n();
  const { toast } = useYouth();
  const [busy, setBusy] = useState(false);
  const press = async () => {
    if (busy) return;
    setBusy(true);
    const outcome = await shareLink({ url: shareUrl(window.location.origin, path), title }, typeof navigator === "undefined" ? undefined : navigator, copyWithTextField);
    setBusy(false);
    if (outcome === "copied") toast(t("share.copied"));
    else if (outcome === "failed") toast(t("share.failed"));
  };
  return (
    <button
      type="button"
      onClick={() => void press()}
      aria-label={t("share.label", { title })}
      className={cn(
        variant === "link"
          ? "inline-flex min-h-11 cursor-pointer items-center gap-1.5 border-0 bg-transparent py-2 text-btn text-primary"
          : "flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-btn border border-line-strong bg-surface p-2.5 text-btn text-ink transition-transform duration-[120ms] active:scale-[0.97]",
        className,
      )}
    >
      <Icon name="share" size={18} stroke={2} />
      {t("share.button")}
    </button>
  );
}
