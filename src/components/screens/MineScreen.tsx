"use client";

import { useEffect } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { MyIdeaCard } from "@/components/youth/MyIdeaCard";
import { PageTitle } from "@/components/youth/Chrome";
import { useYouth } from "@/components/youth/YouthContext";

/*
 * Mina idéer (brief 5.12). Signed out: an empty state with "Logga in" (NEW).
 * Signed in: the person's own ideas, newest first, with status tag and stepper; held ones show "Granskas",
 * removed ones "Borttagen" with the reason category. Ideas still Ny can be deleted (decision Q24).
 */
export function MineScreen() {
  const { t } = useI18n();
  const { requireSignIn, signedIn, myIdeas, myIdeasFailed, loadMyIdeas, openDetail, deleteIdea } = useYouth();

  useEffect(() => {
    if (signedIn && myIdeas === null && !myIdeasFailed) loadMyIdeas();
  }, [signedIn, myIdeas, myIdeasFailed, loadMyIdeas]);

  const empty = (title: string, body: string, action?: { label: string; onClick: () => void }) => (
    <div className="flex flex-1 flex-col items-center justify-center gap-2.5 p-5 text-center">
      <h3 className="text-[22px] leading-[1.15] font-extrabold text-balance">{title}</h3>
      <p className="max-w-[300px] text-[14px] leading-[1.45] text-muted">{body}</p>
      {action && (
        <Button small className="mt-2" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );

  let body;
  if (!signedIn) body = empty(t("mineSignedOutTitle"), t("mineSignedOut"), { label: t("signIn"), onClick: requireSignIn });
  else if (myIdeasFailed) body = empty(t("loadErrorTitle"), t("loadError"), { label: t("retry"), onClick: loadMyIdeas });
  else if (myIdeas === null)
    body = (
      <p className="mt-6 text-center text-[14px] text-muted" role="status">
        {t("mineLoading")}
      </p>
    );
  else if (myIdeas.length === 0) body = empty(t("mineEmptyTitle"), t("mineEmpty"));
  else
    body = (
      <ul>
        {myIdeas.map((idea) => {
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
            <li key={idea.id}>
              <MyIdeaCard
                idea={idea}
                onOpen={open}
                onDelete={!idea.merge && idea.status === "new" && idea.visibility !== "removed" ? () => deleteIdea(idea) : undefined}
              />
            </li>
          );
        })}
      </ul>
    );

  return (
    <div className="flex flex-1 animate-fade flex-col">
      <PageTitle title={t("nav.mine")} sub={t("mineS")} />
      {body}
    </div>
  );
}
