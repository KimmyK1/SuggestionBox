"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { RowButton } from "@/components/moderator/ModUi";
import { TextInput } from "@/components/ui/Fields";
import { selectionOf, toggleWithProposal } from "@/lib/merge";
import type { DuplicateIdea, MergeInput, MergeSearchResult } from "@/lib/moderator";
import { searchMergeIdeas } from "@/server/moderator/actions";
import { MergeConfirm, MergePicker, useMergeSelection } from "./MergeParts";

/*
 * Slå ihop from a queue row (NEW, plan N1-29): the ideas most like this one, a search field (title and
 * description), Behåll and Ta med for each, then the same confirm step as the Dubbletter tab.
 * Until the moderator picks the kept idea themselves, it follows the proposal (cannot be merged away, then most
 * votes, then oldest).
 */
export function MergeSearchDialogBody({
  ideaId,
  busy,
  error = null,
  onCancel,
  onMerge,
  search = searchMergeIdeas,
}: {
  ideaId: string;
  busy: boolean;
  /** Why the last merge failed. */
  error?: string | null;
  onCancel: () => void;
  onMerge: (input: MergeInput) => void;
  /** Development review page: sample results instead of the server action. */
  search?: (input: { ideaId: string; query: string }) => Promise<MergeSearchResult>;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<DuplicateIdea | null>(null);
  const [results, setResults] = useState<DuplicateIdea[]>([]);
  /** Every idea seen in this dialog, so a new search keeps the ones already ticked. */
  const [seen, setSeen] = useState<ReadonlyMap<string, DuplicateIdea>>(() => new Map());
  const { mainId, setMainId, included, setIncluded, touched, pickMain, toggle } = useMergeSelection(ideaId, []);

  const run = async (text: string) => {
    setLoading(true);
    setSearchError(null);
    const result = await search({ ideaId, query: text }).catch((): MergeSearchResult => ({ ok: false, error: "generic" }));
    setLoading(false);
    if (!result.ok) {
      setSearchError(t(`mod.errors.${result.error}`));
      return;
    }
    setSeen((prev) => new Map([...prev, ...[result.source, ...result.ideas].map((i) => [i.id, i] as const)]));
    setSource(result.source);
    setResults(result.ideas);
  };

  // The first list uses the idea's own text.
  const first = useRef(run);
  useEffect(() => {
    void first.current("");
  }, []);

  const kept = [mainId, ...included].flatMap((id) => (seen.has(id) ? [seen.get(id)!] : []));
  const ideas: DuplicateIdea[] = [];
  // Rows keep their place: this idea, the search results, then ticked ideas from an earlier search.
  for (const idea of [...(source ? [source] : []), ...results, ...kept]) {
    if (!ideas.some((i) => i.id === idea.id)) ideas.push(idea);
  }

  const toggleIdea = (id: string) => {
    if (touched) {
      toggle(id);
      return;
    }
    const next = toggleWithProposal(ideas, mainId, included, id);
    setMainId(next.mainId);
    setIncluded(next.included);
  };

  const { main, others, problem } = selectionOf(ideas, mainId, included);

  return (
    <div>
      <p className="mb-3 text-[14px] leading-[1.45] text-(color:--color-body)">{t("mod.mergeDialog.intro")}</p>
      <form
        role="search"
        className="mb-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!loading) void run(query.trim());
        }}
      >
        <label htmlFor="merge-search" className="sr-only">
          {t("mod.mergeDialog.searchLabel")}
        </label>
        <TextInput
          id="merge-search"
          type="search"
          value={query}
          maxLength={200}
          placeholder={t("mod.mergeDialog.searchLabel")}
          onChange={(e) => setQuery(e.target.value)}
          className="min-h-10 py-2"
        />
        <RowButton type="submit" disabled={loading} className="min-h-10">
          {t("mod.mergeDialog.search")}
        </RowButton>
      </form>

      <div className="max-h-[46vh] overflow-y-auto rounded-list border border-line bg-surface" aria-busy={loading}>
        {searchError ? (
          <p role="alert" className="px-4 py-6 text-center text-[13.5px] font-semibold text-red">
            {searchError}
          </p>
        ) : ideas.length === 0 ? (
          <p role="status" className="px-4 py-6 text-center text-[13.5px] font-semibold text-muted">
            {t("mod.mergeDialog.searching")}
          </p>
        ) : (
          <>
            <MergePicker
              name={`merge-${ideaId}`}
              ideas={ideas}
              mainId={mainId}
              included={included}
              onMain={(id) => pickMain(id, ideas)}
              onToggle={toggleIdea}
              sourceId={ideaId}
            />
            {loading && (
              <p role="status" className="border-t border-line px-4 py-3 text-[13px] font-semibold text-muted">
                {t("mod.mergeDialog.searching")}
              </p>
            )}
            {!loading && results.length === 0 && (
              <p className="border-t border-line px-4 py-3 text-[13px] font-semibold text-muted">{t("mod.mergeDialog.noResults")}</p>
            )}
          </>
        )}
      </div>

      <div className="mt-4">
        <MergeConfirm
          key={main?.id ?? "none"}
          main={main}
          others={others}
          problem={problem}
          busy={busy}
          error={error}
          onCancel={onCancel}
          onConfirm={(text) => main && onMerge({ mainId: main.id, otherIds: others.map((o) => o.id), text })}
        />
      </div>
    </div>
  );
}
