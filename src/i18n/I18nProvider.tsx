"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { storageKeys, type Locale } from "@/config/app";
import { createTranslator, type Translator } from "./index";

type I18nContextValue = Translator & { setLocale: (locale: Locale) => void };

const I18nContext = createContext<I18nContextValue | null>(null);

const ONE_YEAR = 60 * 60 * 24 * 365;

export function I18nProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    document.documentElement.lang = next;
    document.cookie = `${storageKeys.localeCookie}=${next}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
    try {
      localStorage.setItem(storageKeys.locale, next);
    } catch {
      // Storage can be blocked (private mode). The cookie still keeps the choice.
    }
  }, []);

  const value = useMemo(() => ({ ...createTranslator(locale), setLocale }), [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
