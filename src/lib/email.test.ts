import { describe, expect, it } from "vitest";
import { email as emailConfig } from "@/config/app";
import { createTranslator } from "@/i18n";
import {
  afterFailure,
  escapeHtml,
  longDate,
  orderDigestItems,
  renderInactivityNotice,
  renderStatusDigest,
  retryDelayMinutes,
  trimAppUrl,
  unsubscribeOneClickUrl,
  unsubscribePageUrl,
  type DigestItem,
} from "./email";
import { anyOn, noNotifications } from "./notifications";

const links = { appUrl: "https://example.test", unsubscribeToken: "tok/en+1" };
const item = (n: number, patch: Partial<DigestItem> = {}): DigestItem => ({
  shortId: `id${n}`,
  title: `Idé ${n}`,
  status: "under_review",
  own: false,
  ...patch,
});

describe("status digest", () => {
  it("sends nothing without ideas", () => expect(renderStatusDigest("sv", [], links)).toBeNull());

  it.each(["sv", "en"] as const)("is written in %s", (locale) => {
    const { t } = createTranslator(locale);
    const mail = renderStatusDigest(locale, [item(1, { status: "accepted" })], links)!;
    expect(mail.subject).toBe(t("email.digest.subject"));
    expect(mail.text).toContain(t("status.accepted"));
    expect(mail.html).toContain(`lang="${locale}"`);
    expect(mail.text).toContain("https://example.test/i/id1");
  });

  it("lists own ideas first", () => {
    const ordered = orderDigestItems([item(1), item(2, { own: true }), item(3)]);
    expect(ordered.map((i) => i.shortId)).toEqual(["id2", "id1", "id3"]);
    const mail = renderStatusDigest("sv", [item(1), item(2, { own: true })], links)!;
    expect(mail.text.indexOf("Idé 2")).toBeLessThan(mail.text.indexOf("Idé 1"));
  });

  it("lists at most the configured number of ideas and counts the rest", () => {
    const items = Array.from({ length: emailConfig.digestMaxItems + 3 }, (_, n) => item(n + 1));
    const mail = renderStatusDigest("en", items, links)!;
    const { tp } = createTranslator("en");
    expect(mail.text).toContain(tp("email.digest.more", 3));
    expect(mail.text).not.toContain(`/i/id${emailConfig.digestMaxItems + 1}`);
  });

  it("escapes idea titles in the HTML", () => {
    const mail = renderStatusDigest("sv", [item(1, { title: '<script>alert("x")</script>' })], links)!;
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });

  it("links to the unsubscribe page in the email's language and to the settings", () => {
    const mail = renderStatusDigest("en", [item(1)], links)!;
    expect(mail.text).toContain("https://example.test/mejl/avsluta?t=tok%2Fen%2B1&l=en");
    expect(mail.text).toContain("https://example.test/?notiser=1");
  });

  it("carries no address, handle or reason", () => {
    const mail = renderStatusDigest("sv", [item(1)], links)!;
    expect(`${mail.text}${mail.html}`).not.toMatch(/@/);
  });
});

describe("links", () => {
  it("trims the app address", () => expect(trimAppUrl(" https://x.test/// ")).toBe("https://x.test"));
  it("encodes the token", () => {
    expect(unsubscribePageUrl(links)).toBe("https://example.test/mejl/avsluta?t=tok%2Fen%2B1");
    expect(unsubscribeOneClickUrl(links)).toBe("https://example.test/api/mejl/avsluta?t=tok%2Fen%2B1");
  });
  it("escapes HTML characters", () => expect(escapeHtml(`a&b<c>"d'`)).toBe("a&amp;b&lt;c&gt;&quot;d&#39;"));
});

describe("retries", () => {
  it("waits longer after each failed try", () => {
    const base = emailConfig.retryBaseMinutes;
    expect([1, 2, 3, 4].map(retryDelayMinutes)).toEqual([base, base * 2, base * 4, base * 8]);
  });
  it("gives up after the last try", () => {
    const now = new Date("2026-12-16T12:00:00Z");
    expect(afterFailure(emailConfig.maxAttempts, now)).toEqual({ result: "failed" });
    const next = afterFailure(1, now);
    expect(next.result).toBe("retry");
    if (next.result === "retry") expect(next.at.getTime() - now.getTime()).toBe(emailConfig.retryBaseMinutes * 60_000);
  });
});

describe("notification choices", () => {
  it("are all off by default", () => expect(anyOn(noNotifications)).toBe(false));
  it("count as on when one is on", () => expect(anyOn({ own: false, voted: true, events: false })).toBe(true));
});

describe("inactivity notice", () => {
  it.each(["sv", "en"] as const)("is a service message in %s with the date and no unsubscribe link", (locale) => {
    const { t } = createTranslator(locale);
    const mail = renderInactivityNotice(locale, "2027-01-15T03:17:00Z", "https://example.test");
    expect(mail.subject).toBe(t("email.inactivity.subject"));
    expect(mail.text).toContain(locale === "sv" ? "15 januari 2027" : "15 January 2027");
    expect(mail.html).toContain(locale === "sv" ? "15 januari 2027" : "15 January 2027");
    expect(mail.text).toContain("https://example.test/");
    expect(mail.text).toContain(t("email.inactivity.why"));
    expect(mail.text + mail.html).not.toContain("/mejl/avsluta");
    expect(mail.text + mail.html).not.toContain(t("email.footer.unsubscribe"));
  });

  it("uses Stockholm time for the date", () => {
    // 23:30 UTC on 14 January is already 15 January in Stockholm.
    expect(longDate("sv", "2027-01-14T23:30:00Z")).toBe("15 januari 2027");
  });

  it("escapes the link", () => {
    const mail = renderInactivityNotice("sv", "2027-01-15T03:17:00Z", 'https://example.test/"x');
    expect(mail.html).not.toContain('"x/"');
    expect(mail.html).toContain("&quot;x");
  });
});
