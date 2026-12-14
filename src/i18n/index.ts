import sv from "./sv.json";
import en from "./en.json";
import { defaultLocale, locales, type Locale } from "@/config/app";

export type Dictionary = typeof sv;

const dictionaries: Record<Locale, Dictionary> = { sv, en };

/* Dot paths to every string in the dictionary, for example "nav.vote". */
type Paths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${P}${K}`
    : T[K] extends readonly unknown[]
      ? never
      : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];

/* Keys that have plural forms ("votes" for "votes_one" and "votes_other"). */
type PluralBase<K> = K extends `${infer B}_other` ? B : never;

export type MessageKey = Paths<Dictionary>;
export type PluralKey = PluralBase<MessageKey>;
export type Vars = Record<string, string | number>;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale] ?? dictionaries[defaultLocale];
}

function lookup(dict: Dictionary, key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => {
    if (node && typeof node === "object") return (node as Record<string, unknown>)[part];
    return undefined;
  }, dict);
}

function interpolate(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

export type Translator = {
  locale: Locale;
  dict: Dictionary;
  /** A plain string. Missing keys show the key itself so they are easy to spot. */
  t: (key: MessageKey, vars?: Vars) => string;
  /** A plural string: picks key_one or key_other from n, and passes n as {n}. */
  tp: (key: PluralKey, n: number, vars?: Vars) => string;
};

export function createTranslator(locale: Locale): Translator {
  const dict = getDictionary(locale);
  const rules = new Intl.PluralRules(locale);

  const t = (key: MessageKey, vars?: Vars) => {
    const value = lookup(dict, key);
    return typeof value === "string" ? interpolate(value, vars) : key;
  };

  const tp = (key: PluralKey, n: number, vars?: Vars) => {
    const form = rules.select(n) === "one" ? "one" : "other";
    return t(`${key}_${form}` as MessageKey, { n, ...vars });
  };

  return { locale, dict, t, tp };
}
