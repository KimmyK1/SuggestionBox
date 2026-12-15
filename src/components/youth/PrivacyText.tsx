"use client";

import { privacy } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";

const isDev = process.env.NODE_ENV !== "production";

/*
 * The plain-language privacy text (brief section 9). Used by the consent screen and by Settings, Integritet.
 * Organisation and contact come from config. Until they are filled in, development builds show the
 * config names clearly marked, and production hides the line.
 */
export function PrivacyText() {
  const { t, dict } = useI18n();
  const organisation = privacy.organisation || (isDev ? "[config: privacy.organisation]" : "");
  const contact = privacy.contact || (isDev ? "[config: privacy.contact]" : "");

  return (
    <div className="text-[15px] leading-[1.5]">
      <p>{t("privacyText.intro")}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {dict.privacyText.points.map((point) => (
          <li key={point} className="relative pl-4 before:absolute before:top-[0.6em] before:left-0 before:h-1.5 before:w-1.5 before:rounded-full before:bg-primary">
            {point}
          </li>
        ))}
      </ul>
      {organisation && contact && (
        <p className="mt-3 text-[13px] leading-normal font-medium text-muted">
          {t("privacyText.responsible", { organisation, contact })}
        </p>
      )}
    </div>
  );
}
