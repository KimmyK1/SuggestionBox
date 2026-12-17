"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { defaultEstSeconds, posts as limitsFor, sources } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, PageHeader, StatusLine } from "@/components/moderator/ModUi";
import { PhaseTag, usePostErrorText } from "@/components/moderator/PostUi";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Counter, FieldLabel, TextArea, TextInput } from "@/components/ui/Fields";
import { charCount } from "@/lib/ideas";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { answerTypes, formEnglishMissing, hasOptions, postKinds, postListTabs, postTabOf, type EditablePost, type PostForm } from "@/lib/posts";
import type { PostField } from "@/server/posts/validate";
import { publishPost, savePost } from "@/server/moderator/postActions";

/*
 * Frågor och inlägg, the form (NEW, brief 5.15 point 4, plan O1-1 to O1-13). One form for council questions,
 * polls and info posts; fields that may no longer change are read only, with the reason.
 */

function Section({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="border-b border-line px-6 py-5 last:border-b-0">
      {title && <h2 className="mb-1 text-[15px] font-bold">{title}</h2>}
      {hint && <p className="mb-3 text-[13px] leading-[1.45] text-muted">{hint}</p>}
      {children}
    </div>
  );
}

function FieldError({ id, text }: { id: string; text: string | null }) {
  if (!text) return null;
  return (
    <p id={id} className="mt-1.5 text-[13px] font-semibold text-red">
      {text}
    </p>
  );
}

function Locked({ text }: { text: string }) {
  return <p className="mt-2 text-[13px] font-semibold text-amber-text">{text}</p>;
}

export function ModeratorPostFormScreen({ post }: { post: EditablePost }) {
  const { t } = useI18n();
  const router = useRouter();
  const errorText = usePostErrorText();
  const [form, setForm] = useState<PostForm>(post.form);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; field: PostField | null } | null>(null);
  const isNew = post.id === null;
  const { locks } = post;
  const set = <K extends keyof PostForm>(key: K, value: PostForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const fieldText = (field: PostField): string => {
    const vars = {
      min: field === "options" ? limitsFor.optionsMin : limitsFor.titleMin,
      max:
        field === "options"
          ? limitsFor.optionsMax
          : field === "body" || field === "bodyEn"
            ? limitsFor.bodyMax
            : field === "whatNext" || field === "whatNextEn"
              ? limitsFor.whatNextMax
              : field === "scale"
                ? limitsFor.scaleLabelMax
                : field === "estSeconds"
                  ? limitsFor.estSecondsMax
                  : limitsFor.titleMax,
      optionMax: limitsFor.optionMax,
      days: limitsFor.maxOpenDays,
    };
    return t(`mod.posts.form.fieldErrors.${field}`, vars);
  };
  const errorFor = (field: PostField) => (error?.field === field ? error.text : null);

  const submit = async (publish: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const saved = await savePost({ id: post.id, form }).catch(() => ({ ok: false as const, error: "generic" as const }));
    if (!saved.ok) {
      setBusy(false);
      if (saved.error === "session") {
        router.replace(moderatorPaths.login);
        return;
      }
      const field = "field" in saved && saved.field ? (saved.field as PostField) : null;
      setError({ field, text: field ? fieldText(field) : errorText(saved.error) });
      if (saved.error === "locked" || saved.error === "gone") router.refresh();
      return;
    }
    let phase = post.phase;
    if (publish) {
      const published = await publishPost({ id: saved.id }).catch(() => ({ ok: false as const, error: "generic" as const }));
      if (!published.ok) {
        setBusy(false);
        setError({ field: published.error === "dates" ? "closes" : null, text: errorText(published.error) });
        // The draft is saved: from now on the form edits it.
        if (isNew) router.replace(`${moderatorPaths.posts}/${saved.id}`);
        return;
      }
      phase = form.opensDate ? "scheduled" : "open";
    }
    const tab = postListTabs.find((x) => x.key === postTabOf(phase))?.slug ?? "aktiva";
    // A new navigation reads the list fresh from the server (dynamic pages are not kept), so no extra refresh.
    router.push(`${moderatorPaths.posts}?flik=${tab}&klart=${publish ? "publicerad" : "sparad"}`);
  };

  const kind = form.kind;
  const isPoll = kind === "poll";
  const isInfo = kind === "info";

  return (
    <>
      <PageHeader title={isNew ? t("mod.posts.form.newTitle") : t("mod.posts.form.editTitle")}>
        <Link href={moderatorPaths.posts} className="text-[14px] font-bold text-primary underline-offset-2 hover:underline">
          {t("mod.posts.form.back")}
        </Link>
      </PageHeader>
      {!isNew && (
        <div className="mb-3 flex items-center gap-2">
          <PhaseTag phase={post.phase} />
        </div>
      )}

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
        className="max-w-[820px]"
      >
        <Card>
          <Section title={t("mod.posts.form.kind")} hint={t(`mod.posts.kindHints.${kind}`)}>
            <div role="group" aria-label={t("mod.posts.form.kind")} className="flex flex-wrap gap-2">
              {postKinds.map((k) => (
                <Chip key={k} on={kind === k} disabled={locks.kind} onClick={() => set("kind", k)} data-tour={`mod-kind-${k}`}>
                  {t(`mod.posts.kinds.${k}`)}
                </Chip>
              ))}
            </div>
            {isPoll && (
              <>
                <p className="mt-4 mb-2 text-label">{t("mod.posts.form.answerType")}</p>
                <div role="group" aria-label={t("mod.posts.form.answerType")} className="flex flex-wrap gap-2">
                  {answerTypes.map((a) => (
                    <Chip key={a} on={form.answerType === a} disabled={locks.kind} onClick={() => set("answerType", a)}>
                      {t(`mod.posts.answerTypes.${a}`)}
                    </Chip>
                  ))}
                </div>
              </>
            )}
            {locks.kind && <Locked text={t("mod.posts.form.locked.kind")} />}
            <FieldError id="err-kind" text={errorFor("kind")} />

            <p className="mt-4 mb-2 text-label">{t("mod.posts.form.source")}</p>
            <div role="group" aria-label={t("mod.posts.form.source")} className="flex flex-wrap gap-2">
              {sources.map((s) => (
                <Chip key={s.key} on={form.source === s.key} color={s.color} textColor={s.text} onTextColor={s.on} onClick={() => set("source", s.key)}>
                  {t(`sources.${s.key}`)}
                </Chip>
              ))}
            </div>
            <FieldError id="err-source" text={errorFor("source")} />
          </Section>

          <Section>
            <FieldLabel htmlFor="post-title">{t("mod.posts.form.title")}</FieldLabel>
            <p className="-mt-1 mb-2 text-[13px] text-muted">
              {t("mod.posts.form.titleHint", { min: limitsFor.titleMin, max: limitsFor.titleMax })}
            </p>
            <TextInput
              id="post-title"
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              invalid={Boolean(errorFor("title"))}
              aria-describedby="err-title"
            />
            <Counter count={charCount(form.title.trim())} max={limitsFor.titleMax} />
            <FieldError id="err-title" text={errorFor("title")} />
            <FieldLabel htmlFor="post-title-en" className="mt-3">
              {t("mod.posts.form.titleEn")}
            </FieldLabel>
            <TextInput id="post-title-en" lang="en" value={form.titleEn} onChange={(e) => set("titleEn", e.target.value)} invalid={Boolean(errorFor("titleEn"))} />
            <FieldError id="err-titleEn" text={errorFor("titleEn")} />

            {isInfo && (
              <>
                <FieldLabel htmlFor="post-body" className="mt-4">
                  {t("mod.posts.form.body")}
                </FieldLabel>
                <TextArea id="post-body" value={form.body} onChange={(e) => set("body", e.target.value)} invalid={Boolean(errorFor("body"))} />
                <Counter count={charCount(form.body)} max={limitsFor.bodyMax} />
                <FieldError id="err-body" text={errorFor("body")} />
                <FieldLabel htmlFor="post-body-en" className="mt-3">
                  {t("mod.posts.form.bodyEn")}
                </FieldLabel>
                <TextArea id="post-body-en" lang="en" value={form.bodyEn} onChange={(e) => set("bodyEn", e.target.value)} invalid={Boolean(errorFor("bodyEn"))} />
                <FieldError id="err-bodyEn" text={errorFor("bodyEn")} />
              </>
            )}
            <p className="mt-3 text-[13px] text-muted">{t("mod.posts.form.english")}</p>
          </Section>

          {isPoll && hasOptions(form.answerType) && (
            <Section title={t("mod.posts.form.options")} hint={t("mod.posts.form.optionsHint", { min: limitsFor.optionsMin, max: limitsFor.optionsMax })}>
              {form.options.map((o, i) => (
                <div key={i} className="mb-3 grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                  <div>
                    <FieldLabel htmlFor={`opt-${i}`}>{t("mod.posts.form.option", { n: i + 1 })}</FieldLabel>
                    <TextInput
                      id={`opt-${i}`}
                      value={o.sv}
                      readOnly={locks.options}
                      maxLength={limitsFor.optionMax * 2}
                      onChange={(e) => set("options", form.options.map((x, k) => (k === i ? { ...x, sv: e.target.value } : x)))}
                      invalid={Boolean(errorFor("options"))}
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor={`opt-en-${i}`}>{t("mod.posts.form.optionEn", { n: i + 1 })}</FieldLabel>
                    <TextInput
                      id={`opt-en-${i}`}
                      lang="en"
                      value={o.en}
                      maxLength={limitsFor.optionMax * 2}
                      onChange={(e) => set("options", form.options.map((x, k) => (k === i ? { ...x, en: e.target.value } : x)))}
                    />
                  </div>
                  <Button
                    small
                    variant="secondary"
                    disabled={locks.options || form.options.length <= limitsFor.optionsMin}
                    aria-label={t("mod.posts.form.removeOption", { n: i + 1 })}
                    onClick={() => set("options", form.options.filter((_, k) => k !== i))}
                    className="mb-px min-h-[50px]"
                  >
                    ×
                  </Button>
                </div>
              ))}
              {!locks.options && form.options.length < limitsFor.optionsMax && (
                <Button small variant="secondary" onClick={() => set("options", [...form.options, { sv: "", en: "" }])}>
                  {t("mod.posts.form.addOption")}
                </Button>
              )}
              {locks.options && <Locked text={t("mod.posts.form.locked.options")} />}
              <FieldError id="err-options" text={errorFor("options")} />
            </Section>
          )}

          {isPoll && form.answerType === "scale" && (
            <Section title={t("mod.posts.answerTypes.scale")}>
              <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                {(
                  [
                    ["scaleLow", "post-scale-low"],
                    ["scaleHigh", "post-scale-high"],
                    ["scaleLowEn", "post-scale-low-en"],
                    ["scaleHighEn", "post-scale-high-en"],
                  ] as const
                ).map(([key, id]) => (
                  <div key={key}>
                    <FieldLabel htmlFor={id}>{t(`mod.posts.form.${key}`)}</FieldLabel>
                    <TextInput id={id} lang={key.endsWith("En") ? "en" : undefined} value={form[key]} onChange={(e) => set(key, e.target.value)} invalid={Boolean(errorFor("scale"))} />
                  </div>
                ))}
              </div>
              <FieldError id="err-scale" text={errorFor("scale")} />
            </Section>
          )}

          {!isInfo && (
            <Section>
              <FieldLabel htmlFor="post-next">{t("mod.posts.form.whatNext")}</FieldLabel>
              <p className="-mt-1 mb-2 text-[13px] text-muted">{t("mod.posts.form.whatNextHint")}</p>
              <TextArea id="post-next" value={form.whatNext} onChange={(e) => set("whatNext", e.target.value)} invalid={Boolean(errorFor("whatNext"))} />
              <Counter count={charCount(form.whatNext)} max={limitsFor.whatNextMax} />
              <FieldError id="err-whatNext" text={errorFor("whatNext")} />
              <FieldLabel htmlFor="post-next-en" className="mt-3">
                {t("mod.posts.form.whatNextEn")}
              </FieldLabel>
              <TextArea id="post-next-en" lang="en" value={form.whatNextEn} onChange={(e) => set("whatNextEn", e.target.value)} invalid={Boolean(errorFor("whatNextEn"))} />
              <FieldError id="err-whatNextEn" text={errorFor("whatNextEn")} />

              <FieldLabel htmlFor="post-est" className="mt-4">
                {t("mod.posts.form.estSeconds")}
              </FieldLabel>
              <TextInput
                id="post-est"
                inputMode="numeric"
                value={form.estSeconds}
                onChange={(e) => set("estSeconds", e.target.value)}
                invalid={Boolean(errorFor("estSeconds"))}
                className="max-w-[160px]"
              />
              <p className="mt-1.5 text-[13px] text-muted">
                {t("mod.posts.form.estHint", { n: isPoll ? defaultEstSeconds[form.answerType] : defaultEstSeconds.choice })}
              </p>
              <FieldError id="err-estSeconds" text={errorFor("estSeconds")} />
            </Section>
          )}

          <Section>
            <div className="grid grid-cols-2 gap-6">
              <fieldset disabled={locks.opens}>
                <legend className="mb-2 text-label">{t("mod.posts.form.opens")}</legend>
                <div className="flex gap-2">
                  <TextInput type="date" aria-label={`${t("mod.posts.form.opens")}, ${t("mod.posts.form.date")}`} value={form.opensDate} onChange={(e) => set("opensDate", e.target.value)} invalid={Boolean(errorFor("opens"))} />
                  <TextInput type="time" aria-label={`${t("mod.posts.form.opens")}, ${t("mod.posts.form.time")}`} value={form.opensTime} onChange={(e) => set("opensTime", e.target.value)} invalid={Boolean(errorFor("opens"))} className="max-w-[130px]" />
                </div>
                <p className="mt-1.5 text-[13px] text-muted">{locks.opens ? t("mod.posts.form.locked.opens") : t("mod.posts.form.opensHint")}</p>
                <FieldError id="err-opens" text={errorFor("opens")} />
              </fieldset>
              <fieldset disabled={locks.closes}>
                <legend className="mb-2 text-label">{isInfo ? t("mod.posts.form.closesInfo") : t("mod.posts.form.closes")}</legend>
                <div className="flex gap-2">
                  <TextInput type="date" aria-label={`${t("mod.posts.form.closes")}, ${t("mod.posts.form.date")}`} value={form.closesDate} onChange={(e) => set("closesDate", e.target.value)} invalid={Boolean(errorFor("closes"))} />
                  <TextInput type="time" aria-label={`${t("mod.posts.form.closes")}, ${t("mod.posts.form.time")}`} value={form.closesTime} onChange={(e) => set("closesTime", e.target.value)} invalid={Boolean(errorFor("closes"))} className="max-w-[130px]" />
                </div>
                {locks.closes && <p className="mt-1.5 text-[13px] text-muted">{t("mod.posts.form.locked.closes")}</p>}
                <FieldError id="err-closes" text={errorFor("closes")} />
              </fieldset>
            </div>
          </Section>
        </Card>

        {/* One language per post (plan O4-5): only a note, saving and publishing still work. */}
        {formEnglishMissing(form) && (
          <p role="status" className="mt-4 max-w-[760px] rounded-sm-btn bg-amber-soft px-3 py-2 text-[13.5px] leading-[1.45] font-semibold text-amber-text">
            {t("mod.posts.form.englishMissing")}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <Button small type="submit" variant={post.phase === "draft" ? "secondary" : "primary"} disabled={busy}>
            {busy ? t("mod.busy") : post.phase === "draft" ? t("mod.posts.form.save") : t("mod.posts.form.saveChanges")}
          </Button>
          {post.phase === "draft" && (
            <Button small disabled={busy} onClick={() => void submit(true)}>
              {t("mod.posts.form.savePublish")}
            </Button>
          )}
          <StatusLine message={error && !error.field ? error.text : error ? t("mod.errors.invalid") : null} tone="error" />
        </div>
      </form>
    </>
  );
}
