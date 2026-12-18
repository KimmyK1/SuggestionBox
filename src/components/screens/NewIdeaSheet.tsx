"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { features, generatorCategories, generatorPools, generatorSuggestionsShown, limits, places } from "@/config/app";
import { Button } from "@/components/ui/Button";
import { ReplyBox } from "@/components/ui/Boxes";
import { Tag } from "@/components/ui/Tag";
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
  type SimilarIdea,
  type SimilarIdeasResult,
} from "@/lib/ideas";
import { categoryOf, pick, type IdeaItem, type Question } from "@/lib/youth";
import { findSimilarIdeas, postIdea } from "@/server/ideas/actions";

/*
 * New idea sheet (brief 5.5, design "create"): title (required) and description (optional, decision Q2),
 * the idea generator, category chips, place chips (Q1), "Vill du hjälpa till" toggle, privacy line, Posta.
 * After posting the same sheet shows the confirmation: published, or held until staff have looked at it.
 * Duplicate hint (decision Q9, plan N1-31 to N1-34, NEW: not in the design file): when Posta is pressed, up to 2
 * similar ideas that still compete are shown first, with "Rösta i stället", "Posta ändå" and "Ändra min idé".
 * Nothing is looked up while typing; if the lookup fails, posting goes on as normal.
 */

type Suggestion = { cat: GeneratorCategory; index: number };

/* Chips that wrap onto new lines inside the sheet's padding (2026-12-18: the scrolling row from phase 14b ran past
   the screen edge on narrow phones). */
const chipRow = "flex flex-wrap gap-2 py-1";
/* Section labels with a muted icon before the text (phase 18, plan Z3 point 6). */
const labelRow = "mt-[18px] mb-2 flex items-center gap-[7px] text-label";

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
  onVote,
  findSimilar = findSimilarIdeas,
  initialResult = null,
  initialSimilar = null,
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
  /** Votes for a similar idea instead of posting. Without it the duplicate hint is not shown. Resolves to false on failure. */
  onVote?: (idea: IdeaItem) => Promise<boolean>;
  /** Development review page: sample similar ideas instead of the server action. */
  findSimilar?: (input: { title: string; description: string }) => Promise<SimilarIdeasResult>;
  /** Development review page only: start on the confirmation. */
  initialResult?: { held: boolean; idea: MyIdea } | null;
  /** Development review page only: start on the duplicate hint. */
  initialSimilar?: SimilarIdea[] | null;
}) {
  const { t, locale } = useI18n();
  const [genOpen, setGenOpen] = useState(false);
  const [genCat, setGenCat] = useState<GeneratorCategory | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [error, setError] = useState<PostIdeaError | "missing" | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ held: boolean; idea: MyIdea } | null>(initialResult);
  const [flash, setFlash] = useState(0);
  const [similar, setSimilar] = useState<SimilarIdea[] | null>(initialSimilar);
  /** Similar ideas voted for from the hint in this sheet. */
  const [votedHere, setVotedHere] = useState<ReadonlySet<string>>(new Set());
  const [voting, setVoting] = useState<string | null>(null);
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

  const submit = async (e?: FormEvent, skipHint = false) => {
    e?.preventDefault();
    if (busy) return;
    if (draftProblem(draft)) {
      setError("missing");
      setSimilar(null);
      return;
    }
    setBusy(true);
    setError(null);
    if (!skipHint && onVote && features.duplicateHint) {
      const found = await findSimilar({ title: draft.title, description: draft.description }).catch(() => null);
      if (found?.ok && found.ideas.length > 0) {
        setBusy(false);
        setSimilar(found.ideas);
        return;
      }
      // No similar ideas, or the lookup failed (signed out, too many, offline): post as normal.
    }
    const result = await postIdea(draft).catch(() => ({ ok: false as const, error: "generic" as const }));
    setBusy(false);
    if (result.ok) {
      setDone({ held: result.held, idea: result.idea });
      onPosted(result.idea);
      return;
    }
    if (result.error === "signedOut") {
      onSignedOut(() => void submit(undefined, true));
      return;
    }
    setError(result.error);
  };

  function postErrorText(e: PostIdeaError | "missing" | null): string | null {
    if (e === "missing" || e === "invalid") return t("err");
    if (!e) return null;
    return t(`postErrors.${e as Exclude<PostIdeaError, "signedOut" | "invalid">}`, { day: limits.ideasPerDay, week: limits.ideasPerWeek });
  }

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

  if (similar) {
    return (
      <SimilarHint
        ideas={similar}
        votedHere={votedHere}
        voting={voting}
        busy={busy}
        errorText={postErrorText(error)}
        onClose={onClose}
        onBack={() => setSimilar(null)}
        onPost={() => void submit(undefined, true)}
        onVote={async (idea) => {
          if (!onVote || voting) return;
          setVoting(idea.id);
          const ok = await onVote(idea).catch(() => false);
          setVoting(null);
          if (ok) {
            setVotedHere((prev) => new Set(prev).add(idea.id));
            toast(t("similar.votedToast"));
          }
        }}
      />
    );
  }

  const titleCount = charCount(draft.title);
  const descCount = charCount(draft.description);
  const missingTitle = error === "missing" && charCount(draft.title.trim()) < limits.ideaTitleMin;
  const missingCategory = error === "missing" && !draft.category;
  const errorText = postErrorText(error);

  return (
    <>
      <SheetTitle title={t("newT")} onClose={onClose} icon="lightbulb" />
      <SheetBody className="min-h-0 flex-1 pb-6">
        <form id="idea-form" onSubmit={submit} noValidate>
          {question && (
            <ReplyBox label={t("councilAsks")} className="mt-1.5">
              {pick(question.title, locale)}
            </ReplyBox>
          )}

          <FieldLabel htmlFor="idea-title" className="mt-1.5" icon="pencil">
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

          <FieldLabel htmlFor="idea-desc" className="mt-2.5" icon="align-left">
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
            className="relative z-[1] mt-3 flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-input border border-gen-line bg-gen px-3.5 py-[11px] text-left text-[14px] leading-normal font-semibold text-ink transition-colors duration-150 hover:border-line-hover"
          >
            <Icon name="spark" size={18} stroke={1.9} className="flex-none text-amber-text" />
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
                    <Chip key={key} color={cat.color} textColor={cat.text} icon={cat.icon} on={genCat === key} onClick={() => pickGenCat(key)}>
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

          <h3 id="idea-cat-label" className={labelRow}>
            <Icon name="shapes" size={15} className="flex-none text-muted" />
            {t("cat")}
          </h3>
          <div role="group" aria-labelledby="idea-cat-label" className={chipRow}>
            {categoryKeys.map((key) => {
              const cat = categoryOf(key);
              return (
                <Chip
                  key={key}
                  color={cat.color}
                  textColor={cat.text}
                  icon={cat.icon}
                  on={draft.category === key}
                  className={cn("flex-none whitespace-nowrap", missingCategory && "outline-2 -outline-offset-2 outline-red/50")}
                  onClick={() => set({ category: key })}
                >
                  {t(`categories.${key}`)}
                </Chip>
              );
            })}
          </div>

          <h3 id="idea-place-label" className={labelRow}>
            <Icon name="pin" size={15} className="flex-none text-muted" />
            {t("placeLabel")}
          </h3>
          <div role="group" aria-labelledby="idea-place-label" className={chipRow}>
            {places.map((p) => (
              <Chip
                key={p.key}
                className="flex-none whitespace-nowrap"
                on={draft.place === p.key}
                onClick={() => set({ place: draft.place === p.key ? null : p.key })}
              >
                {p.name[locale]}
              </Chip>
            ))}
          </div>

          <h3 className={labelRow}>
            <Icon name="hand-helping" size={15} className="flex-none text-muted" />
            {t("help")}
          </h3>
          <Toggle
            stacked
            label={t("help")}
            value={draft.wantsToHelp ? "yes" : "no"}
            onChange={(v) => set({ wantsToHelp: v === "yes" })}
            options={[
              { value: "no", label: t("just"), icon: "lightbulb" },
              { value: "yes", label: t("count"), icon: "users" },
            ]}
          />

          <div className="mt-[18px] flex items-start gap-2.5 text-[13px] leading-[1.4] font-medium text-muted">
            <Icon name="lock" size={16} stroke={2} className="mt-px flex-none" />
            <span>{t("privacyLine")}</span>
          </div>
        </form>
      </SheetBody>
      {/* Fixed under the scrolling form (phase 14b), so Posta is always visible and never covers the last fields
          (brief 11: main action visible). */}
      <div className="flex-none border-t border-line bg-sheet px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        <Button type="submit" form="idea-form" className="w-full" disabled={busy}>
          {busy ? t("posting") : t("post")}
        </Button>
        <div id="idea-error">
          <ErrorLine message={errorText} className="mt-1.5 min-h-0" />
        </div>
      </div>
    </>
  );
}

/** Duplicate hint: similar ideas that still compete, each with Rösta i stället or Du har röstat. */
function SimilarHint({
  ideas,
  votedHere,
  voting,
  busy,
  errorText,
  onClose,
  onBack,
  onPost,
  onVote,
}: {
  ideas: readonly SimilarIdea[];
  votedHere: ReadonlySet<string>;
  voting: string | null;
  busy: boolean;
  errorText: string | null;
  onClose: () => void;
  onBack: () => void;
  onPost: () => void;
  onVote: (idea: SimilarIdea) => void;
}) {
  const { t, tp } = useI18n();
  return (
    <>
      <SheetTitle title={t("similar.title")} onClose={onClose} />
      <SheetBody>
        <p className="mt-1 text-[14px] leading-[1.45] text-muted">{t("similar.body")}</p>
        <ul aria-live="polite">
          {ideas.map((idea, i) => {
            const cat = categoryOf(idea.category);
            const voted = idea.voted || votedHere.has(idea.id);
            const votes = idea.totalVotes + (votedHere.has(idea.id) && !idea.voted ? 1 : 0);
            return (
              <li
                key={idea.id}
                style={{ "--cc": cat.color, "--cc-text": cat.text, animationDelay: `${i * 0.05}s` } as CSSProperties}
                className="mt-2.5 animate-rise rounded-list border tint-8 px-4 py-3.5"
              >
                <span className="flex items-center justify-between gap-2.5">
                  <span className="text-on-tint text-[14px] leading-normal font-bold">{t(`categories.${idea.category}`)}</span>
                  <span className="text-[13px] leading-normal font-semibold text-muted">{tp("votes", votes)}</span>
                </span>
                <span className="mt-2 block text-list-title">{idea.title}</span>
                {idea.description && (
                  <span className="mt-1 line-clamp-2 block text-[14px] leading-[1.45] text-(color:--color-body)">{idea.description}</span>
                )}
                <span className="mt-3 flex justify-end">
                  {voted ? (
                    <Tag className="inline-flex items-center gap-1">
                      <Icon name="check" size={14} stroke={2.6} />
                      {t("similar.youVoted")}
                    </Tag>
                  ) : (
                    <Button small aria-busy={voting === idea.id} disabled={voting !== null || busy} onClick={() => onVote(idea)}>
                      {t("similar.voteInstead")}
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <Button className="mt-[18px] w-full" variant={ideas.some((i) => votedHere.has(i.id)) ? "secondary" : "primary"} disabled={busy || voting !== null} onClick={onPost}>
          {busy ? t("posting") : t("similar.postAnyway")}
        </Button>
        <Button variant="secondary" className="mt-2.5 w-full" disabled={busy} onClick={onBack}>
          {t("similar.back")}
        </Button>
        <ErrorLine message={errorText} />
      </SheetBody>
    </>
  );
}
