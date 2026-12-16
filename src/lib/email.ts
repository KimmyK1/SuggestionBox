import { email as emailConfig, type Locale, type Status } from "@/config/app";
import { createTranslator } from "@/i18n";

/*
 * App emails (brief 5.14, plan section P): what each email says, in plain text and simple HTML.
 * Pure, so the preview page and the unit tests use exactly what the sender sends.
 * An email carries the idea titles, their new status and links, nothing else: no reasons, no handles, no counts.
 */

export type DigestItem = { shortId: string; title: string; status: Status; own: boolean };

export type RenderedEmail = { subject: string; text: string; html: string };

/** Links every email needs. appUrl has no trailing slash. */
export type EmailLinks = { appUrl: string; unsubscribeToken: string };

export const emailPaths = {
  /** Page with one button (link checkers in email programs open links, so the link itself changes nothing). */
  unsubscribePage: "/mejl/avsluta",
  /** One-click unsubscribe for the mail program's own button (RFC 8058, POST). */
  unsubscribeOneClick: "/api/mejl/avsluta",
  /** Opens Settings, Notiser in the app. */
  settings: "/?notiser=1",
  sender: "/api/cron/outbox",
} as const;

export function trimAppUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function unsubscribePageUrl(links: EmailLinks): string {
  return `${links.appUrl}${emailPaths.unsubscribePage}?t=${encodeURIComponent(links.unsubscribeToken)}`;
}

export function unsubscribeOneClickUrl(links: EmailLinks): string {
  return `${links.appUrl}${emailPaths.unsubscribeOneClick}?t=${encodeURIComponent(links.unsubscribeToken)}`;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Own ideas first, then the rest, each in the order they came. */
export function orderDigestItems(items: readonly DigestItem[]): DigestItem[] {
  return [...items.filter((i) => i.own), ...items.filter((i) => !i.own)];
}

const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

function footer(locale: Locale, links: EmailLinks): { text: string; html: string } {
  const { t } = createTranslator(locale);
  const settings = `${links.appUrl}${emailPaths.settings}`;
  // The page opens in the email's language.
  const unsubscribe = `${unsubscribePageUrl(links)}&l=${locale}`;
  return {
    text: [
      "",
      "--",
      t("email.footer.why"),
      `${t("email.footer.settings")}: ${settings}`,
      `${t("email.footer.unsubscribe")}: ${unsubscribe}`,
    ].join("\n"),
    html:
      `<p style="margin:28px 0 0;padding-top:14px;border-top:1px solid #d6e4db;color:#5f7268;font-size:13px;line-height:1.5">` +
      `${escapeHtml(t("email.footer.why"))}<br>` +
      `<a href="${escapeHtml(settings)}" style="color:#17402e">${escapeHtml(t("email.footer.settings"))}</a> · ` +
      `<a href="${escapeHtml(unsubscribe)}" style="color:#17402e">${escapeHtml(t("email.footer.unsubscribe"))}</a></p>`,
  };
}

function page(locale: Locale, inner: string): string {
  return (
    `<!doctype html><html lang="${locale}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body style="margin:0;padding:24px 16px;background:#ffffff;color:#132a20;${font}">` +
    `<div style="max-width:520px;margin:0 auto;font-size:15px;line-height:1.5">${inner}</div></body></html>`
  );
}

/**
 * The daily status digest (brief 5.14). At most email.digestMaxItems ideas are listed; the rest are counted.
 * Returns null when there is nothing to send.
 */
export function renderStatusDigest(locale: Locale, items: readonly DigestItem[], links: EmailLinks): RenderedEmail | null {
  if (items.length === 0) return null;
  const { t, tp } = createTranslator(locale);
  const ordered = orderDigestItems(items);
  const shown = ordered.slice(0, emailConfig.digestMaxItems);
  const more = ordered.length - shown.length;
  const ideaUrl = (item: DigestItem) => `${links.appUrl}/i/${encodeURIComponent(item.shortId)}`;
  const label = (item: DigestItem) => (item.own ? `${item.title} (${t("email.digest.own")})` : item.title);

  const text = [
    t("email.digest.greeting"),
    "",
    t("email.digest.intro"),
    "",
    ...shown.flatMap((item) => [label(item), t(`status.${item.status}`), ideaUrl(item), ""]),
    ...(more > 0 ? [tp("email.digest.more", more), ""] : []),
  ].join("\n");

  const list = shown
    .map(
      (item) =>
        `<li style="margin:0 0 16px;padding:0">` +
        `<b>${escapeHtml(item.title)}</b>${item.own ? ` <span style="color:#5f7268">(${escapeHtml(t("email.digest.own"))})</span>` : ""}<br>` +
        `${escapeHtml(t(`status.${item.status}`))}<br>` +
        `<a href="${escapeHtml(ideaUrl(item))}" style="color:#17402e;font-weight:bold">${escapeHtml(t("email.digest.open"))}</a></li>`,
    )
    .join("");
  const foot = footer(locale, links);
  const html = page(
    locale,
    `<p style="margin:0 0 12px">${escapeHtml(t("email.digest.greeting"))}</p>` +
      `<p style="margin:0 0 16px">${escapeHtml(t("email.digest.intro"))}</p>` +
      `<ul style="margin:0;padding:0;list-style:none">${list}</ul>` +
      (more > 0 ? `<p style="margin:0">${escapeHtml(tp("email.digest.more", more))}</p>` : "") +
      foot.html,
  );

  return { subject: t("email.digest.subject"), text: text + foot.text, html };
}

/** Minutes to wait before the next try: 15, 30, 60, 120 ... after try 1, 2, 3, 4. */
export function retryDelayMinutes(attempts: number): number {
  return emailConfig.retryBaseMinutes * 2 ** Math.max(0, attempts - 1);
}

/** What to do with a send that failed after this many tries. */
export function afterFailure(attempts: number, now: Date): { result: "failed" } | { result: "retry"; at: Date } {
  if (attempts >= emailConfig.maxAttempts) return { result: "failed" };
  return { result: "retry", at: new Date(now.getTime() + retryDelayMinutes(attempts) * 60_000) };
}
