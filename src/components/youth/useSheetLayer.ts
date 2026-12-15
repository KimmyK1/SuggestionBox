"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export const SHEET_MS = 380;

/*
 * One layer of sheets. The youth app has two: "base" (idea detail, question, settings) and
 * "top" (sign-in flow, Integritet, Radera konto), which slides up over the base sheet so the sheet
 * underneath stays exactly as it was.
 * - show(): slides the layer up, or changes the content in place if it is already up (no slide out and in).
 * - hide(): slides it down and gives focus back to the element that opened it (the button that was pressed).
 */
export function useSheetLayer<T>(rootRef: RefObject<HTMLElement | null>, layer: "base" | "top") {
  const [state, setState] = useState<T | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<T | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const closeTimer = useRef(0);

  const focusInitial = useCallback(() => {
    const dialog = rootRef.current?.querySelector<HTMLElement>(`[role=dialog][data-layer=${layer}]`);
    const target = dialog?.querySelector<HTMLElement>("[data-initial-focus]") ?? dialog?.querySelector<HTMLElement>("[data-autofocus]");
    target?.focus({ preventScroll: true });
  }, [layer, rootRef]);

  const show = useCallback(
    (next: T) => {
      window.clearTimeout(closeTimer.current);
      const alreadyUp = ref.current !== null;
      ref.current = next;
      setState(next);
      if (!alreadyUp) {
        returnFocus.current = document.activeElement as HTMLElement | null;
        setOpen(false);
      }
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          setOpen(true);
          focusInitial();
        }),
      );
    },
    [focusInitial],
  );

  const hide = useCallback((options?: { restoreFocus?: boolean }) => {
    if (!ref.current) return;
    ref.current = null;
    setOpen(false);
    const target = returnFocus.current;
    returnFocus.current = null;
    if (options?.restoreFocus !== false && target) {
      // The element may sit under this layer, which is inert while the layer is up: focus once that is cleared.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (target.isConnected) target.focus({ preventScroll: true });
        }),
      );
    }
    closeTimer.current = window.setTimeout(() => setState(null), SHEET_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  return { state, open, ref, show, hide };
}
