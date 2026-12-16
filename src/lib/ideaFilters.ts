import { categories, statuses } from "@/config/app";
import { ideaVisibilities, type IdeaFilters, type IdeaVisibility } from "@/lib/moderator";

/* Filters of the Idéer page (plan P1-1), read from the page address. Pure, so it is unit tested. */

const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

/** Reads the filters from the page address. Unknown values mean "all". */
export function ideaFiltersFrom(params: Record<string, string | string[] | undefined>): IdeaFilters {
  const status = one(params.status);
  const category = one(params.kategori);
  const visibility = one(params.synlighet);
  const page = Number.parseInt(one(params.sida) ?? "0", 10);
  return {
    query: (one(params.q) ?? "").trim().slice(0, 100),
    status: status && (statuses as readonly string[]).includes(status) ? status : null,
    category: category && categories.some((c) => c.key === category) ? category : null,
    visibility: visibility && (ideaVisibilities as readonly string[]).includes(visibility) ? (visibility as IdeaVisibility) : null,
    page: Number.isFinite(page) && page > 0 ? Math.min(page, 10_000) : 0,
  };
}
