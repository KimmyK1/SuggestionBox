import { describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n";
import { inviteWhen, renderEventChange, renderEventInvite, type EventChangeEmail, type InviteEmail } from "./email";

const links = { appUrl: "https://example.test", unsubscribeToken: "tok" };
const invite: InviteEmail = {
  title: "Bowling <på> Brommaplan",
  description: "Rad ett\nRad två",
  place: "Fritidsgården Kulan",
  startsAt: "2026-12-19T17:00:00.000Z",
  endsAt: "2026-12-19T19:00:00.000Z",
  yesUrl: "https://example.test/mejl/svar?t=x&a=yes&s=1",
  noUrl: "https://example.test/mejl/svar?t=x&a=no&s=2",
};

describe("event invite email", () => {
  it.each(["sv", "en"] as const)("is written in %s with both answer links", (locale) => {
    const { t } = createTranslator(locale);
    const mail = renderEventInvite(locale, invite, links);
    expect(mail.subject).toBe(t("email.invite.subject", { title: invite.title }));
    expect(mail.text).toContain(`${t("email.invite.yes")}: ${invite.yesUrl}`);
    expect(mail.text).toContain(`${t("email.invite.no")}: ${invite.noUrl}`);
    expect(mail.html).toContain(`lang="${locale}"`);
    expect(mail.html).toContain(`href="${invite.yesUrl.replace(/&/g, "&amp;")}"`);
    expect(mail.text).toContain(t("email.footer.unsubscribe"));
  });
  it("shows the day and time in Stockholm time", () => {
    expect(inviteWhen("sv", invite.startsAt, invite.endsAt)).toBe("lördag 19 december kl. 18:00 till 20:00");
    expect(inviteWhen("en", invite.startsAt, null)).toBe("Saturday 19 December at 18:00");
    expect(inviteWhen("sv", "2027-06-12T16:30:00.000Z", null)).toBe("lördag 12 juni kl. 18:30");
  });
  it("escapes the texts in the HTML", () => {
    const mail = renderEventInvite("sv", invite, links);
    expect(mail.html).toContain("Bowling &lt;på&gt; Brommaplan");
    expect(mail.html).not.toContain("<på>");
    expect(mail.html).toContain("Rad ett<br>Rad två");
  });
  it("leaves out an empty place and description", () => {
    const mail = renderEventInvite("sv", { ...invite, place: null, description: null }, links);
    expect(mail.text).not.toContain("Kulan");
    expect(mail.text).not.toContain("Rad ett");
  });
  it("carries no address, handle or count", () => {
    const mail = renderEventInvite("sv", invite, links);
    expect(mail.text).not.toMatch(/@/);
    expect(mail.html).not.toMatch(/@/);
  });
});

describe("event change and cancel emails (plan Q5)", () => {
  const changed: EventChangeEmail = {
    change: "changed",
    title: "Filmkväll <ny>",
    place: "Mariehälls fritidsgård",
    startsAt: "2026-12-20T17:30:00.000Z",
    endsAt: null,
  };

  it.each(["sv", "en"] as const)("a change email in %s shows the new time and place and links to Events", (locale) => {
    const { t } = createTranslator(locale);
    const mail = renderEventChange(locale, changed, links);
    expect(mail.subject).toBe(t("email.eventChange.changedSubject", { title: changed.title }));
    expect(mail.text).toContain(t("email.eventChange.changedIntro"));
    expect(mail.text).toContain(inviteWhen(locale, changed.startsAt, null));
    expect(mail.text).toContain("Mariehälls fritidsgård");
    expect(mail.text).toContain(`${t("email.eventChange.open")}: https://example.test/events`);
    expect(mail.text).toContain(t("email.footer.unsubscribe"));
    expect(mail.html).toContain(`lang="${locale}"`);
  });
  it.each(["sv", "en"] as const)("a cancel email in %s says so and leaves out the place", (locale) => {
    const { t } = createTranslator(locale);
    const mail = renderEventChange(locale, { ...changed, change: "cancelled" }, links);
    expect(mail.subject).toBe(t("email.eventChange.cancelledSubject", { title: changed.title }));
    expect(mail.text).toContain(t("email.eventChange.cancelledIntro"));
    expect(mail.text).toContain(t("email.eventChange.cancelledOutro"));
    expect(mail.text).not.toContain("Mariehälls");
  });
  it("has no answer links and escapes the title", () => {
    const mail = renderEventChange("sv", changed, links);
    expect(mail.text).not.toContain("/mejl/svar");
    expect(mail.html).toContain("Filmkväll &lt;ny&gt;");
    expect(mail.html).not.toContain("<ny>");
    expect(mail.text).not.toMatch(/@/);
  });
  it("the two languages have the same texts", () => {
    const sv = createTranslator("sv").t;
    const en = createTranslator("en").t;
    for (const key of ["greeting", "changedSubject", "cancelledSubject", "changedIntro", "cancelledIntro", "changedOutro", "cancelledOutro", "open"] as const) {
      expect(sv(`email.eventChange.${key}`)).not.toBe(`email.eventChange.${key}`);
      expect(en(`email.eventChange.${key}`)).not.toBe(`email.eventChange.${key}`);
    }
  });
});
