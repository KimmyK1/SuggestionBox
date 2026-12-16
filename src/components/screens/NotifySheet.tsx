"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { ErrorLine } from "@/components/ui/Fields";
import { Switch } from "@/components/ui/Toggle";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import { noNotifications, type NotificationPrefs, type NotifyResult } from "@/lib/notifications";
import { getNotificationPrefs, saveNotificationPrefs } from "@/server/notifications/actions";

/*
 * Notiser (NEW, brief 5.13, 5.14, plan P1-5): "Vill du få mejl när något händer?" with three switches, all off
 * by default. Shown once right after the consent screen (first = true, with "Inte nu") and from Settings.
 * Nothing is saved until Spara is pressed. "preview" shows the sheet on the review page without loading or saving.
 */
export function NotifySheet({
  first,
  onClose,
  onDone,
  toast,
  preview,
}: {
  first: boolean;
  onClose: () => void;
  /** Saved, or "Inte nu" at the first sign-in. */
  onDone: () => void;
  toast: (message: string) => void;
  preview?: NotificationPrefs;
}) {
  const { t } = useI18n();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(preview ?? (first ? noNotifications : null));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (preview || first) return;
    let alive = true;
    getNotificationPrefs()
      .catch((): NotifyResult => ({ ok: false, error: "generic" }))
      .then((result) => {
        if (!alive) return;
        if (result.ok) setPrefs(result.prefs);
        else setError(result.error === "signedOut" ? t("notify.signedOut") : t("notify.loadError"));
      });
    return () => {
      alive = false;
    };
  }, [first, preview, t]);

  const save = async () => {
    if (!prefs || busy || preview) return;
    setBusy(true);
    setError(null);
    const result = await saveNotificationPrefs(prefs).catch((): NotifyResult => ({ ok: false, error: "generic" }));
    setBusy(false);
    if (result.ok) {
      toast(t("notify.saved"));
      onDone();
    } else setError(result.error === "signedOut" ? t("notify.signedOut") : t("notify.error"));
  };

  const set = (key: keyof NotificationPrefs) => (on: boolean) => setPrefs((p) => (p ? { ...p, [key]: on } : p));

  return (
    <>
      <SheetTitle title={t("notify.title")} onClose={onClose} />
      <SheetBody>
        <p className="text-[15px] leading-[1.5] text-(color:--color-body)">{t("notify.intro")}</p>
        {prefs ? (
          <div className="mt-3.5 overflow-hidden rounded-group border border-line bg-group [&>*+*]:border-t [&>*+*]:border-line">
            <Row title={t("notify.own")} sub={t("notify.ownS")}>
              <Switch on={prefs.own} onChange={set("own")} label={t("notify.own")} />
            </Row>
            <Row title={t("notify.voted")} sub={t("notify.votedS")}>
              <Switch on={prefs.voted} onChange={set("voted")} label={t("notify.voted")} />
            </Row>
            <Row title={t("notify.events")} sub={t("notify.eventsS")}>
              <Switch on={prefs.events} onChange={set("events")} label={t("notify.events")} />
            </Row>
          </div>
        ) : (
          !error && <p className="mt-4 text-[14px] text-muted">{t("notify.loading")}</p>
        )}
        <p className="mt-3 text-[13px] leading-normal font-medium text-muted">{t("notify.note")}</p>
        <div className="mt-4 flex gap-2.5">
          {first && (
            <Button variant="secondary" onClick={onDone} disabled={busy}>
              {t("notify.later")}
            </Button>
          )}
          <Button onClick={save} disabled={busy || !prefs}>
            {busy ? t("notify.saving") : t("notify.save")}
          </Button>
        </div>
        <ErrorLine message={error} />
      </SheetBody>
    </>
  );
}

function Row({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3.5">
      <div>
        <h3 className="text-[15px] leading-normal font-bold">{title}</h3>
        <span className="text-[13px] leading-normal font-medium text-muted">{sub}</span>
      </div>
      {children}
    </div>
  );
}
