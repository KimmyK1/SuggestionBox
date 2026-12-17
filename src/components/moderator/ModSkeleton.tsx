"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/components/ui/cn";

/*
 * Loading skeletons for the moderator pages (phase 16). The sidebar links prefetch them, so a click shows the
 * page's shape at once while its data comes from the server. Grey blocks only, no data. The pulse stops with
 * reduced motion (the global rule in globals.css switches every animation off).
 */

function Bar({ className }: { className?: string }) {
  return <div className={cn("rounded-full bg-seg-track", className)} />;
}

function Header({ tabs, action }: { tabs?: number; action?: boolean }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 flex-1">
        <Bar className="h-7 w-48" />
        <Bar className="mt-3 h-3.5 w-full max-w-[520px]" />
      </div>
      {tabs ? (
        <div className="flex gap-1 rounded-seg bg-seg-track p-[3px]">
          {Array.from({ length: tabs }, (_, i) => (
            <div key={i} className={cn("h-10 w-24 rounded-seg-pill", i === 0 ? "bg-line" : "")} />
          ))}
        </div>
      ) : action ? (
        <Bar className="h-10 w-40 rounded-sm-btn" />
      ) : null}
    </div>
  );
}

function Rows({ n = 6 }: { n?: number }) {
  return (
    <div className="rounded-list border border-line bg-surface">
      <div className="flex gap-6 border-b border-line px-4 py-3">
        <Bar className="h-3 w-24" />
        <Bar className="h-3 w-16" />
        <Bar className="h-3 w-20" />
      </div>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center gap-6 border-b border-line px-4 py-4 last:border-b-0">
          <div className="min-w-0 flex-1">
            <Bar className={cn("h-4", i % 2 ? "w-2/5" : "w-1/2")} />
            <Bar className="mt-2 h-3 w-3/4" />
          </div>
          <Bar className="h-3 w-16" />
          <Bar className="h-9 w-28 rounded-sm-btn" />
        </div>
      ))}
    </div>
  );
}

function Panels() {
  return (
    <>
      <div className="mb-4 grid grid-cols-4 gap-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-list border border-line bg-surface px-5 py-4">
            <Bar className="h-3 w-20" />
            <Bar className="mt-3 h-7 w-14" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="h-64 rounded-list border border-line bg-surface p-5">
            <Bar className="h-4 w-32" />
          </div>
        ))}
      </div>
    </>
  );
}

function Form() {
  return (
    <div className="max-w-[820px] rounded-list border border-line bg-surface p-5">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="mb-6 last:mb-0">
          <Bar className="h-4 w-28" />
          <div className="mt-3 h-12 rounded-sm-btn bg-seg-track" />
        </div>
      ))}
    </div>
  );
}

export type SkeletonKind = "queue" | "list" | "listAction" | "stats" | "form";

export function ModSkeleton({ kind }: { kind: SkeletonKind }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="animate-fade">
      <span className="sr-only">{t("mod.loading")}</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        {kind === "queue" && (
          <>
            <Header tabs={4} />
            <Rows />
          </>
        )}
        {kind === "list" && (
          <>
            <Header />
            <Rows />
          </>
        )}
        {kind === "listAction" && (
          <>
            <Header action />
            <Rows />
          </>
        )}
        {kind === "stats" && (
          <>
            <Header tabs={2} />
            <Panels />
          </>
        )}
        {kind === "form" && (
          <>
            <Header />
            <Form />
          </>
        )}
      </div>
    </div>
  );
}
