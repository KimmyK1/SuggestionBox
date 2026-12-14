import "server-only";

import { cookies } from "next/headers";
import { defaultLocale, storageKeys, type Locale } from "@/config/app";
import { createTranslator, isLocale } from "./index";

/** The visitor's language from the cookie, Swedish by default. */
export async function getLocale(): Promise<Locale> {
  const value = (await cookies()).get(storageKeys.localeCookie)?.value;
  return isLocale(value) ? value : defaultLocale;
}

export async function getTranslator() {
  return createTranslator(await getLocale());
}
