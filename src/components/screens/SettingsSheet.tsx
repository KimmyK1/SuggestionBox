"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Icon } from "@/components/ui/Icon";
import { Switch, Toggle } from "@/components/ui/Toggle";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import { useTheme } from "@/components/youth/stores";
import { useYouth } from "@/components/youth/YouthContext";
import type { Locale } from "@/config/app";

/*
 * Settings sheet (brief 5.13). Phase 2: language, dark mode and "Visa guide igen".
 * Notiser, Konto and Integritet are added with sign-in (phase 3) and email updates (phase 9).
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
  const { closeSheet, replayOnboarding } = useYouth();
  const [theme, setTheme] = useTheme();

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
                onChange={setLocale}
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
          <button type="button" onClick={replayOnboarding} className={`${row} w-full cursor-pointer border-0 bg-transparent text-left text-ink`}>
            <RowText title={t("replay")} sub={t("replayS")} />
            <Icon name="chev" size={18} stroke={2.2} />
          </button>
        </Group>
      </SheetBody>
    </>
  );
}
