"use client";

import { useState, type ReactNode } from "react";
import type { Locale } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { ErrorLine } from "@/components/ui/Fields";
import {
  renderEventChange,
  renderEventInvite,
  renderInactivityNotice,
  renderStatusDigest,
  type DigestItem,
  type EventChangeEmail,
  type InviteEmail,
  type RenderedEmail,
} from "@/lib/email";
import type { InviteLink, InviteView } from "@/lib/events";
import { dryRunOutbox } from "@/server/email/devActions";
import { NotifySheet } from "./NotifySheet";
import { InviteAnswerScreen, type InviteAnswerState } from "./InviteAnswerScreen";
import { UnsubscribeScreen } from "./UnsubscribeScreen";

/*
 * Development only (/dev/emails, phases 9, 10 and 12): the status digest, the event invite and the inactivity
 * notice in both languages,
 * rendered by the same functions the sender uses, plus the Notiser sheet, the unsubscribe page and the invite
 * answer page in their states.
 * The sheets and the page are in preview mode: their buttons save nothing. The dry run only reads the queue.
 */

const links = { appUrl: "http://localhost:3000", unsubscribeToken: "exempel-token" };

const one: DigestItem[] = [{ shortId: "idea1", title: "Skatepark vid Brommaplan", status: "sent_to_council", own: true }];

const many: DigestItem[] = [
  { shortId: "idea2", title: "Bowlingkväll för unga", status: "under_review", own: false },
  { shortId: "idea1", title: "Skatepark vid Brommaplan", status: "accepted", own: true },
  { shortId: "idea3", title: "Gratis wifi i parken", status: "not_now", own: false },
  ...Array.from({ length: 10 }, (_, i): DigestItem => ({ shortId: `x${i}`, title: `Exempelidé ${i + 1}`, status: "under_review", own: false })),
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-q-title">{title}</h2>
      {children}
    </section>
  );
}

/* An invite a week ahead, at 18:00 to 20:00 Stockholm time in winter. The answer links are examples. */
const inviteStart = new Date(Date.now() + 7 * 86_400_000);
inviteStart.setUTCHours(17, 0, 0, 0);
const invite: InviteEmail = {
  title: "Bowlingkväll på Brommaplan",
  description: "Vi bjuder på första serien. Ta med en kompis!",
  place: "Brommaplan",
  startsAt: inviteStart.toISOString(),
  endsAt: new Date(inviteStart.getTime() + 2 * 3_600_000).toISOString(),
  yesUrl: "http://localhost:3000/mejl/svar?t=exempel&a=yes&s=exempel",
  noUrl: "http://localhost:3000/mejl/svar?t=exempel&a=no&s=exempel",
};
const answerLink: InviteLink = { token: "exempel", answer: "yes", signatures: { yes: "exempel", no: "exempel" } };
/* A new time and place for the same event (plan Q5); the cancel email uses the same sample. */
const changed: EventChangeEmail = {
  change: "changed",
  title: invite.title,
  place: "Mariehälls fritidsgård",
  startsAt: new Date(inviteStart.getTime() + 86_400_000).toISOString(),
  endsAt: null,
};
const answerView: NonNullable<InviteView> = { state: "ok", title: invite.title, titleEn: "Bowling night at Brommaplan", place: invite.place, startsAt: invite.startsAt, endsAt: invite.endsAt, answer: null };

function DigestPreview({ locale, items }: { locale: Locale; items: DigestItem[] }) {
  const email = renderStatusDigest(locale, items, links);
  if (!email) return null;
  return <EmailFrame locale={locale} email={email} />;
}

function EmailFrame({ locale, email }: { locale: Locale; email: RenderedEmail }) {
  const { t } = useI18n();
  return (
    <figure className="m-0 w-[440px] max-w-full">
      <figcaption className="mb-2 text-label text-muted">{locale === "en" ? "English" : "Svenska"}</figcaption>
      <p className="mb-2 text-[14px]">
        <span className="font-bold">{t("dev.emails.subject")}:</span> {email.subject}
      </p>
      <div className="mb-1 text-label text-muted">{t("dev.emails.html")}</div>
      {/* Email HTML is always light, like most mail programs show it. sandbox: no scripts, links do not open. */}
      <iframe title={`${email.subject} (${locale})`} srcDoc={email.html} sandbox="" className="h-[420px] w-full rounded-card border border-line bg-white" />
      <details className="mt-2">
        <summary className="cursor-pointer text-[13.5px] font-semibold text-muted">{t("dev.emails.text")}</summary>
        <pre className="mt-2 overflow-x-auto rounded-sm-btn bg-soft p-3 text-[12.5px] whitespace-pre-wrap">{email.text}</pre>
      </details>
    </figure>
  );
}

function SheetFrame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <figure className="m-0">
      <figcaption className="mb-2 text-label text-muted">{label}</figcaption>
      <div className="relative h-[620px] w-[390px] overflow-hidden rounded-[24px] border border-line bg-bg">
        <div className="absolute inset-0 bg-scrim" />
        <div className="absolute inset-x-0 bottom-0 flex max-h-[91%] flex-col rounded-t-sheet bg-sheet shadow-(--shadow-sheet)">{children}</div>
      </div>
    </figure>
  );
}

function PageFrame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <figure className="m-0">
      <figcaption className="mb-2 text-label text-muted">{label}</figcaption>
      <div className="h-[520px] w-[390px] overflow-auto rounded-[24px] border border-line bg-bg">{children}</div>
    </figure>
  );
}

const noop = () => {};

export function EmailPreviewScreen() {
  const { t, locale, setLocale } = useI18n();
  const [dryRun, setDryRun] = useState<{ busy: boolean; text: string | null; error: boolean }>({ busy: false, text: null, error: false });

  const runDry = async () => {
    setDryRun({ busy: true, text: null, error: false });
    const result = await dryRunOutbox().catch(() => ({ ok: false as const, error: "unknown" }));
    setDryRun(
      result.ok
        ? { busy: false, text: t("dev.emails.dryRunResult", { n: result.wouldSend }), error: false }
        : { busy: false, text: t("dev.emails.dryRunError", { error: result.error }), error: true },
    );
  };

  return (
    <main className="min-h-dvh bg-page p-6 text-ink">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="mb-1 text-page-title">{t("dev.emails.title")}</h1>
          <p className="text-[14px] text-muted">{t("dev.emails.sub")}</p>
        </div>
        <Button variant="secondary" small onClick={() => setLocale(locale === "sv" ? "en" : "sv")}>
          {t("dev.toggleLang")}
        </Button>
      </div>

      <Section title={t("dev.emails.digestOne")}>
        <div className="flex flex-wrap gap-6">
          <DigestPreview locale="sv" items={one} />
          <DigestPreview locale="en" items={one} />
        </div>
      </Section>

      <Section title={t("dev.emails.digestMany")}>
        <div className="flex flex-wrap gap-6">
          <DigestPreview locale="sv" items={many} />
          <DigestPreview locale="en" items={many} />
        </div>
      </Section>

      <Section title={t("dev.emails.invite")}>
        <div className="flex flex-wrap gap-6">
          <EmailFrame locale="sv" email={renderEventInvite("sv", invite, links)} />
          <EmailFrame locale="en" email={renderEventInvite("en", { ...invite, title: "Bowling night at Brommaplan", description: "The first game is on us. Bring a friend!" }, links)} />
        </div>
      </Section>

      <Section title={t("dev.emails.eventChange")}>
        <div className="flex flex-wrap gap-6">
          <EmailFrame locale="sv" email={renderEventChange("sv", changed, links)} />
          <EmailFrame locale="en" email={renderEventChange("en", { ...changed, title: "Bowling night at Brommaplan" }, links)} />
          <EmailFrame locale="sv" email={renderEventChange("sv", { ...changed, change: "cancelled" }, links)} />
          <EmailFrame locale="en" email={renderEventChange("en", { ...changed, change: "cancelled", title: "Bowling night at Brommaplan" }, links)} />
        </div>
      </Section>

      <Section title={t("dev.emails.inactivity")}>
        <div className="flex flex-wrap gap-6">
          <EmailFrame locale="sv" email={renderInactivityNotice("sv", "2027-01-15T03:17:00Z", links.appUrl)} />
          <EmailFrame locale="en" email={renderInactivityNotice("en", "2027-01-15T03:17:00Z", links.appUrl)} />
        </div>
      </Section>

      <Section title={t("dev.emails.inviteAnswer")}>
        <div className="flex flex-wrap gap-6">
          {(["ask", "done", "used", "expired", "gone"] as InviteAnswerState[]).map((state) => (
            <PageFrame key={state} label={state}>
              <InviteAnswerScreen
                link={state === "gone" ? null : answerLink}
                view={state === "gone" ? null : { ...answerView, answer: state === "used" ? "yes" : null }}
                lang={null}
                preview={{ state, saved: "yes" }}
              />
            </PageFrame>
          ))}
        </div>
      </Section>

      <Section title={t("notifications")}>
        <div className="flex flex-wrap gap-6">
          <SheetFrame label={t("dev.emails.notify")}>
            <NotifySheet first onClose={noop} onDone={noop} toast={noop} preview={{ own: false, voted: false, events: false }} />
          </SheetFrame>
          <SheetFrame label={t("dev.emails.notifySettings")}>
            <NotifySheet first={false} onClose={noop} onDone={noop} toast={noop} preview={{ own: true, voted: false, events: true }} />
          </SheetFrame>
        </div>
      </Section>

      <Section title={t("dev.emails.unsubscribe")}>
        <div className="flex flex-wrap gap-6">
          <PageFrame label="ask">
            <UnsubscribeScreen token="exempel-token" lang={null} preview="ask" />
          </PageFrame>
          <PageFrame label="done">
            <UnsubscribeScreen token="exempel-token" lang={null} preview="done" />
          </PageFrame>
          <PageFrame label="gone">
            <UnsubscribeScreen token={null} lang={null} preview="gone" />
          </PageFrame>
        </div>
      </Section>

      <Section title={t("dev.emails.dryRun")}>
        <p className="mb-3 max-w-[560px] text-[14px] text-muted">{t("dev.emails.dryRunSub")}</p>
        <Button small onClick={runDry} disabled={dryRun.busy}>
          {t("dev.emails.dryRunButton")}
        </Button>
        {dryRun.text && (dryRun.error ? <ErrorLine className="mt-3" message={dryRun.text} /> : <p role="status" className="mt-3 text-[14px] font-semibold text-primary">{dryRun.text}</p>)}
      </Section>
    </main>
  );
}
