"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Switch, Toggle } from "@/components/ui/Toggle";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import { useTheme } from "@/components/youth/stores";
import { useYouth } from "@/components/youth/YouthContext";
import { features, type Locale } from "@/config/app";
import { savePreferences } from "@/server/auth/actions";

/*
 * Settings sheet (brief 5.13): language, dark mode, "Visa guide igen", Notiser (email switches, phase 9, NEW),
 * Konto and Integritet (phase 3, NEW). Language and theme are also saved on the account when signed in.
 */

function Group({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`mt-3.5 overflow-hidden rounded-group border border-line bg-group [&>*+*]:border-t [&>*+*]:border-line ${className ?? ""}`}>
      {children}
    </div>
  );
}

function RowText({ title, sub }: { title: string; sub: string }) {
  return (
    <div>
      <h4 className="text-[15px] leading-normal font-bold">{title}</h4>
      <span className="text-[13px] leading-normal font-medium text-muted">{sub}</span>
    </div>
  );
}

const row = "flex items-center justify-between gap-3 px-4 py-3.5";

export function SettingsSheet() {
  const { t, locale, setLocale } = useI18n();
  const { closeSheet, replayOnboarding, signedIn, account, requireSignIn, signOut, openDeleteAccount, openPrivacy, openNotifications } =
    useYouth();
  const [theme, setThemeLocal] = useTheme();
  const changeLocale = (next: Locale) => {
    setLocale(next);
    if (signedIn) void savePreferences({ locale: next });
  };
  const setTheme = (next: "light" | "dark") => {
    setThemeLocal(next);
    if (signedIn) void savePreferences({ theme: next });
  };
  const linkRow = `${row} w-full cursor-pointer border-0 bg-transparent text-left text-ink`;

  return (
    <>
      <SheetTitle title={t("settings")} onClose={closeSheet} />
      <SheetBody>
        <Group>
          <div className={row}>
            <RowText title={t("lang")} sub={t("langS")} />
          </div>
          <div className={row}>
            <div className="flex-1">
              <Toggle<Locale>
                label={t("lang")}
                value={locale}
                onChange={changeLocale}
                options={[
                  { value: "sv", label: t("languages.sv") },
                  { value: "en", label: t("languages.en") },
                ]}
              />
            </div>
          </div>
        </Group>

        <div className="mt-5 text-label">{t("look")}</div>
        <Group>
          <div className={row}>
            <RowText title={t("dark")} sub={t("darkS")} />
            <Switch on={theme === "dark"} onChange={(on) => setTheme(on ? "dark" : "light")} label={t("dark")} />
          </div>
        </Group>

        <Group>
          <button type="button" onClick={replayOnboarding} className={linkRow}>
            <RowText title={t("replay")} sub={t("replayS")} />
            <Icon name="chev" size={18} stroke={2.2} />
          </button>
        </Group>

        {signedIn && features.emailUpdates && (
          <Group>
            <button type="button" onClick={openNotifications} className={linkRow}>
              <RowText title={t("notifications")} sub={t("notificationsS")} />
              <Icon name="chev" size={18} stroke={2.2} />
            </button>
          </Group>
        )}

        <div className="mt-5 text-label">{t("account")}</div>
        {signedIn ? (
          <Group>
            <div className={row}>
              <RowText title={account.maskedEmail ?? ""} sub={t("auth.signedIn")} />
            </div>
            <button type="button" onClick={signOut} className={linkRow}>
              <h4 className="text-[15px] leading-normal font-bold">{t("signOut")}</h4>
              <Icon name="chev" size={18} stroke={2.2} />
            </button>
            <button type="button" onClick={openDeleteAccount} className={`${linkRow} text-red`}>
              <h4 className="text-[15px] leading-normal font-bold">{t("deleteAccount")}</h4>
              <Icon name="chev" size={18} stroke={2.2} />
            </button>
          </Group>
        ) : (
          <Group>
            <div className={row}>
              <RowText title={t("auth.notSignedIn")} sub={t("auth.notSignedInS")} />
              <Button small onClick={requireSignIn}>
                {t("signIn")}
              </Button>
            </div>
          </Group>
        )}

        <Group>
          <button type="button" onClick={openPrivacy} className={linkRow}>
            <RowText title={t("privacy")} sub={t("privacyS")} />
            <Icon name="chev" size={18} stroke={2.2} />
          </button>
        </Group>
      </SheetBody>
    </>
  );
}
