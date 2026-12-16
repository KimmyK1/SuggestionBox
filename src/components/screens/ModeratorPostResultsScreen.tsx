"use client";

import Link from "next/link";
import { useState } from "react";
import { answerHideReasons, posts as postLimits } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, formatDateTime, ModDialog, PageHeader, RowButton, StatusLine } from "@/components/moderator/ModUi";
import { PhaseTag, PostDates, usePostActions } from "@/components/moderator/PostUi";
import { ResultBar } from "@/components/ui/Bars";
import { Button } from "@/components/ui/Button";
import { Counter, FieldLabel, TextArea } from "@/components/ui/Fields";
import { Option } from "@/components/ui/Option";
import { Tag } from "@/components/ui/Tag";
import { charCount } from "@/lib/ideas";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { resultLabels, resultShares, type PostActionResult, type PostResults, type TextAnswer } from "@/lib/posts";
import { hideAnswer, unhideAnswer } from "@/server/moderator/postActions";

type HideReason = (typeof answerHideReasons)[number];
type HideAction = (input: { id: string; reason: string; note: string }) => Promise<PostActionResult>;
type UnhideAction = (input: { id: string }) => Promise<PostActionResult>;

/*
 * Results of a question (NEW, brief 5.15 point 4, plan O1-26): counts per option or scale value for everyone
 * at once, and text answers page by page. No handle or other trace of who answered (decision Q30); answers
 * that match a hold rule are marked (brief 5.8). A text answer can be hidden with a reason (plan O4-3); it stays
 * listed, greyed, with the reason, and Logg has a row for it. Only admins can show it again (Visa igen).
 */
export function ModeratorPostResultsScreen({
  results,
  isAdmin,
  hide = hideAnswer,
  unhide = unhideAnswer,
}: {
  results: PostResults;
  isAdmin: boolean;
  hide?: HideAction;
  unhide?: UnhideAction;
}) {
  const { t, tp, locale } = useI18n();
  const { post, counts, respondents, texts, visibleTexts, page, hasMore } = results;
  const multi = post.answerType === "multi";
  const { act, busy, message } = usePostActions();
  const [hiding, setHiding] = useState<TextAnswer | null>(null);
  const base = `${moderatorPaths.posts}/${post.id}/svar`;
  const labels = resultLabels(
    post.answerType,
    post.options.map((o) => o.sv),
    post.scaleLow,
    post.scaleHigh,
  );
  // Multiple choice: shares of the people who answered, since one person can pick several options (phase 14).
  const total = multi ? respondents : counts ? counts.reduce((a, b) => a + b, 0) : post.answerType === "text" ? visibleTexts : post.answers;
  const shares = counts ? resultShares(post.answerType, counts, total) : [];
  const anyTexts = post.answerType === "text" && (total > 0 || texts.length > 0 || page > 0);

  return (
    <>
      <PageHeader title={post.title}>
        <div className="flex items-center gap-3">
          <Link href={`${moderatorPaths.posts}/${post.id}`} className="text-[14px] font-bold text-primary underline-offset-2 hover:underline">
            {t("mod.posts.results.edit")}
          </Link>
          <Link href={moderatorPaths.posts} className="text-[14px] font-bold text-primary underline-offset-2 hover:underline">
            {t("mod.posts.results.back")}
          </Link>
        </div>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13.5px] text-muted">
        <PhaseTag phase={post.phase} />
        <span>{t(`mod.posts.kinds.${post.kind}`)}</span>
        {post.answerType && <span>· {t(`mod.posts.answerTypes.${post.answerType}`)}</span>}
        <span>· {t(`sources.${post.source}`)}</span>
        <span>·</span>
        <PostDates opensAt={post.opensAt} closesAt={post.closesAt} />
      </div>

      {post.kind === "council_question" ? (
        <Card className="max-w-[760px] p-6">
          <p className="text-[14px] leading-[1.45]">{t("mod.posts.results.councilNote", { ideas: tp("mod.posts.ideasN", post.linkedIdeas) })}</p>
        </Card>
      ) : post.kind === "info" ? (
        <Card className="max-w-[760px] p-6">
          <p className="text-[14px] leading-[1.45]">{t("mod.posts.results.infoNote")}</p>
        </Card>
      ) : (
        <Card className="max-w-[760px] p-6">
          <h2 className="mb-3 text-[15px] font-bold">{multi ? tp("peopleN", total) : tp("answersN", total)}</h2>
          {total === 0 && !anyTexts && <p className="text-[14px] text-muted">{t("mod.posts.results.noAnswers")}</p>}
          {counts && total > 0 && counts.map((c, k) => <ResultBar key={k} label={`${labels[k]} (${c})`} value={`${shares[k]}%`} share={c / total} />)}
          {multi && counts && total > 0 && <p className="mt-1 text-[13px] leading-[1.45] text-muted">{t("multiResultsNote")}</p>}

          {anyTexts && (
            <>
              <p className="mb-3 text-[13.5px] leading-[1.45] text-muted">{t("mod.posts.results.textsIntro")}</p>
              <StatusLine message={message?.text ?? null} tone={message?.tone} />
              <ul className="mt-1 flex flex-col gap-2">
                {texts.map((a) => (
                  <li key={a.id} className="rounded-sm-btn border border-line bg-surface px-3.5 py-3">
                    <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                      <span>{formatDateTime(a.createdAt, locale)}</span>
                      {a.rule && <Tag tone="amber">{t("mod.posts.results.marked", { rule: t(`mod.rules.${a.rule}` as Parameters<typeof t>[0]) })}</Tag>}
                      {a.hidden && <Tag tone="neutral">{t("mod.posts.results.hiddenTag", { reason: t(`removeReasons.${a.hidden.reason as HideReason}`) })}</Tag>}
                      {!a.hidden && (
                        <RowButton tone="danger" className="ml-auto" disabled={busy} onClick={() => setHiding(a)}>
                          {t("mod.posts.results.hide")}
                        </RowButton>
                      )}
                      {a.hidden && isAdmin && (
                        <RowButton
                          className="ml-auto"
                          disabled={busy}
                          onClick={() => void act(a.id, () => unhide({ id: a.id }), () => t("mod.posts.done.unhidden"))}
                        >
                          {t("mod.posts.results.unhide")}
                        </RowButton>
                      )}
                    </div>
                    <p className={a.hidden ? "text-[14px] leading-[1.45] whitespace-pre-line text-muted line-through" : "text-[14px] leading-[1.45] whitespace-pre-line"}>
                      {a.text}
                    </p>
                    {a.hidden?.note && <p className="mt-1.5 text-[13px] leading-[1.45] text-muted">{t("mod.posts.results.hiddenNote", { note: a.hidden.note })}</p>}
                  </li>
                ))}
              </ul>
              {(page > 0 || hasMore) && (
                <nav className="mt-3 flex gap-2" aria-label={t("mod.posts.results.texts")}>
                  {page > 0 && (
                    <Link className="min-h-10 rounded-sm-btn border border-line bg-surface px-3.5 py-2 text-[14px] font-bold" href={`${base}?sida=${page - 1}`}>
                      {t("mod.posts.results.newer")}
                    </Link>
                  )}
                  {hasMore && (
                    <Link className="min-h-10 rounded-sm-btn border border-line bg-surface px-3.5 py-2 text-[14px] font-bold" href={`${base}?sida=${page + 1}`}>
                      {t("mod.posts.results.older")}
                    </Link>
                  )}
                </nav>
              )}
            </>
          )}
        </Card>
      )}

      <ModDialog open={hiding !== null} title={t("mod.posts.hideDialog.title")} onClose={() => setHiding(null)}>
        {hiding && (
          <HideForm
            answer={hiding}
            busy={busy}
            onCancel={() => setHiding(null)}
            onHide={async (reason, note) => {
              const ok = await act(hiding.id, () => hide({ id: hiding.id, reason, note }), () => t("mod.posts.done.hidden"));
              if (ok) setHiding(null);
            }}
          />
        )}
      </ModDialog>
    </>
  );
}

function HideForm({
  answer,
  busy,
  onCancel,
  onHide,
}: {
  answer: TextAnswer;
  busy: boolean;
  onCancel: () => void;
  onHide: (reason: HideReason, note: string) => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState<HideReason | null>(null);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (reason && charCount(note) <= postLimits.hideNoteMax) onHide(reason, note);
      }}
    >
      <p className="mb-4 rounded-sm-btn border border-line bg-surface px-3.5 py-3 text-[14px] leading-[1.45] whitespace-pre-line">{answer.text}</p>
      <div role="radiogroup" aria-label={t("mod.removeDialog.reason")}>
        <div className="mb-2 text-label">{t("mod.removeDialog.reason")}</div>
        {answerHideReasons.map((key) => (
          <Option key={key} on={reason === key} onClick={() => setReason(key)} className="mb-1.5 py-2.5 text-[14px]">
            {t(`removeReasons.${key}`)}
          </Option>
        ))}
      </div>
      <FieldLabel htmlFor="mod-hide-note" className="mt-3">
        {t("mod.removeDialog.note")}
      </FieldLabel>
      <TextArea id="mod-hide-note" className="h-20" value={note} onChange={(e) => setNote(e.target.value)} />
      <Counter count={charCount(note)} max={postLimits.hideNoteMax} />
      <p className="mt-1 text-[13px] leading-normal text-muted">{t("mod.posts.hideDialog.note")}</p>
      {tried && !reason && (
        <p role="alert" className="mt-2 text-[13px] font-semibold text-red">
          {t("mod.removeDialog.pickReason")}
        </p>
      )}
      <div className="mt-5 flex gap-2.5">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("mod.cancel")}
        </Button>
        <Button type="submit" variant="secondary" className="border-red text-red" disabled={busy}>
          {busy ? t("mod.busy") : t("mod.posts.hideDialog.confirm")}
        </Button>
      </div>
    </form>
  );
}
