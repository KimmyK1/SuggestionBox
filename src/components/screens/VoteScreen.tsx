"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { CyclePill } from "@/components/ui/Badges";
import { RichText } from "@/components/ui/RichText";
import { Segmented } from "@/components/ui/Segmented";
import { useYouth, type VoteMode } from "@/components/youth/YouthContext";

/* Rösta tab: cycle pill and Swipa / Topplista. The swipe deck and the Topplista are not built yet (phase 2, step 2). */
export function VoteScreen() {
  const { t, tp } = useI18n();
  const { data, voteMode, goTab } = useYouth();
  return (
    <>
      <CyclePill>
        <RichText text={t("cycle", { days: tp("days", data.cycle.daysLeft) })} />
      </CyclePill>
      <Segmented<VoteMode>
        label={t("nav.vote")}
        value={voteMode}
        onChange={(mode) => goTab("vote", mode)}
        className="mb-4"
        options={[
          { value: "deck", label: t("swipe") },
          { value: "board", label: t("board") },
        ]}
      />
    </>
  );
}
