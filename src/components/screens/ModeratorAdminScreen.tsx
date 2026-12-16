"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { moderator } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, formatDateTime, ModDialog, PageHeader, RowButton, StatusLine } from "@/components/moderator/ModUi";
import { RetentionSection } from "@/components/moderator/RetentionSection";
import { Button } from "@/components/ui/Button";
import { FieldLabel, TextInput } from "@/components/ui/Fields";
import { moderatorPaths } from "@/lib/moderatorAccess";
import type { ModActionResult, StaffMember } from "@/lib/moderator";
import type { RetentionOverview } from "@/lib/retention";
import { inviteModerator, resendInvite, resetTwoFactor, setModeratorActive } from "@/server/moderator/actions";

/*
 * Admin (NEW, brief 5.15): invite moderators by email, deactivate and reactivate them, see their last sign-in.
 * "Skicka ny inbjudan" shows for moderators who never used their link (it lasts 10 minutes).
 * Datarensning (phase 12) shows the retention rules and a dry run of the nightly job, read only.
 */
export function ModeratorAdminScreen({ members, retention }: { members: StaffMember[]; retention: RetentionOverview }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [confirm, setConfirm] = useState<StaffMember | null>(null);
  const [resetting, setResetting] = useState<StaffMember | null>(null);

  const run = async (action: () => Promise<ModActionResult>, done: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setMessage(null);
    const result = await action().catch((): ModActionResult => ({ ok: false, error: "generic" }));
    setBusy(false);
    if (!result.ok && result.error === "session") {
      router.replace(moderatorPaths.login);
      return false;
    }
    setMessage(result.ok ? { text: done, tone: "ok" } : { text: t(`mod.errors.${result.error}`), tone: "error" });
    startRefresh(() => router.refresh());
    return result.ok;
  };

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    const sentTo = email.trim();
    const ok = await run(() => inviteModerator({ name, email, locale }), t("mod.admin.invited", { email: sentTo }));
    if (ok) {
      setName("");
      setEmail("");
    }
  };

  const disabled = busy || refreshing;

  return (
    <>
      <PageHeader title={t("mod.admin.title")} intro={t("mod.admin.intro")} />

      <Card className="mb-6 p-5">
        <h2 className="text-q-title">{t("mod.admin.inviteTitle")}</h2>
        <p className="mt-1 mb-4 text-[14px] text-muted">{t("mod.admin.inviteSub")}</p>
        <form onSubmit={invite} className="flex flex-wrap items-end gap-3" noValidate>
          <div className="w-[260px]">
            <FieldLabel htmlFor="invite-name">{t("mod.admin.name")}</FieldLabel>
            <TextInput id="invite-name" autoComplete="off" maxLength={moderator.displayNameMax} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="w-[320px]">
            <FieldLabel htmlFor="invite-email">{t("mod.admin.email")}</FieldLabel>
            <TextInput id="invite-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <Button type="submit" small className="min-h-[50px] px-5" disabled={disabled || !name.trim() || !email.trim()}>
            {busy ? t("mod.admin.inviteBusy") : t("mod.admin.invite")}
          </Button>
        </form>
      </Card>

      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-q-title">{t("mod.admin.staffTitle")}</h2>
        <StatusLine message={message?.text ?? null} tone={message?.tone} />
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left text-[14px]">
          <thead>
            <tr className="border-b border-line text-[12.5px] font-bold text-muted">
              <th scope="col" className="py-2.5 pr-4 pl-4">{t("mod.admin.columns.name")}</th>
              <th scope="col" className="py-2.5 pr-4">{t("mod.admin.columns.email")}</th>
              <th scope="col" className="py-2.5 pr-4">{t("mod.admin.columns.role")}</th>
              <th scope="col" className="py-2.5 pr-4">{t("mod.admin.columns.state")}</th>
              <th scope="col" className="py-2.5 pr-4">{t("mod.admin.columns.lastSignIn")}</th>
              <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.admin.columns.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const state = !m.active ? "inactive" : m.hasTotp ? "active" : "pending";
              // A used link signs the person in once, so no sign-in yet means the link was never used.
              const canResend = state === "pending" && m.role === "moderator" && !m.isSelf && !m.lastSignInAt;
              return (
                <tr key={m.id} className="border-b border-line last:border-b-0">
                  <td className="py-3 pr-4 pl-4 font-bold">
                    {m.name ?? ""}
                    {m.isSelf && <span className="ml-1.5 font-semibold text-muted">({t("mod.admin.you")})</span>}
                  </td>
                  <td className="py-3 pr-4">{m.email}</td>
                  <td className="py-3 pr-4">{t(`mod.roles.${m.role}`)}</td>
                  <td className="py-3 pr-4">
                    <span
                      title={state === "pending" ? t("mod.admin.pendingHint") : undefined}
                      className={
                        state === "active"
                          ? "rounded-full bg-mint px-2.5 py-1 text-[12px] font-bold text-mint-text"
                          : state === "pending"
                            ? "rounded-full bg-amber-soft px-2.5 py-1 text-[12px] font-bold text-amber-text"
                            : "rounded-full bg-tag-neutral px-2.5 py-1 text-[12px] font-bold text-muted"
                      }
                    >
                      {t(`mod.admin.states.${state}`)}
                    </span>
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap text-muted">
                    {m.lastSignInAt ? formatDateTime(m.lastSignInAt, locale) : t("mod.admin.never")}
                  </td>
                  <td className="py-2.5 pr-4 text-right whitespace-nowrap">
                    {canResend && (
                      <RowButton
                        className="mr-2"
                        disabled={disabled}
                        onClick={() => run(() => resendInvite({ id: m.id }), t("mod.admin.resent", { email: m.email }))}
                      >
                        {t("mod.admin.resend")}
                      </RowButton>
                    )}
                    {!m.isSelf && m.active && m.hasTotp && (
                      <RowButton className="mr-2" disabled={disabled} onClick={() => setResetting(m)}>
                        {t("mod.admin.resetMfa")}
                      </RowButton>
                    )}
                    {!m.isSelf &&
                      (m.active ? (
                        <RowButton tone="danger" disabled={disabled} onClick={() => setConfirm(m)}>
                          {t("mod.admin.deactivate")}
                        </RowButton>
                      ) : (
                        <RowButton
                          disabled={disabled}
                          onClick={() => run(() => setModeratorActive({ id: m.id, active: true }), t("mod.admin.reactivated"))}
                        >
                          {t("mod.admin.reactivate")}
                        </RowButton>
                      ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <RetentionSection overview={retention} />

      <ModDialog open={confirm !== null} title={t("mod.admin.deactivateTitle")} onClose={() => setConfirm(null)}>
        {confirm && (
          <>
            <p className="text-[14px] leading-[1.5] text-(color:--color-body)">
              {t("mod.admin.deactivateBody", { name: confirm.name ?? confirm.email })}
            </p>
            <div className="mt-5 flex gap-2.5">
              <Button variant="secondary" onClick={() => setConfirm(null)} disabled={disabled}>
                {t("mod.cancel")}
              </Button>
              <Button
                variant="secondary"
                className="border-red text-red"
                disabled={disabled}
                onClick={async () => {
                  const ok = await run(() => setModeratorActive({ id: confirm.id, active: false }), t("mod.admin.deactivated"));
                  if (ok) setConfirm(null);
                }}
              >
                {t("mod.admin.deactivate")}
              </Button>
            </div>
          </>
        )}
      </ModDialog>

      <ModDialog open={resetting !== null} title={t("mod.admin.resetTitle")} onClose={() => setResetting(null)}>
        {resetting && (
          <>
            <p className="text-[14px] leading-[1.5] text-(color:--color-body)">
              {t("mod.admin.resetBody", { name: resetting.name ?? resetting.email })}
            </p>
            <div className="mt-5 flex gap-2.5">
              <Button variant="secondary" onClick={() => setResetting(null)} disabled={disabled}>
                {t("mod.cancel")}
              </Button>
              <Button
                variant="secondary"
                className="border-red text-red"
                disabled={disabled}
                onClick={async () => {
                  const ok = await run(() => resetTwoFactor({ id: resetting.id }), t("mod.admin.resetDone"));
                  if (ok) setResetting(null);
                }}
              >
                {t("mod.admin.resetMfa")}
              </Button>
            </div>
          </>
        )}
      </ModDialog>
    </>
  );
}
