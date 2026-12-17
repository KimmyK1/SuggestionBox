import { moderatorPaths } from "@/lib/moderatorAccess";

/*
 * The moderator tour (phase 15, made longer in phase 16): every part of the area in sidebar order, one lit
 * element at a time. Each step names the page it belongs to and its targets (data-tour="..."): the first one on
 * the page is lit. While the page is still loading, the step lights up the page's sidebar link instead.
 */

export type TourPage = "queue" | "ideas" | "top" | "posts" | "postNew" | "events" | "stats" | "log" | "admin";

export type TourStepId =
  | "queue"
  | "unreviewed"
  | "held"
  | "reported"
  | "duplicates"
  | "ideas"
  | "status"
  | "top"
  | "posts"
  | "poll"
  | "info"
  | "events"
  | "stats"
  | "log"
  | "admin";

export type TourStep = { id: TourStepId; page: TourPage; targets: readonly string[]; adminOnly?: boolean };

const allSteps: readonly TourStep[] = [
  { id: "queue", page: "queue", targets: ["mod-queue"] },
  { id: "unreviewed", page: "queue", targets: ["mod-tab-unreviewed", "mod-queue"] },
  { id: "held", page: "queue", targets: ["mod-tab-held", "mod-queue"] },
  { id: "reported", page: "queue", targets: ["mod-tab-reported", "mod-queue"] },
  { id: "duplicates", page: "queue", targets: ["mod-duplicates", "mod-queue"] },
  { id: "ideas", page: "ideas", targets: ["mod-ideas-filters", "mod-ideas"] },
  { id: "status", page: "ideas", targets: ["mod-status", "mod-ideas-list", "mod-ideas"] },
  { id: "top", page: "top", targets: ["mod-top-page", "mod-top"] },
  { id: "posts", page: "posts", targets: ["mod-posts-page", "mod-posts"] },
  { id: "poll", page: "postNew", targets: ["mod-kind-poll", "mod-posts"] },
  { id: "info", page: "postNew", targets: ["mod-kind-info", "mod-posts"] },
  { id: "events", page: "events", targets: ["mod-events-page", "mod-events"] },
  { id: "stats", page: "stats", targets: ["mod-stats-page", "mod-stats"] },
  { id: "log", page: "log", targets: ["mod-log-page", "mod-log"] },
  { id: "admin", page: "admin", targets: ["mod-admin-staff", "mod-admin"], adminOnly: true },
];

/** The steps a staff member sees: moderators who are not admins never get the Admin step. */
export function tourSteps(isAdmin: boolean): readonly TourStep[] {
  return allSteps.filter((s) => isAdmin || !s.adminOnly);
}

/** Where each page of the real area is. A new post opens as a poll, where the Enkät and Info choices are. */
export const areaTourPaths: Record<TourPage, string> = {
  queue: moderatorPaths.queue,
  ideas: moderatorPaths.ideas,
  top: moderatorPaths.top,
  posts: moderatorPaths.posts,
  postNew: `${moderatorPaths.posts}/ny?typ=poll`,
  events: moderatorPaths.events,
  stats: moderatorPaths.stats,
  log: moderatorPaths.log,
  admin: moderatorPaths.admin,
};

/** The tour page a path of the real area shows, or null (for example an edited post or its results). */
export function areaTourPage(path: string): TourPage | null {
  const under = (base: string) => path === base || path.startsWith(`${base}/`);
  if (path === `${moderatorPaths.posts}/ny`) return "postNew";
  if (path === moderatorPaths.posts) return "posts";
  if (under(moderatorPaths.queue)) return "queue";
  if (under(moderatorPaths.ideas)) return "ideas";
  if (under(moderatorPaths.top)) return "top";
  if (under(moderatorPaths.events)) return "events";
  if (under(moderatorPaths.stats)) return "stats";
  if (under(moderatorPaths.log)) return "log";
  if (under(moderatorPaths.admin)) return "admin";
  return null;
}
