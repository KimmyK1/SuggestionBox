"use client";

import type { CreateTypes, Options } from "canvas-confetti";

/*
 * Celebrations with canvas-confetti (phase 14b, step 3).
 * - "post": a confetti burst when someone posts an idea (about 1.8 s).
 * - "vote" and "answer": a small, quick puff from where the person tapped or let go of the card (about 0.75 s).
 * The library draws at most 60 frames a second, so "ticks" below are sixtieths of a second.
 * Never blocking: the library loads on its own after the page is idle, draws in a worker where the browser has
 * one, on a canvas that takes no clicks and is hidden from screen readers. Nothing waits for it, and a failure is
 * ignored. With reduced motion there is no confetti at all.
 */

export type Celebration = "post" | "vote" | "answer";

/* The app's own colours: both greens, amber and a few category colours. */
const colors = ["#5dbe8c", "#1e6b47", "#e37a26", "#f0913a", "#1d5c9e", "#a8326e", "#0e6f85"];

/* Where the last tap or release was, as a share of the window. Older than this, the puff comes from the middle. */
const TAP_FRESH_MS = 3000;
let lastTap = { x: 0.5, y: 0.6, at: -Infinity };
let installed = false;
let loading: Promise<CreateTypes | null> | null = null;

function reducedMotion() {
  return typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function load(): Promise<CreateTypes | null> {
  loading ??= import("canvas-confetti")
    .then(({ default: confetti }) => {
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      canvas.dataset.celebrate = "";
      // Above sheets (13) and the toast (20); clicks go straight through.
      canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:30";
      document.body.appendChild(canvas);
      return confetti.create(canvas, { resize: true, useWorker: true, disableForReducedMotion: true });
    })
    .catch(() => {
      loading = null;
      return null;
    });
  return loading;
}

/* Called once by the youth app: remembers where taps end, and loads the library when the page is idle. */
export function installCelebrations() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener(
    "pointerup",
    (e) => {
      lastTap = { x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight, at: performance.now() };
    },
    { capture: true, passive: true },
  );
  if (reducedMotion()) return;
  const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 1500));
  idle(() => void load());
}

function origin() {
  return performance.now() - lastTap.at < TAP_FRESH_MS ? { x: lastTap.x, y: lastTap.y } : { x: 0.5, y: 0.6 };
}

export function celebrate(kind: Celebration) {
  if (reducedMotion() || document.hidden) return;
  // The tap position is read now, not when the library has loaded.
  const from = origin();
  void load().then((fire) => {
    if (!fire) return;
    const base: Options = { colors, disableForReducedMotion: true };
    if (kind === "post") {
      // A burst from the middle and two side cannons, all gone in about 1.8 s.
      void fire({ ...base, particleCount: 80, spread: 75, startVelocity: 42, gravity: 1.15, origin: { x: 0.5, y: 0.62 }, ticks: 110, scalar: 0.95 });
      void fire({ ...base, particleCount: 35, angle: 60, spread: 55, startVelocity: 50, gravity: 1.15, origin: { x: 0, y: 0.8 }, ticks: 100 });
      void fire({ ...base, particleCount: 35, angle: 120, spread: 55, startVelocity: 50, gravity: 1.15, origin: { x: 1, y: 0.8 }, ticks: 100 });
      return;
    }
    // Small and quick: a few round bits that fall away fast.
    void fire({
      ...base,
      particleCount: kind === "vote" ? 26 : 22,
      spread: 65,
      startVelocity: 24,
      decay: 0.88,
      gravity: 1.3,
      ticks: 45,
      scalar: 0.8,
      shapes: ["circle"],
      origin: from,
    });
  });
}
