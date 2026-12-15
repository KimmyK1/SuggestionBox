"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { generatorCategories, generatorPools, generatorSuggestionsShown, limits, places } from "@/config/app";
import { Button } from "@/components/ui/Button";
import { ReplyBox } from "@/components/ui/Boxes";
import { Chip } from "@/components/ui/Chip";
import { Counter, ErrorLine, FieldLabel, TextArea, TextInput } from "@/components/ui/Fields";
import { Icon } from "@/components/ui/Icon";
import { Toggle } from "@/components/ui/Toggle";
import { cn } from "@/components/ui/cn";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import { MyIdeaCard } from "@/components/youth/MyIdeaCard";
import {
  categoryKeys,
  charCount,
  clip,
  draftProblem,
  type GeneratorCategory,
  type IdeaDraft,
  type MyIdea,
  type PostIdeaError,
} from "@/lib/ideas";
import { categoryOf, pick, type Question } from "@/lib/youth";
import { postIdea } from "@/server/ideas/actions";

/*
 * New idea sheet (brief 5.5, design "create"): title (required) and description (optional, decision Q2),
 * the idea generator, category chips, place chips (Q1), "Vill du hjälpa till" toggle, privacy line, Posta.
 * After posting the same sheet shows the confirmation: published, or held until staff have looked at it.
 */

type Suggestion = { cat: GeneratorCategory; index: number };

function shuffle(cat: GeneratorCategory): Suggestion[] {
  const pool = generatorPools[cat];
  const order = pool.map((_, index) => ({ index, key: Math.random() })).sort((a, b) => a.key - b.key);
  return order.slice(0, generatorSuggestionsShown).map(({ index }) => ({ cat, index }));
}

export function NewIdeaSheet({
  draft,
  onDraft,
  question,
  onClose,
  onPosted,
  onSeeMine,
  onSignedOut,
  toast,
  initialResult = null,
}: {
  draft: IdeaDraft;
  onDraft: (draft: IdeaDraft) => void;
  /** The council question this idea answers, when opened from "Svara". */
  question: Question | null;
  onClose: () => void;
  onPosted: (idea: MyIdea) => void;
  onSeeMine: () => void;
  /** The session ended while the sheet was open: sign in again, then post. */
  onSignedOut: (retry: () => void) => void;
  toast: (message: string) => void;
  /** Development review page only: start on the confirmation. */
  initialResult?: { held: boolean; idea: MyIdea } | null;
}) {
  const { t, locale } = useI18n();
  const [genOpen, setGenOpen] = useState(false);
  const [genCat, setGenCat] = useState<GeneratorCategory | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [error, setError] = useState<PostIdeaError | "missing" | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ held: boolean; idea: MyIdea } | null>(initialResult);
  const [flash, setFlash] = useState(0);
  const titleRef = useRef<HTMLInputElement>(null);

  const set = (patch: Partial<IdeaDraft>) => {
    onDraft({ ...draft, ...patch });
    if (error === "missing" || error === "invalid") setError(null);
  };

  const pickGenCat = (cat: GeneratorCategory) => {
    setGenCat(cat);
    setSuggestions(shuffle(cat));
  };

  const use = (s: Suggestion) => {
    set({ title: clip(generatorPools[s.cat][s.index][locale], limits.ideaTitleMax), category: s.cat });
    setFlash((n) => n + 1);
    titleRef.current?.focus();
    toast(t("filled"));
  };

  /* The flash restarts every time "Använd" is pressed. */
  useEffect(() => {
    if (!flash || !titleRef.current) return;
    const el = titleRef.current;
    el.classList.remove("animate-flash");
    void el.offsetWidth;
    el.classList.add("animate-flash");
  }, [flash]);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (draftProblem(draft)) {
      setError("missing");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await postIdea(draft).catch(() => ({ ok: false as const, error: "generic" as const }));
    setBusy(false);
    if (result.ok) {
      setDone({ held: result.held, idea: result.idea });
      onPosted(result.idea);
      return;
    }
    if (result.error === "signedOut") {
      onSignedOut(() => void submit());
      return;
    }
    setError(result.error);
  };

  if (done) {
    return (
      <>
        <SheetTitle title={done.held ? t("heldConfirm") : t("published")} onClose={onClose} />
        <SheetBody>
          <div className="mt-1.5">
            <MyIdeaCard idea={done.idea} />
          </div>
          <p className="mt-3 text-note text-muted">{done.held ? t("heldNote") : t("publishedNote")}</p>
          <Button className="mt-[18px] w-full" onClick={onSeeMine}>
            {t("seeMine")}
          </Button>
        </SheetBody>
      </>
    );
  }

  const titleCount = charCount(draft.title);
  const descCount = charCount(draft.description);
  const missingTitle = error === "missing" && charCount(draft.title.trim()) < limits.ideaTitleMin;
  const missingCategory = error === "missing" && !draft.category;
  const errorText =
    error === "missing" || error === "invalid"
      ? t("err")
      : error
        ? t(`postErrors.${error as Exclude<PostIdeaError, "signedOut" | "invalid">}`, { day: limits.ideasPerDay, week: limits.ideasPerWeek })
        : null;

  return (
    <>
      <SheetTitle title={t("newT")} onClose={onClose} />
      <SheetBody>
        <form onSubmit={submit} noValidate>
          {question && (
            <ReplyBox label={t("councilAsks")} className="mt-1.5">
              {pick(question.title, locale)}
            </ReplyBox>
          )}

          <FieldLabel htmlFor="idea-title" className="mt-1.5">
            {t("your")}
          </FieldLabel>
          <TextInput
            ref={titleRef}
            id="idea-title"
            value={draft.title}
            onChange={(e) => set({ title: clip(e.target.value, limits.ideaTitleMax) })}
            placeholder={t("titlePh")}
            enterKeyHint="next"
            autoComplete="off"
            invalid={missingTitle}
            aria-describedby="idea-title-count idea-error"
          />
          <Counter id="idea-title-count" count={titleCount} max={limits.ideaTitleMax} />

          <FieldLabel htmlFor="idea-desc" className="mt-2.5">
            {t("descLabel")}
          </FieldLabel>
          <TextArea
            id="idea-desc"
            value={draft.description}
            onChange={(e) => set({ description: clip(e.target.value, limits.ideaDescriptionMax) })}
            placeholder={t("ph")}
            aria-describedby="idea-desc-count"
          />
          <Counter id="idea-desc-count" count={descCount} max={limits.ideaDescriptionMax} />

          {/* Idea generator (.gp, .gen, .gin) */}
          <button
            type="button"
            aria-expanded={genOpen}
            aria-controls="idea-gen"
            onClick={() => setGenOpen((o) => !o)}
            className="relative z-[1] mt-3 flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-input border border-primary bg-primary px-3.5 py-[11px] text-left text-[14px] leading-normal font-semibold text-on-primary"
          >
            <Icon name="spark" size={18} stroke={1.9} className="flex-none" />
            <span className="flex-1">{t("gp")}</span>
            <Icon
              name="down"
              size={18}
              stroke={2}
              className={cn("flex-none transition-transform duration-300", genOpen && "rotate-180")}
            />
          </button>
          <div
            id="idea-gen"
            inert={!genOpen}
            className={cn(
              "overflow-hidden transition-[max-height] duration-[450ms] ease-[cubic-bezier(.2,.8,.2,1)]",
              genOpen ? "max-h-[640px]" : "max-h-0",
            )}
          >
            <div className="-mt-2 rounded-b-input border border-t-0 border-gen-line bg-gen px-3.5 pt-[18px] pb-3.5">
              <p className="mb-2 text-[13px] leading-normal font-bold text-ink">{t("gPick")}</p>
              <div className="flex flex-wrap gap-2">
                {generatorCategories.map((key) => {
                  const cat = categoryOf(key);
                  return (
                    <Chip key={key} color={cat.color} textColor={cat.text} on={genCat === key} onClick={() => pickGenCat(key)}>
                      {t(`categories.${key}`)}
                    </Chip>
                  );
                })}
              </div>
              <ul aria-live="polite">
                {suggestions.map((s, i) => (
                  <li
                    key={`${s.cat}-${s.index}`}
                    style={{ "--cc": categoryOf(s.cat).color, animationDelay: `${i * 0.05}s` } as CSSProperties}
                    className="mt-2 flex animate-rise items-center justify-between gap-2.5 rounded-input border tint-6 px-3 py-[11px]"
                  >
                    <span className="text-[14.5px] leading-[1.3] font-semibold">{generatorPools[s.cat][s.index][locale]}</span>
                    <Button small variant="secondary" onClick={() => use(s)}>
                      {t("use")}
                    </Button>
                  </li>
                ))}
              </ul>
              {genCat && (
                <Button small variant="secondary" className="mt-2.5 w-full" onClick={() => pickGenCat(genCat)}>
                  {suggestions.length ? t("gNew") : t("gGo")}
                </Button>
              )}
            </div>
          </div>

          <h3 id="idea-cat-label" className="mt-[18px] mb-2 text-label">
            {t("cat")}
          </h3>
          <div role="group" aria-labelledby="idea-cat-label" className="flex flex-wrap gap-2">
            {categoryKeys.map((key) => {
              const cat = categoryOf(key);
              return (
                <Chip
                  key={key}
                  color={cat.color}
                  textColor={cat.text}
                  on={draft.category === key}
                  className={cn(missingCategory && "outline-2 outline-offset-1 outline-red/50")}
                  onClick={() => set({ category: key })}
                >
                  {t(`categories.${key}`)}
                </Chip>
              );
            })}
          </div>

          <h3 id="idea-place-label" className="mt-[18px] mb-2 text-label">
            {t("placeLabel")}
          </h3>
          <div role="group" aria-labelledby="idea-place-label" className="flex flex-wrap gap-2">
            {places.map((p) => (
              <Chip key={p.key} on={draft.place === p.key} onClick={() => set({ place: draft.place === p.key ? null : p.key })}>
                {p.name[locale]}
              </Chip>
            ))}
          </div>

          <h3 className="mt-[18px] mb-2 text-label">{t("help")}</h3>
          <Toggle
            label={t("help")}
            value={draft.wantsToHelp ? "yes" : "no"}
            onChange={(v) => set({ wantsToHelp: v === "yes" })}
            options={[
              { value: "no", label: t("just") },
              { value: "yes", label: t("count") },
            ]}
          />

          <div className="mt-[18px] mb-3.5 flex items-start gap-2.5 text-[13px] leading-[1.4] font-medium text-muted">
            <Icon name="lock" size={16} stroke={2} className="mt-px flex-none" />
            <span>{t("privacyLine")}</span>
          </div>

          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? t("posting") : t("post")}
          </Button>
          <div id="idea-error">
            <ErrorLine message={errorText} />
          </div>
        </form>
      </SheetBody>
    </>
  );
}
