import { holdRules, type HoldRule } from "@/config/app";

/*
 * Local hold rules (brief 5.8): simple text matching, nothing leaves the server.
 * An idea whose title or description contains a phone number, an email address, a Swedish personal
 * identity number or a link is held until a moderator approves it. The same check marks text answers (phase 8).
 * Pure functions, unit tested in holdRules.test.ts.
 */

/** Same characters for look-alikes (full-width digits and @) and no invisible characters. */
function normalise(text: string): string {
  return text.normalize("NFKC").replace(/[­​-‍⁠﻿]/g, "");
}

/* ---------------------------------------------------------------------------
 * Personnummer and samordningsnummer: (YY)YYMMDD, then -, + or a space (or nothing), then 4 digits.
 * ------------------------------------------------------------------------- */

const personnummerPattern = /(?<![\d+])(19|20)?(\d{2})(\d{2})(\d{2})([-+ ]?)(\d{4})(?!\d)/g;

/** Luhn check over the 10 digits YYMMDDNNNC. */
function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[i]) * (i % 2 === 0 ? 2 : 1);
    if (d > 9) d -= 9;
    sum += d;
  }
  return sum % 10 === 0;
}

function hasPersonnummer(text: string): boolean {
  for (const m of text.matchAll(personnummerPattern)) {
    const [, century, yy, mm, dd, separator, last] = m;
    const month = Number(mm);
    const day = Number(dd);
    // Samordningsnummer add 60 to the day.
    const dayOk = (day >= 1 && day <= 31) || (day >= 61 && day <= 91);
    if (month < 1 || month > 12 || !dayOk) continue;
    // With a separator or a century (12 digits) the format alone is enough. Otherwise the check digit must be right,
    // so that other long numbers are not taken for a personnummer (phone numbers are caught by their own rule).
    if (separator || century || luhn(`${yy}${mm}${dd}${last}`)) return true;
  }
  return false;
}

/* ---------------------------------------------------------------------------
 * Phone numbers: runs of digit groups split by spaces, dashes or brackets, with an optional + or 00 in front.
 * Every stretch of neighbouring groups is tried, so two numbers written next to each other are still found.
 * ------------------------------------------------------------------------- */

const digitRunPattern = /(?<!\p{N})(?:\+|00)?\(?\d[\d  \-()]*\d\)?(?!\p{N})/gu;

function looksLikePhone(group: string): boolean {
  const international = group.startsWith("+") || group.startsWith("00");
  let digits = group.replace(/\D/g, "");
  if (international) {
    if (group.startsWith("00")) digits = digits.slice(2);
    if (digits.startsWith("46")) {
      // +46 70 123 45 67, and the common +46 (0)70 ... form.
      let national = digits.slice(2);
      if (national.startsWith("0")) national = national.slice(1);
      return national.length >= holdRules.phoneDigitsMin - 1 && national.length <= holdRules.phoneDigitsMax - 1;
    }
    // Any other country: country code plus a number.
    return digits.length >= 8 && digits.length <= 15;
  }
  if (digits.startsWith("0")) return digits.length >= holdRules.phoneDigitsMin && digits.length <= holdRules.phoneDigitsMax;
  // A Swedish mobile number written without the leading 0: 70 123 45 67.
  return /^7[02369]\d{7}$/.test(digits);
}

function hasPhone(text: string): boolean {
  for (const m of text.matchAll(digitRunPattern)) {
    const groups = m[0].split(/[  -]+/).filter(Boolean);
    for (let i = 0; i < groups.length; i++) {
      for (let j = i; j < groups.length; j++) {
        // Only the first group may carry the + or 00 of an international number.
        const part = groups.slice(i, j + 1).join(" ");
        if (i > 0 && (part.startsWith("+") || part.startsWith("00"))) continue;
        if (looksLikePhone(part)) return true;
      }
    }
  }
  return false;
}

/* ---------------------------------------------------------------------------
 * Email addresses, also written as name(at)domain or name [at] domain [dot] se.
 * ------------------------------------------------------------------------- */

const at = String.raw`(?:@|\s*[\(\[]\s*at\s*[\)\]]\s*)`;
const dot = String.raw`(?:\s?\.\s?|\s*[\(\[]\s*(?:dot|punkt)\s*[\)\]]\s*)`;
const emailPattern = new RegExp(String.raw`[\p{L}\p{N}._%+-]+\s?${at}\s?[\p{L}\p{N}-]+(?:${dot}[\p{L}\p{N}-]+)*${dot}\p{L}{2,}`, "iu");

function hasEmail(text: string): boolean {
  return emailPattern.test(text);
}

/* ---------------------------------------------------------------------------
 * Links: http(s)://, www. and bare domains such as insta.se/namn or discord.gg/abc (domain endings in config).
 * ------------------------------------------------------------------------- */

const schemePattern = /\b(?:https?:\/\/|www\.)\S/i;
const domainPattern = new RegExp(
  String.raw`(?<![\p{L}\p{N}@.-])[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?(?:\.[\p{L}\p{N}-]+)*\.(?:${holdRules.linkTlds.join("|")})(?![\p{L}\p{N}-])`,
  "iu",
);

function hasLink(text: string): boolean {
  return schemePattern.test(text) || domainPattern.test(text);
}

const checks: Record<HoldRule, (text: string) => boolean> = {
  personnummer: hasPersonnummer,
  phone: hasPhone,
  email: hasEmail,
  link: hasLink,
};

/**
 * The first hold rule that matches any of the texts, or null. Each text is checked on its own,
 * so the end of the title and the start of the description never join into one number.
 */
export function findHoldRule(...texts: (string | null | undefined)[]): HoldRule | null {
  if (!holdRules.enabled) return null;
  const clean = texts.filter((t): t is string => Boolean(t)).map(normalise);
  for (const rule of holdRules.rules) {
    if (clean.some((text) => checks[rule](text))) return rule;
  }
  return null;
}
