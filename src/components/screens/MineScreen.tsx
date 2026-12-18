"use client";

import { useEffect, type ReactNode } from "react";
import { AnimatePresence, m } from "motion/react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { IdeasArt } from "@/components/ui/IdeasArt";
import { type IconName } from "@/components/ui/Icon";
import { EASE_SOFT, useHydrated } from "@/components/motion/Appear";
import { MyIdeaCard } from "@/components/youth/MyIdeaCard";
import { PageTitle } from "@/components/youth/Chrome";
import { useYouth } from "@/components/youth/YouthContext";

/*
 * Mina idéer (brief 5.12). Signed out: an empty state with "Logga in" (NEW).
 * Signed in: the person's own ideas, newest first, compact (phase 14b), with status tag; held ones show "Granskas",
 * removed ones "Borttagen" with the reason category. Ideas still Ny can be deleted (decision Q24).
 */
export function MineScreen() {
  const { t } = useI18n();
  const { requireSignIn, signedIn, myIdeas, myIdeasFailed, loadMyIdeas, openDetail, deleteIdea, openNewIdea } = useYouth();
  const live = useHydrated();

  useEffect(() => {
    if (signedIn && myIdeas === null && !myIdeasFailed) loadMyIdeas();
  }, [signedIn, myIdeas, myIdeasFailed, loadMyIdeas]);

  const empty = (icon: IconName, title: string, body: string, action: { label: string; onClick: () => void }, art?: ReactNode) => (
    <EmptyState
      icon={icon}
      art={art}
      title={title}
      body={body}
      actions={
        <Button small onClick={action.onClick}>
          {action.label}
        </Button>
      }
    />
  );

  let body;
  if (!signedIn) body = empty("mine", t("mineSignedOutTitle"), t("mineSignedOut"), { label: t("signIn"), onClick: requireSignIn }, <IdeasArt />);
  else if (myIdeasFailed) body = empty("q", t("loadErrorTitle"), t("loadError"), { label: t("retry"), onClick: loadMyIdeas });
  else if (myIdeas === null)
    body = (
      <p className="mt-6 text-center text-[14px] text-muted" role="status">
        {t("mineLoading")}
      </p>
    );
  else if (myIdeas.length === 0)
    body = empty("spark", t("mineEmptyTitle"), t("mineEmpty"), { label: t("writeIdea"), onClick: () => openNewIdea(null) });
  else
    body = (
      <ul>
        {/* Cards rise in when the list appears; a deleted idea fades and the list closes the gap (phase 14b). */}
        <AnimatePresence>
          {myIdeas.map((idea, k) => {
            // A merged idea opens the idea it now belongs to (plan N1-19) and can no longer be deleted.
            const kept = idea.merge?.kept ?? null;
            const open = idea.merge
              ? kept && idea.visibility === "public"
                ? () => openDetail(kept)
                : undefined
              : idea.visibility === "public"
                ? () => openDetail(idea)
                : undefined;
            return (
              <m.li
                key={idea.id}
                className="overflow-hidden"
                initial={live ? { opacity: 0, y: 10 } : false}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, height: 0, transition: { duration: 0.26, ease: EASE_SOFT } }}
                transition={{ duration: 0.32, ease: EASE_SOFT, delay: Math.min(k, 8) * 0.035 }}
              >
                <MyIdeaCard
                  idea={idea}
                  onOpen={open}
                  onDelete={!idea.merge && idea.status === "new" && idea.visibility !== "removed" ? () => deleteIdea(idea) : undefined}
                />
              </m.li>
            );
          })}
        </AnimatePresence>
      </ul>
    );

  return (
    <div className="flex flex-1 flex-col">
      <PageTitle title={t("nav.mine")} sub={t("mineS")} icon="sprout" />
      {body}
    </div>
  );
}
