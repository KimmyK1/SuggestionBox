"use client";

import type { ReactNode } from "react";
import { ErrorLine } from "@/components/ui/Fields";
import { useI18n } from "@/i18n/I18nProvider";
import { CodeSheet } from "./CodeSheet";
import { ConsentSheet } from "./ConsentSheet";
import { DeleteAccountSheet } from "./DeleteAccountSheet";
import { SignInSheet } from "./SignInSheet";
import { AppHeader, SharedWarning } from "@/components/youth/Chrome";

/*
 * Development only (/dev/sign-in): the new sign-in screens side by side, for review before polishing.
 * Buttons are live: pressing them calls the real server actions, so do not press them here.
 */

function Frame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <figure className="m-0">
      <figcaption className="mb-2 text-label text-muted">{label}</figcaption>
      <div className="relative h-[620px] w-[390px] overflow-hidden rounded-[24px] border border-line bg-bg">
        <div className="absolute inset-0 bg-scrim" />
        <div className="absolute inset-x-0 bottom-0 flex max-h-[91%] flex-col rounded-t-sheet bg-sheet shadow-(--shadow-sheet)">
          {children}
        </div>
      </div>
    </figure>
  );
}

const noop = () => {};

export function SignInPreviewScreen() {
  const { t } = useI18n();
  return (
    <main className="min-h-dvh bg-page p-6 text-ink">
      <h1 className="mb-1 text-page-title">Sign-in screens (phase 3)</h1>
      <ErrorLine className="mb-4" message="Development only. The buttons call the real server actions: look, do not press." />
      <div className="flex flex-wrap gap-6">
        <Frame label="1. Logga in">
          <SignInSheet initialEmail="" onClose={noop} onSent={noop} />
        </Frame>
        <Frame label="2. Kod">
          <CodeSheet email="namn@exempel.se" onClose={noop} onChangeEmail={noop} onVerified={noop} toast={noop} />
        </Frame>
        <Frame label="3. Samtycke">
          <ConsentSheet onClose={noop} onAccepted={noop} />
        </Frame>
        <Frame label={`4. ${t("auth.deleteTitle")}`}>
          <DeleteAccountSheet onClose={noop} onDeleted={noop} />
        </Frame>
        <figure className="m-0">
          <figcaption className="mb-2 text-label text-muted">5. {t("auth.shared")} (phase 14): header and warning</figcaption>
          <div className="relative h-[260px] w-[390px] overflow-hidden rounded-[24px] border border-line bg-bg">
            <AppHeader onSettings={noop} onSharedSignOut={noop} />
            <SharedWarning secondsLeft={42} />
          </div>
        </figure>
      </div>
    </main>
  );
}
