"use client";

import Link from "next/link";
import { useOptimistic, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, ModDialog, PageHeader, RowButton, StatusLine, TabLinks } from "@/components/moderator/ModUi";
import { PhaseTag, PostDates, usePostActions } from "@/components/moderator/PostUi";
import { Button } from "@/components/ui/Button";
import { Tag } from "@/components/ui/Tag";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { canDeletePost, postListTabs, type ModPost, type PostListTab } from "@/lib/posts";
import { closePost, deletePost, publishPost } from "@/server/moderator/postActions";

/*
 * Frågor och inlägg, the list (NEW, brief 5.15 point 4, plan O1-24): tabs Aktiva, Utkast and Stängda,
 * one row per post with its status, dates and answers, and the actions the post's state allows.
 */

type Dialog = { kind: "close" | "delete"; post: ModPost } | null;

export function ModeratorPostsScreen({
  tab,
  posts: allPosts,
  counts,
  notice,
}: {
  tab: PostListTab;
  posts: ModPost[];
  counts: Record<PostListTab, number>;
  /** Message after the form saved (from the address). */
  notice: string | null;
}) {
  const { t, tp } = useI18n();
  const { act, busy, busyId, message } = usePostActions();
  const [dialog, setDialog] = useState<Dialog>(null);
  /* A closed or deleted post leaves this tab at once; it comes back if the action fails (useActionRunner). */
  const [leaving, leave] = useOptimistic<ReadonlySet<string>, string>(new Set(), (prev, id) => new Set([...prev, id]));
  const posts = allPosts.filter((p) => !leaving.has(p.id));
  const status = message ?? (notice ? { text: notice, tone: "ok" as const } : null);

  return (
    <>
      <PageHeader title={t("mod.posts.title")} intro={t("mod.posts.intro")} tour="mod-posts-page">
        <Link
          href={`${moderatorPaths.posts}/ny`}
          className="inline-flex min-h-10 items-center rounded-sm-btn bg-primary px-3.5 text-[14px] font-bold text-on-primary hover:bg-primary-hover"
        >
          {t("mod.posts.new")}
        </Link>
      </PageHeader>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <TabLinks
          label={t("mod.posts.tabsLabel")}
          tabs={postListTabs.map((x) => ({
            href: `${moderatorPaths.posts}?flik=${x.slug}`,
            label: t(`mod.posts.tabs.${x.key}`),
            count: counts[x.key],
            current: x.key === tab,
          }))}
        />
        <StatusLine message={status?.text ?? null} tone={status?.tone} />
      </div>

      <Card className="overflow-x-auto">
        {posts.length === 0 ? (
          <p className="px-5 py-10 text-center text-[14px] font-semibold text-muted">{t(`mod.posts.empty.${tab}`)}</p>
        ) : (
          <table className="w-full min-w-[960px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-line text-[12.5px] font-bold text-muted">
                <th scope="col" className="py-2.5 pr-4 pl-4">{t("mod.posts.columns.title")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.posts.columns.status")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.posts.columns.dates")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.posts.columns.answers")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.posts.columns.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => (
                <tr key={p.id} className="border-b border-line align-top last:border-b-0">
                  <td className="max-w-[420px] py-3 pr-4 pl-4">
                    <div className="font-bold">{p.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
                      <span>{t(`mod.posts.kinds.${p.kind}`)}</span>
                      {p.answerType && <span>· {t(`mod.posts.answerTypes.${p.answerType}`)}</span>}
                      <span>· {t(`sources.${p.source}`)}</span>
                      {p.isSeed && <Tag tone="neutral">{t("mod.posts.sample")}</Tag>}
                    </div>
                  </td>
                  <td className="py-3 pr-4">
                    <PhaseTag phase={p.phase} />
                  </td>
                  <td className="py-3 pr-4 text-[13.5px]">
                    <PostDates opensAt={p.opensAt} closesAt={p.closesAt} />
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    {p.kind === "poll" ? p.answers : p.kind === "council_question" ? tp("mod.posts.ideasN", p.linkedIdeas) : ""}
                  </td>
                  <td className="py-3 pr-4">
                    <div className="flex flex-wrap gap-1.5">
                      <Link
                        href={`${moderatorPaths.posts}/${p.id}`}
                        className="inline-flex min-h-9 items-center rounded-sm-btn border border-line bg-surface px-3 text-[13.5px] font-bold hover:border-line-hover"
                      >
                        {t("mod.posts.actions.edit")}
                      </Link>
                      {p.kind !== "info" && p.phase !== "draft" && (
                        <Link
                          href={`${moderatorPaths.posts}/${p.id}/svar`}
                          className="inline-flex min-h-9 items-center rounded-sm-btn border border-line bg-surface px-3 text-[13.5px] font-bold hover:border-line-hover"
                        >
                          {t("mod.posts.actions.results")}
                        </Link>
                      )}
                      {p.phase === "draft" && (
                        <RowButton
                          tone="primary"
                          disabled={busy}
                          onClick={() => void act(p.id, () => publishPost({ id: p.id }), () => t("mod.posts.done.published"))}
                        >
                          {t("mod.posts.actions.publish")}
                        </RowButton>
                      )}
                      {p.phase === "scheduled" && (
                        <RowButton
                          disabled={busy}
                          onClick={() => void act(p.id, () => closePost({ id: p.id }), () => t("mod.posts.done.unscheduled"))}
                        >
                          {t("mod.posts.actions.unschedule")}
                        </RowButton>
                      )}
                      {p.phase === "open" && p.status === "published" && (
                        <RowButton disabled={busy} onClick={() => setDialog({ kind: "close", post: p })}>
                          {t("mod.posts.actions.close")}
                        </RowButton>
                      )}
                      {canDeletePost(p.phase, p.answers, p.linkedIdeas) && (
                        <RowButton tone="danger" disabled={busy} onClick={() => setDialog({ kind: "delete", post: p })}>
                          {t("mod.posts.actions.delete")}
                        </RowButton>
                      )}
                    </div>
                    {busyId === p.id && <span className="sr-only">{t("mod.busy")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <ModDialog
        open={dialog !== null}
        title={
          dialog ? t(dialog.kind === "close" ? "mod.posts.closeDialog.title" : "mod.posts.deleteDialog.title", { title: dialog.post.title }) : ""
        }
        onClose={() => setDialog(null)}
      >
        {dialog && (
          <>
            <p className="text-[14px] leading-[1.45] text-(color:--color-body)">
              {dialog.kind === "delete"
                ? t("mod.posts.deleteDialog.body")
                : dialog.post.kind === "info"
                  ? t("mod.posts.closeDialog.bodyInfo")
                  : t("mod.posts.closeDialog.body")}
            </p>
            <div className="mt-5 flex gap-2.5">
              <Button variant="secondary" disabled={busy} onClick={() => setDialog(null)}>
                {t("mod.cancel")}
              </Button>
              <Button
                variant={dialog.kind === "delete" ? "secondary" : "primary"}
                disabled={busy}
                className={dialog.kind === "delete" ? "border-red text-red" : undefined}
                onClick={() => {
                  const { post, kind } = dialog;
                  setDialog(null);
                  void (kind === "close"
                    ? act(post.id, () => closePost({ id: post.id }), (r) => t(r.draft ? "mod.posts.done.unscheduled" : "mod.posts.done.closed"), () => leave(post.id))
                    : act(post.id, () => deletePost({ id: post.id }), () => t("mod.posts.done.deleted"), () => leave(post.id)));
                }}
              >
                {t(dialog.kind === "close" ? "mod.posts.closeDialog.confirm" : "mod.posts.deleteDialog.confirm")}
              </Button>
            </div>
          </>
        )}
      </ModDialog>
    </>
  );
}
