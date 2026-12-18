"use client";

import { useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { categories, eventColors, places, sources, statuses, type Status } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import type { MessageKey } from "@/i18n";
import { applyTheme, currentTheme, type Theme } from "@/components/ui/theme";
import { Icon, iconNames } from "@/components/ui/Icon";
import { Button, BackButton, VoteButton } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Segmented";
import { Switch, Toggle } from "@/components/ui/Toggle";
import { Tag, type TagTone } from "@/components/ui/Tag";
import { Chip } from "@/components/ui/Chip";
import { Option, ScaleButtons } from "@/components/ui/Option";
import { ProgressBar, ResultBar } from "@/components/ui/Bars";
import { Stepper } from "@/components/ui/Stepper";
import { Fact, InfoBox, ReplyBox } from "@/components/ui/Boxes";
import { CutLine, CyclePill, DateBadge, GrabHandle, IconButton, NavBadge, RankBadge, SourceLine, ToastPill } from "@/components/ui/Badges";
import { RichText } from "@/components/ui/RichText";
import { contrast, mix } from "./contrast";

/* Token names shown as swatches. Values are read live from the page, so both themes show their own value. */
const colourTokens = [
  "page", "bg", "surface", "sheet", "soft", "option-on", "group", "input", "gen", "gen-line", "mx",
  "line", "line-hover", "line-strong", "header", "header-line", "header-btn", "header-btn-line", "header-btn-ink",
  "wordmark", "wordmark-sub", "nav", "nav-off", "seg-track", "toggle-track", "toggle-on", "switch-off", "radio",
  "ink", "muted", "body", "placeholder", "primary", "primary-hover", "on-primary", "mint", "mint-text",
  "success-soft", "success-line", "amber", "amber-soft", "amber-text", "amber-on-white", "ink-on-white",
  "cycle-text", "cycle-bold", "q-bg", "q-text", "q-label", "q-body", "indigo", "indigo-soft", "indigo-line",
  "indigo-tag", "indigo-on-white", "reply-text", "cut", "red", "swipe-skip", "swipe-yes", "bar-track",
  "result-bar", "tag-neutral", "grab", "step-todo", "step-todo-text", "toast", "on-toast", "scrim", "scrim-ob",
  "glass-tag", "src-council-icon", "src-kom-icon", "src-fg-icon", "src-pol-icon",
] as const;

const typeTokens = [
  "nav", "step", "meta", "note", "label", "chip", "sub", "info", "sug", "body", "para", "btn", "list-title",
  "input", "q-title", "scale", "date", "wordmark", "fact", "stamp", "sheet-title", "ob-title", "qs-title",
  "detail-title", "card-title", "card-title-sm", "page-title", "q-card-title", "vote",
] as const;

const radiusTokens = [
  "card", "sheet", "ob", "hero", "qcard", "art", "list", "group", "btn", "box", "textarea", "plus", "input",
  "fact", "option", "seg", "date", "ib", "sm-btn", "seg-pill", "rank",
] as const;

const shadowTokens = [
  "card", "card-drag", "q-card", "q-card-drag", "plus", "ob", "toggle", "stamp", "knob", "art", "bigplus", "sheet",
] as const;

/* Contrast pairs: the first design value against the palette C (Opal) value of phase 18. Measured with WCAG 2 formulas. */
type ContrastRow = {
  id: string;
  theme: Theme;
  bg: string;
  before: string;
  after: string;
  needs: number;
  /** When the fill changed instead of the text (option B), the new fill. */
  afterBg?: string;
};

const W = "#FFFFFF";
const contrastRows: ContrastRow[] = [
  { id: "amberLink", theme: "light", bg: mix("#D98B4A", W, 0.07), before: "#D98B4A", after: "#9A5318", needs: 4.5 },
  { id: "whiteOnAmber", theme: "light", bg: "#D98B4A", before: W, after: "#2A1606", needs: 4.5 },
  { id: "navOff", theme: "light", bg: W, before: "#8A9A91", after: "#66766E", needs: 4.5 },
  { id: "stepTodo", theme: "light", bg: "#FBFDFC", before: "#9AAAA1", after: "#62756B", needs: 4.5 },
  { id: "segMuted", theme: "light", bg: "#DDEBE3", before: "#5F7268", after: "#55665E", needs: 4.5 },
  { id: "wordmarkSub", theme: "light", bg: "#E6F1EB", before: "#3F7A5A", after: "#2F7356", needs: 4.5 },
  { id: "qBody", theme: "light", bg: "#F2C79E", before: "#5A3108", after: "#3F240C", needs: 4.5 },
  { id: "qLabel", theme: "light", bg: "#F2C79E", before: "#6B3300", after: "#4A2A10", needs: 4.5 },
  { id: "white80Social", theme: "light", bg: "#924F33", before: mix(W, "#924F33", 0.8), after: W, needs: 4.5 },
  { id: "white80Skola", theme: "light", bg: "#6E5822", before: mix(W, "#6E5822", 0.8), after: W, needs: 4.5 },
  { id: "white85Ute", theme: "light", bg: "#46683A", before: mix(W, "#46683A", 0.85), after: W, needs: 4.5 },
  { id: "socialTint", theme: "light", bg: mix("#924F33", W, 0.14), before: "#AE5E3C", after: "#924F33", needs: 4.5 },
  { id: "skolaTint", theme: "light", bg: mix("#6E5822", W, 0.14), before: "#8A6812", after: "#6E5822", needs: 4.5 },
  { id: "whiteOnAmberDark", theme: "dark", bg: "#F2BE8A", before: W, after: "#24160A", needs: 4.5 },
  { id: "whiteOnEv1Dark", theme: "dark", bg: "#E8AE7A", before: W, after: "#24160A", needs: 4.5 },
  { id: "stepTodoDark", theme: "dark", bg: "#121917", before: "#6F8178", after: "#808C86", needs: 4.5 },
  { id: "amberTagDark", theme: "dark", bg: W, before: "#F4C99D", after: "#8E4A14", needs: 4.5 },
  { id: "chipOnDark", theme: "dark", bg: "#A8E6C8", before: W, after: "#08241A", needs: 4.5 },
  { id: "sportDark", theme: "dark", bg: "#2A8A5C", before: W, after: W, afterBg: "#2D6B47", needs: 4.5 },
  { id: "uteDark", theme: "dark", bg: "#2F8C77", before: W, after: W, afterBg: "#46683A", needs: 4.5 },
  { id: "socialDark", theme: "dark", bg: "#D2643C", before: W, after: W, afterBg: "#924F33", needs: 4.5 },
  { id: "skolaDark", theme: "dark", bg: "#A47E1C", before: W, after: W, afterBg: "#6E5822", needs: 4.5 },
  { id: "ev0Dark", theme: "dark", bg: "#5A6FE0", before: W, after: W, afterBg: "#4D60C2", needs: 4.5 },
];

/* Politiker in dark mode (decision Q6): candidates against the dark surface; Opal uses #9FB0E8. */
const politikerDarkCandidates = ["#7B8FD9", "#9FB0E8", "#A9B6F2"];

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-sheet-title">{title}</h2>
      {sub && <p className="mt-1 text-sub text-muted">{sub}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/* Re-renders when data-theme on <html> changes. */
function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, currentTheme, () => "light");
}

function useCssValue(name: string) {
  return useSyncExternalStore(
    subscribeTheme,
    () => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    () => "",
  );
}

function Swatch({ token }: { token: string }) {
  const value = useCssValue(`--color-${token}`);
  return (
    <div className="flex items-center gap-3 rounded-input border border-line bg-surface p-2">
      <span className="h-10 w-10 flex-none rounded-ib border border-line" style={{ background: `var(--color-${token})` }} />
      <span className="min-w-0">
        <code className="block truncate font-mono text-[12px] font-bold">{token}</code>
        <code className="block truncate font-mono text-[11px] text-muted">{value}</code>
      </span>
    </div>
  );
}

function Ratio({ fg, bg, needs }: { fg: string; bg: string; needs: number }) {
  const r = contrast(fg, bg);
  const ok = r >= needs;
  return (
    <span className={ok ? "font-bold text-primary" : "font-bold text-red"}>
      {r.toFixed(2)} {ok ? "✓" : "✕"}
    </span>
  );
}

export function TokensScreen() {
  const { t, tp, locale, setLocale } = useI18n();
  const theme = useTheme();
  const [seg, setSeg] = useState<"a" | "b">("a");
  const [tg, setTg] = useState<"a" | "b">("a");
  const [sw, setSw] = useState(true);
  const [opt, setOpt] = useState(1);
  const [scale, setScale] = useState<number | null>(4);
  const [chip, setChip] = useState<string>("sport");
  const [voted, setVoted] = useState(false);

  const switchTheme = () => applyTheme(theme === "dark" ? "light" : "dark");

  const stepLabels = {
    posted: t("steps.posted"),
    review: t("steps.review"),
    council: t("steps.council"),
    decision: t("steps.decision"),
    done: t("steps.done"),
  };

  const sample = t("dev.sampleText");

  return (
    <main className="min-h-dvh bg-bg px-5 pt-6 pb-20">
      <div className="mx-auto max-w-[1100px]">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-page-title">{t("dev.tokensTitle")}</h1>
            <p className="mt-1 text-sub text-muted">{t("dev.tokensSub")}</p>
          </div>
          <div className="flex gap-2">
            <Button small variant="secondary" onClick={() => setLocale(locale === "sv" ? "en" : "sv")}>
              {t("dev.toggleLang")} ({locale.toUpperCase()})
            </Button>
            <Button small onClick={switchTheme}>
              {t("dev.toggleTheme")} ({theme === "dark" ? t("dev.darkMode") : t("dev.light")})
            </Button>
          </div>
        </header>

        <Section title={t("dev.colours")}>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2">
            {colourTokens.map((c) => (
              <Swatch key={c} token={c} />
            ))}
          </div>
        </Section>

        <Section title={t("dev.categories")}>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
            {categories.map((c, i) => (
              <div key={c.key} className="flex flex-col gap-3">
                <div
                  className="flex h-[170px] flex-col rounded-card p-[22px] text-white shadow-(--shadow-card)"
                  style={{ "--cc": c.color, background: c.color } as CSSProperties}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Tag tone="category" onColour>
                      {t(`categories.${c.key}` as MessageKey)}
                    </Tag>
                    {/* Secondary text on cards is full white (contrast, approved; design had 80%). */}
                    <span className="text-[13px] font-semibold text-white">{t("rankM", { n: i + 1 })}</span>
                  </div>
                  <h3 className="mt-4 mb-2 line-clamp-2 text-card-title-sm text-balance">{sample}</h3>
                  <ProgressBar value={0.6} onColour className="mt-auto" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip color={c.color} textColor={c.text} on={chip === c.key} onClick={() => setChip(c.key)}>
                    {t(`categories.${c.key}` as MessageKey)}
                  </Chip>
                  <RankBadge rank={i + 1} color={c.color} top />
                  <RankBadge rank={i + 6} color={c.color} textColor={c.text} />
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section title={t("dev.sources")}>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
            {sources.map((s) => (
              <div key={s.key} className="tint-7 rounded-qcard border p-4" style={{ "--cc": s.color, "--cc-text": s.text } as CSSProperties}>
                <SourceLine name={t(`sources.${s.key}` as MessageKey)} source={s.key} />
                <h3 className="mt-2.5 mb-3 text-q-title text-balance">{sample}</h3>
                <div className="flex items-center justify-between text-[13px] leading-normal font-semibold text-muted">
                  <span>{tp("closes", 3)}</span>
                  <span className="flex items-center gap-0.5 text-on-tint">
                    {t("seeRes")}
                    <Icon name="chev" size={16} stroke={2.2} />
                  </span>
                </div>
              </div>
            ))}
          </div>
          <h3 className="mt-6 text-label">{t("dev.politikerDark")}</h3>
          <div className="mt-2 flex flex-wrap gap-3">
            {politikerDarkCandidates.map((c) => (
              <div key={c} className="flex items-center gap-2 rounded-input p-3" style={{ background: "#101614", color: "#EEF4F1" }}>
                <i className="h-3 w-3 rounded-full" style={{ background: c }} />
                <code className="font-mono text-[12px]">{c}</code>
                <Ratio fg={c} bg="#101614" needs={3} />
              </div>
            ))}
          </div>
        </Section>

        <Section title={t("dev.events")}>
          <div className="flex gap-3">
            {eventColors.map((c, i) => (
              <DateBadge key={c.color} day={3 + i * 4} month={locale === "sv" ? "dec" : "Dec"} color={c.color} textColor={c.text} monthColor={c.month} />
            ))}
          </div>
        </Section>

        <Section title={t("dev.type")}>
          <div className="flex flex-col gap-3 rounded-list border border-line bg-surface p-4">
            {typeTokens.map((k) => (
              <div key={k} className="flex items-baseline gap-4">
                <code className="w-32 flex-none font-mono text-[12px] text-muted">{k}</code>
                <span
                  className="truncate"
                  style={{
                    fontSize: `var(--text-${k})`,
                    lineHeight: `var(--text-${k}--line-height, 1.45)`,
                    fontWeight: `var(--text-${k}--font-weight, 400)`,
                    letterSpacing: `var(--text-${k}--letter-spacing, normal)`,
                  }}
                >
                  {k === "vote" ? "215" : sample}
                </span>
              </div>
            ))}
            <div className="flex items-baseline gap-4">
              <code className="w-32 flex-none font-mono text-[12px] text-muted">mono</code>
              <span className="font-mono text-[14px] font-bold">a1b2c3d4</span>
            </div>
          </div>
        </Section>

        <Section title={t("dev.radii")}>
          <div className="flex flex-wrap gap-3">
            {radiusTokens.map((r) => (
              <div key={r} className="flex flex-col items-center gap-1">
                <div className="h-16 w-16 border border-line bg-surface" style={{ borderRadius: `var(--radius-${r})` }} />
                <code className="font-mono text-[11px] text-muted">{r}</code>
              </div>
            ))}
          </div>
        </Section>

        <Section title={t("dev.shadows")}>
          <div className="flex flex-wrap gap-6">
            {shadowTokens.map((s) => (
              <div key={s} className="flex flex-col items-center gap-2">
                <div
                  className="h-20 w-28 rounded-list"
                  style={{ "--cc": "var(--color-cat-social)", boxShadow: `var(--shadow-${s})`, background: s.startsWith("card") ? "var(--cc)" : "var(--color-surface)" } as CSSProperties}
                />
                <code className="font-mono text-[11px] text-muted">{s}</code>
              </div>
            ))}
          </div>
        </Section>

        <Section title={t("dev.primitives")}>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="flex flex-col gap-4 rounded-list bg-sheet p-5">
              <div className="flex gap-2.5">
                <Button variant="secondary">
                  <Icon name="x" size={18} stroke={2} />
                  {t("skip")}
                </Button>
                <Button>
                  <Icon name="check" size={18} stroke={2} />
                  {t("backIt")}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button small>{t("restart")}</Button>
                <Button small variant="secondary">{t("seeBoard")}</Button>
                <VoteButton on={voted} onClick={() => setVoted((v) => !v)}>
                  {voted ? t("voted") : t("vote")}
                </VoteButton>
                <BackButton>
                  <Icon name="left" size={20} stroke={2.2} />
                  {t("back")}
                </BackButton>
              </div>
              <Segmented
                label={t("swipe")}
                value={seg}
                onChange={setSeg}
                options={[
                  { value: "a", label: t("swipe") },
                  { value: "b", label: t("board") },
                ]}
              />
              <Toggle
                label={t("help")}
                value={tg}
                onChange={setTg}
                options={[
                  { value: "a", label: t("just") },
                  { value: "b", label: t("count") },
                ]}
              />
              <div className="flex items-center justify-between gap-3 rounded-group border border-line bg-group px-4 py-3.5">
                <div>
                  <h4 className="text-[15px] font-bold">{t("dark")}</h4>
                  <p className="text-[13px] text-muted">{t("darkS")}</p>
                </div>
                <Switch on={sw} onChange={setSw} label={t("dark")} />
              </div>
              <div className="flex flex-wrap gap-2">
                {(["default", "indigo", "amber", "neutral"] as TagTone[]).map((tone) => (
                  <Tag key={tone} tone={tone}>
                    {tone === "indigo" ? t("status.sent_to_council") : tone === "amber" ? t("checking") : tone === "neutral" ? t("notNow") : t("status.new")}
                  </Tag>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 rounded-hero p-4" style={{ background: "var(--color-cat-kultur)" }}>
                {(["category", "indigo", "amber", "neutral"] as TagTone[]).map((tone) => (
                  <Tag key={tone} tone={tone} onColour>
                    {tone === "indigo" ? t("status.sent_to_council") : tone === "amber" ? t("checking") : tone === "neutral" ? t("notNow") : t("categories.kultur")}
                  </Tag>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Chip on>{t("categories.sport")}</Chip>
                <Chip>{t("categories.kultur")}</Chip>
              </div>
              <div role="radiogroup" aria-label={t("tChoice")}>
                {places.slice(0, 2).map((p, i) => (
                  <Option key={p.key} on={opt === i} onClick={() => setOpt(i)}>
                    {p.name[locale]}
                  </Option>
                ))}
              </div>
              <ScaleButtons label={t("tScale")} value={scale} onChange={setScale} />
            </div>

            <div className="flex flex-col gap-4 rounded-list bg-sheet p-5">
              <GrabHandle />
              <div className="flex items-center justify-between rounded-input bg-header px-5 pt-1.5 pb-3.5">
                <div className="text-wordmark text-wordmark">
                  {t("app.name")}
                  <small className="mt-[3px] block text-[12px] leading-normal font-bold tracking-normal text-wordmark-sub">{t("app.area")}</small>
                </div>
                <IconButton aria-label={t("settings")}>
                  <Icon name="gear" size={20} stroke={1.8} />
                </IconButton>
              </div>
              <CyclePill>
                <RichText text={t("cycle", { days: tp("days", 12) })} />
              </CyclePill>
              <div>
                <ProgressBar value={0.7} />
                <ProgressBar value={0.45} fill="var(--color-cat-transport)" />
              </div>
              <div>
                <ResultBar label={places[0].name[locale]} value="71" share={0.71} mine />
                <ResultBar label={places[1].name[locale]} value="46" share={0.46} />
              </div>
              {statuses.map((s: Status) => (
                <div key={s}>
                  <code className="font-mono text-[11px] text-muted">{s}</code>
                  <Stepper status={s} labels={stepLabels} notNowLabel={t("steps.notNow")} />
                </div>
              ))}
              <InfoBox label={t("nextQ")}>{sample}</InfoBox>
              <ReplyBox label={t("reply")}>{sample}</ReplyBox>
              <div className="grid grid-cols-2 gap-2">
                <Fact value="215" label={tp("votes", 215)} />
                <Fact value="12 nov" label={t("posted")} />
              </div>
              <CutLine>{t("cut")}</CutLine>
              <div className="flex items-center gap-6">
                <span className="relative inline-flex">
                  <Icon name="q" />
                  <NavBadge count={3} />
                </span>
                <ToastPill>{t("backed", { t: sample })}</ToastPill>
              </div>
            </div>
          </div>
        </Section>

        <Section title={t("dev.icons")}>
          <div className="flex flex-wrap gap-4">
            {iconNames.map((n) => (
              <div key={n} className="flex w-16 flex-col items-center gap-1 text-primary">
                <Icon name={n} />
                <code className="font-mono text-[11px] text-muted">{n}</code>
              </div>
            ))}
          </div>
        </Section>

        <Section title={t("dev.contrast")} sub={t("dev.contrastSub")}>
          <div className="overflow-x-auto rounded-list border border-line bg-surface">
            <table className="w-full text-left text-[13px]">
              <thead className="text-muted">
                <tr>
                  <th className="p-3">#</th>
                  <th className="p-3">{t("dev.before")}</th>
                  <th className="p-3">{t("dev.ratio")}</th>
                  <th className="p-3">{t("dev.after")}</th>
                  <th className="p-3">{t("dev.ratio")}</th>
                  <th className="p-3">{t("dev.needs")}</th>
                </tr>
              </thead>
              <tbody>
                {contrastRows.map((row) => (
                  <tr key={row.id} className="border-t border-line align-top">
                    <td className="p-3">
                      <b className="block">{t(`dev.contrastRows.${row.id}` as MessageKey)}</b>
                      <span className="text-muted">{row.theme === "dark" ? t("dev.darkMode") : t("dev.light")}</span>
                    </td>
                    <td className="p-3">
                      <ContrastSample fg={row.before} bg={row.bg} text={sample} />
                    </td>
                    <td className="p-3">
                      <Ratio fg={row.before} bg={row.bg} needs={row.needs} />
                    </td>
                    <td className="p-3">
                      <ContrastSample fg={row.after} bg={row.afterBg ?? row.bg} text={sample} />
                    </td>
                    <td className="p-3">
                      <Ratio fg={row.after} bg={row.afterBg ?? row.bg} needs={row.needs} />
                    </td>
                    <td className="p-3">{row.needs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </div>
    </main>
  );
}

function ContrastSample({ fg, bg, text, label }: { fg: string; bg: string; text: string; label?: string }) {
  return (
    <div className="inline-flex min-w-[220px] flex-col rounded-ib px-3 py-2" style={{ background: bg, color: fg }}>
      {label && <span className="text-[11px] font-bold opacity-90">{label}</span>}
      <span className="text-[13px] font-semibold">{text}</span>
      <code className="font-mono text-[11px]">
        {fg} / {bg}
      </code>
    </div>
  );
}
