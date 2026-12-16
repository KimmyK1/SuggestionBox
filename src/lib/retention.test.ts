import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { retention } from "@/config/app";
import { createTranslator } from "@/i18n";
import sv from "@/i18n/sv.json";
import en from "@/i18n/en.json";
import {
  parseRetentionReport,
  reportKeys,
  reportTotal,
  retentionJobArgs,
  retentionRules,
  waitingKeys,
} from "./retention";

const root = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

/** The named arguments of the hmo-retention job in supabase/cron.sql. */
function cronArgs(): Record<string, string> {
  const cron = read("supabase/cron.sql");
  const start = cron.indexOf("'hmo-retention'");
  expect(start).toBeGreaterThan(-1);
  const call = cron.slice(start, cron.indexOf(")$$", start));
  return Object.fromEntries([...call.matchAll(/(p_[a-z_]+)\s*=>\s*([a-z0-9]+)/g)].map((m) => [m[1], m[2]]));
}

/** The keys run_retention puts in its report, read from schema.sql. */
function sqlReportKeys(): string[] {
  const schema = read("supabase/schema.sql");
  const start = schema.indexOf("create or replace function public.run_retention(");
  const body = schema.slice(start, schema.indexOf("\n$$;\n", start));
  return [...body.matchAll(/jsonb_build_object\(([^;]*?)\);/g)].flatMap((m) => [...m[1].matchAll(/'([a-z_]+)'/g)].map((k) => k[1]));
}

describe("retention job settings", () => {
  it("cron.sql runs the real job with exactly the values in src/config/app.ts", () => {
    const expected = Object.fromEntries(Object.entries(retentionJobArgs(false)).map(([k, v]) => [k, String(v)]));
    expect(cronArgs()).toEqual(expected);
  });

  it("the app only builds dry runs unless told otherwise, and every argument is set", () => {
    const args = retentionJobArgs(true);
    expect(args.p_dry_run).toBe(true);
    for (const [key, value] of Object.entries(args)) {
      if (key !== "p_dry_run") expect(Number.isInteger(value) && (value as number) >= 0, key).toBe(true);
    }
  });

  it("matches the brief's periods (to confirm with the municipality)", () => {
    expect(retention).toMatchObject({
      inactiveAccountMonths: 12,
      inactiveNoticeDaysBefore: 14,
      rsvpDaysAfterEvent: 90,
      outboxDaysAfterSend: 30,
      moderationBeforeTextDays: 30,
      moderationLogMonths: 12,
    });
  });

  it("the notice comes well before the deletion", () => {
    expect(retention.inactiveNoticeDaysBefore * 2).toBeLessThan(retention.inactiveAccountMonths * 28);
  });

  it("the posting log is kept at least as long as the weekly limit looks back", () => {
    expect(retention.postLogDays).toBeGreaterThanOrEqual(7);
  });

  it("the old moderation log job is removed and the new one replaces it", () => {
    const cron = read("supabase/cron.sql");
    expect(cron).toContain("cron.unschedule('hmo-modlog')");
    expect(cron).not.toContain("purge_moderation_log(");
    expect(cron).toContain("'17 3 * * *'");
  });
});

describe("retention report", () => {
  it("every count in the SQL report is shown or counted as waiting", () => {
    const known = new Set<string>([...reportKeys, ...waitingKeys, "dry_run", "at"]);
    const keys = sqlReportKeys();
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) expect(known.has(key), key).toBe(true);
    for (const key of reportKeys) expect(keys, key).toContain(key);
  });

  it("reads a report and treats missing or bad values as 0", () => {
    const report = parseRetentionReport({
      dry_run: true,
      at: "1999-06-15T12:00:00+00:00",
      emails_deleted: 4,
      rsvps_deleted: "2",
      log_rows_deleted: -3,
      reports_deleted: "x",
      unfinished_waiting: 5,
      inactive_waiting: 1,
    });
    expect(report).not.toBeNull();
    expect(report!.dryRun).toBe(true);
    expect(report!.counts.emails_deleted).toBe(4);
    expect(report!.counts.rsvps_deleted).toBe(2);
    expect(report!.counts.log_rows_deleted).toBe(0);
    expect(report!.counts.reports_deleted).toBe(0);
    expect(report!.counts.unfinished_accounts).toBe(0);
    expect(report!.waiting).toBe(6);
    expect(reportTotal(report!)).toBe(6);
  });

  it("a real run is never mistaken for a dry run", () => {
    expect(parseRetentionReport({ dry_run: false })!.dryRun).toBe(false);
    expect(parseRetentionReport({})!.dryRun).toBe(false);
  });

  it("refuses things that are not a report", () => {
    expect(parseRetentionReport(null)).toBeNull();
    expect(parseRetentionReport([1, 2])).toBeNull();
    expect(parseRetentionReport("x")).toBeNull();
  });
});

describe("retention texts", () => {
  it.each([
    ["sv", sv],
    ["en", en],
  ] as const)("every count and rule has a %s text", (locale, dict) => {
    expect(dict.mod.admin.retention.title).not.toBe("");
    const { t, tp } = createTranslator(locale);
    for (const key of reportKeys) expect(t(`mod.admin.retention.counts.${key}`)).not.toContain("mod.admin");
    for (const rule of retentionRules) {
      const text = tp(`mod.admin.retention.rules.${rule.key}`, rule.n(retention));
      expect(text).not.toContain("mod.admin");
      expect(text).not.toContain("{n}");
    }
  });

  it("the rules on the admin page show the config values", () => {
    const { tp } = createTranslator("sv");
    expect(tp("mod.admin.retention.rules.inactive", retention.inactiveAccountMonths)).toContain(`${retention.inactiveAccountMonths} månader`);
    expect(tp("mod.admin.retention.rules.rateLimits", 1)).toContain("1 timme");
    expect(tp("mod.admin.retention.rules.rsvps", retention.rsvpDaysAfterEvent)).toContain(`${retention.rsvpDaysAfterEvent} dagar`);
  });

  it.each([
    ["sv", sv],
    ["en", en],
  ] as const)("the %s consent text tells about the notice and the 12 months", (_, dict) => {
    const text = dict.consent.points.join(" ");
    expect(text).toMatch(/12/);
    expect(text).toMatch(/14/);
    expect(dict.privacyText.points).toEqual(dict.consent.points);
  });
});
