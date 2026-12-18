"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { categories, stats as statsConfig, statuses, type Locale, type Status } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, formatDateTime, PageHeader, TabLinks } from "@/components/moderator/ModUi";
import { cn } from "@/components/ui/cn";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { isoWeek, scaleMax, type SeriesPoint, type Shown, type StatsData, type StatsPoll } from "@/lib/stats";
import { pick } from "@/lib/youth";

/*
 * Statistik (NEW, brief 5.15 point 6, plan section R). No design exists for this page: built from the same tokens
 * as the other moderator pages. Charts are plain SVG (no library). Every number arrives already hidden below 5
 * (plan R2-1, R2-2): "few" is drawn as a dashed outline and written "färre än 5". Every chart has "Visa siffror"
 * with the same numbers as a table.
 */

type Fmt = { locale: Locale; few: string };

function intlLocale(locale: Locale) {
  return locale === "en" ? "en-GB" : "sv-SE";
}

function dayLabel(iso: string, locale: Locale) {
  return new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "Europe/Stockholm", day: "numeric", month: "short", year: "numeric" }).format(
    new Date(iso),
  );
}

function monthLabel(start: string, locale: Locale, withYear: boolean) {
  const [y, m] = start.split("-").map(Number);
  return new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "UTC", month: "short", ...(withYear ? { year: "2-digit" } : {}) }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

function shownText(v: Shown, fmt: Fmt) {
  return v === "few" ? fmt.few : new Intl.NumberFormat(intlLocale(fmt.locale)).format(v);
}

/** A round top for the chart scale (1, 2, 5, 10, 20, 50 ...) and the ticks below it. */
function niceScale(max: number): { top: number; ticks: number[] } {
  if (max <= 0) return { top: statsConfig.minCount, ticks: [0, statsConfig.minCount] };
  const step = [1, 2, 5].flatMap((f) => [1, 10, 100, 1000, 10000, 100000].map((p) => f * p)).sort((a, b) => a - b).find((s) => max / s <= 4) ?? 100000;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return { top, ticks };
}

/** basePath: where the period links point (the review page under /dev keeps its own address). */
export function ModeratorStatsScreen({ data, basePath = moderatorPaths.stats }: { data: StatsData; basePath?: string }) {
  const { t, locale } = useI18n();
  const fmt: Fmt = { locale, few: t("mod.stats.few") };
  const weekly = data.unit === "week";

  const pointLabel = (p: SeriesPoint, unit: "week" | "month", index: number) =>
    unit === "week" ? t("mod.stats.week", { n: isoWeek(p.start) }) : monthLabel(p.start, locale, index === 0 || p.start.endsWith("-01-01"));

  const totals: { key: keyof StatsData["totals"]; value: Shown }[] = [
    { key: "ideas", value: data.totals.ideas },
    { key: "votes", value: data.totals.votes },
    { key: "voters", value: data.totals.voters },
    { key: "answers", value: data.totals.answers },
    { key: "done", value: data.totals.done },
    { key: "events", value: data.totals.events },
  ];

  return (
    <>
      <PageHeader title={t("mod.stats.title")} intro={t("mod.stats.intro")} tour="mod-stats-page">
        <TabLinks
          label={t("mod.stats.periodLabel")}
          tabs={(["veckor", "manader"] as const).map((p) => ({
            href: `${basePath}${basePath.includes("?") ? "&" : "?"}period=${p}`,
            label: t(`mod.stats.periods.${p}`, { n: p === "veckor" ? statsConfig.weeks : statsConfig.months }),
            count: null,
            current: data.period === p,
          }))}
        />
      </PageHeader>

      <p className="-mt-2 mb-4 text-[13.5px] font-semibold text-muted">
        {t("mod.stats.range", { from: dayLabel(data.from, locale), to: dayLabel(data.to, locale) })}
      </p>

      <ul className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
        {totals.map((x) => (
          <li key={x.key} className="rounded-list border border-line bg-surface px-4 py-3.5">
            <div
              className={cn(
                "font-extrabold tabular-nums",
                x.value === "few" ? "pt-2 pb-1 text-[17px] leading-tight text-muted" : "text-[30px] leading-none",
              )}
            >
              {shownText(x.value, fmt)}
            </div>
            <div className="mt-1.5 text-[13px] leading-snug font-semibold text-muted">{t(`mod.stats.totals.${x.key}`)}</div>
          </li>
        ))}
      </ul>

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard title={t("mod.stats.ideas.title")} hint={t(weekly ? "mod.stats.ideas.week" : "mod.stats.ideas.month")}>
          <BarChart
            label={t("mod.stats.ideas.title")}
            points={data.ideas}
            color="var(--color-primary)"
            labelOf={(p, i) => pointLabel(p, data.unit, i)}
            fmt={fmt}
            soFar={t("mod.stats.soFar")}
          />
          <SeriesTable points={data.ideas} head={t(weekly ? "mod.stats.table.week" : "mod.stats.table.month")} labelOf={(p, i) => pointLabel(p, data.unit, i)} fmt={fmt} />
        </ChartCard>
        <ChartCard title={t("mod.stats.votes.title")} hint={t(weekly ? "mod.stats.votes.week" : "mod.stats.votes.month")}>
          <BarChart
            label={t("mod.stats.votes.title")}
            points={data.votes}
            color="var(--color-amber)"
            labelOf={(p, i) => pointLabel(p, data.unit, i)}
            fmt={fmt}
            soFar={t("mod.stats.soFar")}
          />
          <SeriesTable points={data.votes} head={t(weekly ? "mod.stats.table.week" : "mod.stats.table.month")} labelOf={(p, i) => pointLabel(p, data.unit, i)} fmt={fmt} />
        </ChartCard>
      </div>

      <ChartCard className="mt-4" title={t("mod.stats.voters.title")} hint={t("mod.stats.voters.hint")}>
        <BarChart
          label={t("mod.stats.voters.title")}
          points={data.voters}
          color="var(--color-indigo)"
          labelOf={(p) => pointLabel(p, "week", 0)}
          fmt={fmt}
          soFar={t("mod.stats.soFar")}
          wide={!weekly}
        />
        <SeriesTable points={data.voters} head={t("mod.stats.table.week")} labelOf={(p) => pointLabel(p, "week", 0)} fmt={fmt} />
      </ChartCard>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <ChartCard title={t("mod.stats.categories.title")} hint={t("mod.stats.categories.hint")}>
          <HBars
            rows={data.categories.map((c) => ({
              key: c.key,
              label: t(`categories.${c.key}`),
              value: c.value,
              color: categories.find((x) => x.key === c.key)?.color ?? "var(--color-primary)",
            }))}
            fmt={fmt}
          />
        </ChartCard>
        <ChartCard title={t("mod.stats.statuses.title")} hint={t("mod.stats.statuses.hint")}>
          <HBars
            rows={data.statuses.map((s) => ({ key: s.key, label: statusLabel(s.key, t), value: s.value, color: "var(--color-primary)" }))}
            fmt={fmt}
          />
        </ChartCard>
      </div>

      <Section title={t("mod.stats.top.title")} hint={t("mod.stats.top.hint")}>
        {data.top.length === 0 ? (
          <Empty>{t("mod.stats.top.empty")}</Empty>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-[14px]">
              <thead>
                <tr className="border-b border-line text-[12.5px] font-bold text-muted">
                  <th scope="col" className="w-16 py-2.5 pr-4 pl-4">{t("mod.stats.top.columns.rank")}</th>
                  <th scope="col" className="py-2.5 pr-4">{t("mod.stats.top.columns.idea")}</th>
                  <th scope="col" className="py-2.5 pr-4">{t("mod.stats.top.columns.category")}</th>
                  <th scope="col" className="py-2.5 pr-4">{t("mod.stats.top.columns.status")}</th>
                  <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.stats.top.columns.votes")}</th>
                </tr>
              </thead>
              <tbody>
                {data.top.map((idea, i) => (
                  <tr key={idea.id} className="border-b border-line last:border-b-0">
                    <td className="py-2.5 pr-4 pl-4 font-bold tabular-nums">{i + 1}</td>
                    <td className="py-2.5 pr-4 font-bold">
                      <Link href={`/i/${idea.shortId}`} className="underline-offset-2 hover:underline">
                        {idea.title}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="size-2.5 rounded-full"
                          style={{ background: categories.find((c) => c.key === idea.category)?.color }}
                        />
                        {(categories as readonly { key: string }[]).some((c) => c.key === idea.category)
                          ? t(`categories.${idea.category as (typeof categories)[number]["key"]}`)
                          : idea.category}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4">{statusLabel(idea.status, t)}</td>
                    <td className="py-2.5 pr-4 text-right font-bold tabular-nums">{shownText(idea.votes, fmt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </Section>

      <Section title={t("mod.stats.polls.title")} hint={t("mod.stats.polls.hint")}>
        {data.polls.length === 0 ? (
          <Empty>{t("mod.stats.polls.empty")}</Empty>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {data.polls.map((p) => (
              <PollCard key={p.id} poll={p} fmt={fmt} />
            ))}
          </div>
        )}
      </Section>

      <Section title={t("mod.stats.events.title")} hint={t("mod.stats.events.hint")}>
        {data.events.length === 0 ? (
          <Empty>{t("mod.stats.events.empty")}</Empty>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-[14px]">
              <thead>
                <tr className="border-b border-line text-[12.5px] font-bold text-muted">
                  <th scope="col" className="py-2.5 pr-4 pl-4">{t("mod.stats.events.columns.event")}</th>
                  <th scope="col" className="py-2.5 pr-4">{t("mod.stats.events.columns.date")}</th>
                  <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.stats.events.columns.yes")}</th>
                  <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.stats.events.columns.no")}</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((e) => (
                  <tr key={e.id} className="border-b border-line last:border-b-0">
                    <td className="py-2.5 pr-4 pl-4 font-bold">{pick(e.title, locale)}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatDateTime(e.startsAt, locale)}</td>
                    <td className="py-2.5 pr-4 text-right font-bold tabular-nums">{shownText(e.yes, fmt)}</td>
                    <td className="py-2.5 pr-4 text-right font-bold tabular-nums">{shownText(e.no, fmt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </Section>
    </>
  );
}

function statusLabel(status: string, t: ReturnType<typeof useI18n>["t"]) {
  if (status === "new" || status === "under_review") return t(`statusModerator.${status}`);
  return (statuses as readonly string[]).includes(status) ? t(`status.${status as Status}`) : status;
}

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="text-[17px] font-extrabold">{title}</h2>
      <p className="mt-0.5 mb-3 text-[13.5px] text-muted">{hint}</p>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <Card className="px-5 py-6 text-[14px] font-semibold text-muted">{children}</Card>;
}

function ChartCard({ title, hint, className, children }: { title: string; hint: string; className?: string; children: ReactNode }) {
  return (
    <Card className={cn("min-w-0 px-5 pt-4 pb-3", className)}>
      <h2 className="text-[16px] font-extrabold">{title}</h2>
      <p className="mt-0.5 mb-3 text-[13px] text-muted">{hint}</p>
      {children}
    </Card>
  );
}

/**
 * Vertical bar chart in plain SVG. The viewBox scales with the card, so text keeps its proportions.
 * Hidden values ("few") are a dashed outline up to the 5 line; the current week or month is drawn lighter.
 */
function BarChart({
  label,
  points,
  color,
  labelOf,
  fmt,
  soFar,
  wide = false,
}: {
  label: string;
  points: SeriesPoint[];
  color: string;
  labelOf: (p: SeriesPoint, index: number) => string;
  fmt: Fmt;
  soFar: string;
  /** Many bars (52 weeks): a wider viewBox, fewer axis labels, no value labels. */
  wide?: boolean;
}) {
  const W = wide ? 1100 : 600;
  const H = 230;
  const left = 40;
  const right = 8;
  const top = 20;
  const bottom = 30;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const { top: max, ticks } = niceScale(scaleMax(points.map((p) => p.value)));
  const band = plotW / Math.max(points.length, 1);
  const barW = Math.max(3, Math.min(40, band * 0.64));
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const many = points.length > 16;
  const every = many ? Math.ceil(points.length / 13) : 1;

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="block h-auto w-full" style={{ fontFamily: "inherit" }}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={left} x2={W - right} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={left - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--color-muted)" className="tabular-nums">
              {v}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const cx = left + band * i + band / 2;
          const x = cx - barW / 2;
          const title = `${labelOf(p, i)}${p.current ? ` (${soFar})` : ""}: ${shownText(p.value, fmt)}`;
          return (
            <g key={p.start}>
              <title>{title}</title>
              {p.value === "few" ? (
                <rect
                  x={x + 0.75}
                  y={y(statsConfig.minCount) + 0.75}
                  width={barW - 1.5}
                  height={Math.max(0, y(0) - y(statsConfig.minCount) - 1.5)}
                  rx={3}
                  fill={color}
                  fillOpacity={0}
                  stroke={color}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  className="few-outline"
                  opacity={p.current ? 0.6 : 1}
                />
              ) : p.value > 0 ? (
                <rect x={x} y={y(p.value)} width={barW} height={y(0) - y(p.value)} rx={3} fill={color} opacity={p.current ? 0.55 : 1} />
              ) : null}
              {!many && (
                <text
                  x={cx}
                  y={(p.value === "few" ? y(statsConfig.minCount) : y(p.value)) - 6}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={700}
                  fill="var(--color-ink)"
                  className="tabular-nums"
                >
                  {p.value === "few" ? "<5" : p.value}
                </text>
              )}
              {(i % every === 0 || i === points.length - 1) && (i === points.length - 1 || points.length - 1 - i >= every / 2) && (
                <text x={cx} y={H - 10} textAnchor="middle" fontSize={12} fontWeight={p.current ? 700 : 500} fill="var(--color-muted)">
                  {labelOf(p, i)}
                </text>
              )}
            </g>
          );
        })}
        <line x1={left} x2={W - right} y1={y(0)} y2={y(0)} stroke="var(--color-line-strong)" strokeWidth={1} />
      </svg>
      <figcaption className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <svg width="14" height="12" aria-hidden="true">
            <rect x="1" y="1" width="12" height="10" rx="2" fill={color} fillOpacity={0} stroke={color} strokeWidth="1.5" strokeDasharray="3 2" className="few-outline" />
          </svg>
          {fmt.few}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="14" height="12" aria-hidden="true">
            <rect x="1" y="1" width="12" height="10" rx="2" fill={color} opacity="0.55" />
          </svg>
          {soFar}
        </span>
      </figcaption>
    </figure>
  );
}

function SeriesTable({
  points,
  head,
  labelOf,
  fmt,
}: {
  points: SeriesPoint[];
  head: string;
  labelOf: (p: SeriesPoint, index: number) => string;
  fmt: Fmt;
}) {
  const { t } = useI18n();
  return (
    <details className="mt-2 text-[13.5px]">
      <summary className="cursor-pointer py-1 font-bold text-primary">{t("mod.stats.table.show")}</summary>
      <table className="mt-1 w-full max-w-[360px] border-collapse text-left">
        <thead>
          <tr className="border-b border-line text-[12.5px] text-muted">
            <th scope="col" className="py-1.5 pr-4 font-bold">{head}</th>
            <th scope="col" className="py-1.5 text-right font-bold">{t("mod.stats.table.count")}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p, i) => (
            <tr key={p.start} className="border-b border-line last:border-b-0">
              <td className="py-1.5 pr-4">
                {labelOf(p, i)} <span className="text-muted">{p.start}</span>
                {p.current && <span className="text-muted"> ({t("mod.stats.soFar")})</span>}
              </td>
              <td className="py-1.5 text-right font-bold tabular-nums">{shownText(p.value, fmt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Horizontal bars with the label and number written out, so no table is needed next to them. */
function HBars({ rows, fmt }: { rows: { key: string; label: string; value: Shown; color: string }[]; fmt: Fmt }) {
  const max = Math.max(scaleMax(rows.map((r) => r.value)), 1);
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((r) => {
        const share = (r.value === "few" ? statsConfig.minCount : r.value) / max;
        return (
          <li key={r.key}>
            <div className="mb-1 flex justify-between gap-3 text-[13.5px] leading-normal font-semibold">
              <span>{r.label}</span>
              <b className={cn("font-extrabold tabular-nums", r.value === "few" && "font-semibold text-muted")}>{shownText(r.value, fmt)}</b>
            </div>
            <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true" className="block h-2.5 w-full">
              <rect x="0" y="0" width="100" height="8" rx="4" fill="var(--color-bar-track)" />
              {r.value === "few" ? (
                <rect
                  x="0.4"
                  y="0.6"
                  width={Math.max(share * 100 - 0.8, 1)}
                  height="6.8"
                  rx="3.4"
                  fill={r.color}
                  fillOpacity={0}
                  stroke={r.color}
                  strokeWidth="1.2"
                  strokeDasharray="2.4 1.6"
                  className="few-outline"
                  vectorEffect="non-scaling-stroke"
                />
              ) : r.value > 0 ? (
                <rect x="0" y="0" width={share * 100} height="8" rx="4" fill={r.color} />
              ) : null}
            </svg>
          </li>
        );
      })}
    </ul>
  );
}

function PollCard({ poll, fmt }: { poll: StatsPoll; fmt: Fmt }) {
  const { t, tp, locale } = useI18n();
  return (
    <Card className="min-w-0 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 text-[15px] leading-[1.3] font-bold">{pick(poll.title, locale)}</h3>
        <span
          className={cn(
            "rounded-full px-2.5 py-[3px] text-[12px] font-bold whitespace-nowrap",
            poll.closed ? "bg-tag-neutral text-muted" : "bg-mint text-mint-text",
          )}
        >
          {poll.closed ? t("mod.stats.polls.closed") : t("mod.stats.polls.open")}
        </span>
      </div>
      <p className="mt-1 mb-3 text-[13px] text-muted">
        {poll.answers === "few" ? t("mod.stats.polls.answersFew") : tp("mod.stats.polls.answers", poll.answers)}
        {poll.closesAt
          ? ` · ${t(poll.closed ? "mod.stats.polls.closedAt" : "mod.stats.polls.closesAt", { date: formatDateTime(poll.closesAt, locale) })}`
          : ""}
      </p>
      {poll.options ? (
        <HBars
          rows={poll.options.map((o, i) => ({ key: String(i), label: pick(o.label, locale), value: o.value, color: "var(--color-result-bar)" }))}
          fmt={fmt}
        />
      ) : (
        <p className="text-[13.5px] font-semibold text-muted">
          {poll.answerType === "text" ? t("mod.stats.polls.textOnly") : t("mod.stats.polls.tooFew")}
        </p>
      )}
      <Link href={`${moderatorPaths.posts}/${poll.id}/svar`} className="mt-3 inline-block text-[13.5px] font-bold text-primary underline-offset-2 hover:underline">
        {t("mod.stats.polls.seeAnswers")}
      </Link>
    </Card>
  );
}
