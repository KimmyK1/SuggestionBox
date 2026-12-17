"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Icon } from "@/components/ui/Icon";
import { Switch } from "@/components/ui/Toggle";
import { cn } from "@/components/ui/cn";
import { useModeratorTheme } from "./ModeratorTheme";
import { settingsMenu, type SettingsEvent } from "./settingsMenu";

/*
 * Settings in the moderator sidebar (phase 17): a gear button above Logga ut that opens a small panel above it
 * with Mörkt läge and Visa guiden igen. A disclosure (the button says whether the panel is open); Escape closes it
 * and gives the focus back to the button, a click outside or Tab out of it closes it too. The rules are in
 * settingsMenu.ts.
 */
export function ModSettings({ onReplayTour }: { onReplayTour: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useModeratorTheme();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const send = (event: SettingsEvent) => {
    const result = settingsMenu(open, event);
    setOpen(result.open);
    for (const effect of result.effects) {
      if (effect.type === "theme") setTheme(effect.theme);
      else if (effect.type === "tour") onReplayTour();
      else if (effect.type === "focusButton") buttonRef.current?.focus();
      else if (effect.type === "focusPanel") window.requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>("button")?.focus());
    }
  };
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });

  /* A click anywhere outside the button and the panel closes the menu. */
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) sendRef.current({ type: "outside" });
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      send({ type: "escape" });
    }
  };

  return (
    <div
      ref={wrapRef}
      className="relative"
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (open && e.relatedTarget && !wrapRef.current?.contains(e.relatedTarget as Node)) send({ type: "outside" });
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => send({ type: "button" })}
        className={cn(
          "-mx-2 flex min-h-10 w-[calc(100%+16px)] cursor-pointer items-center gap-2 rounded-sm-btn px-2 text-left text-[14px] font-bold text-header-btn-ink hover:bg-header-btn",
          open && "bg-header-btn",
        )}
      >
        <Icon name="gear" size={18} />
        {t("mod.settings.label")}
      </button>
      {/* After the button in the page order, so Tab goes from the button into the panel; it shows above the button. */}
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label={t("mod.settings.label")}
          className="absolute right-0 bottom-full left-0 z-20 mb-2 rounded-box border border-line-strong bg-surface p-2 text-ink shadow-[0_12px_32px_-12px_rgba(15,31,23,0.35)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.07),0_16px_36px_-14px_rgba(0,0,0,0.7)]"
        >
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-sm-btn px-2 font-bold">
            <span className="flex-1">{t("mod.settings.dark")}</span>
            <Switch on={theme === "dark"} onChange={(on) => send({ type: "dark", on })} label={t("mod.settings.dark")} />
          </label>
          <button
            type="button"
            onClick={() => send({ type: "guide" })}
            className="mt-1 flex min-h-11 w-full cursor-pointer items-center rounded-sm-btn px-2 text-left font-bold hover:bg-soft"
          >
            {t("mod.tour.again")}
          </button>
        </div>
      )}
    </div>
  );
}
