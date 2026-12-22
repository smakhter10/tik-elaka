import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

export interface FitSingleLineOptions {
  /** Absolute lower bound in CSS pixels. Default 11. */
  minFontSize?: number;
  /** Lower bound as a fraction of the element's base font size. Default 0 (off). */
  minScale?: number;
  /** Extra width reserved (fraction of current font size) for outline/shadow overhang. */
  safetyScale?: number;
  /** Multiplicative shrink step per iteration. Default 0.97. */
  step?: number;
}

/**
 * Shrinks a single-line display label until it fits the width of its parent.
 * The CSS base size (which can use container-query units or clamp()) is
 * restored before every measurement so the label scales naturally with the
 * card first and only falls back to a smaller size when the text is genuinely
 * too long. Text width is measured with a Range so centred overflow is
 * measured accurately (scrollWidth only sees the right-hand overflow).
 */
export function useFitSingleLine<T extends HTMLElement>(
  text: string,
  options: number | FitSingleLineOptions = {},
) {
  const textRef = useRef<T | null>(null);
  const resolved: FitSingleLineOptions =
    typeof options === "number" ? { minFontSize: options } : options;
  const { minFontSize = 11, minScale = 0, safetyScale = 0, step = 0.97 } = resolved;

  const fit = useCallback(() => {
    const el = textRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    el.style.fontSize = "";
    const baseSize = parseFloat(window.getComputedStyle(el).fontSize);
    const available = parent.clientWidth;
    if (!Number.isFinite(baseSize) || baseSize <= 0 || available <= 0) return;

    const measure = () => {
      // getBoundingClientRect includes ancestor transforms (e.g. reveal
      // animations scaling a card); divide them out so fitting compares
      // against the untransformed layout width of the parent.
      const elRect = el.getBoundingClientRect();
      const scale =
        el.offsetWidth > 0 && elRect.width > 0 ? elRect.width / el.offsetWidth : 1;
      if (typeof document.createRange === "function") {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rect = range.getBoundingClientRect();
        if (rect.width > 0) return rect.width / scale;
      }
      return el.scrollWidth;
    };

    const min = Math.max(Math.min(minFontSize, baseSize), baseSize * minScale);
    let size = baseSize;
    let guard = 0;
    while (
      measure() > available - size * safetyScale + 0.5 &&
      size > min &&
      guard < 160
    ) {
      size = Math.max(min, size * step);
      el.style.fontSize = `${size}px`;
      guard += 1;
    }
  }, [minFontSize, minScale, safetyScale, step]);

  useLayoutEffect(() => {
    fit();
  }, [fit, text]);

  useEffect(() => {
    const el = textRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    let cancelled = false;
    const scheduleFit = () => {
      if (!cancelled) fit();
    };

    const observer = new ResizeObserver(scheduleFit);
    observer.observe(parent);

    if (document.fonts?.ready) {
      void document.fonts.ready.then(scheduleFit).catch(() => undefined);
    }

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [fit, text]);

  return textRef;
}

/**
 * Shrinks a text block until its (max-height constrained) panel no longer
 * overflows. Used for location ability descriptions of varying lengths.
 */
export function useFitToPanel<T extends HTMLElement, P extends HTMLElement>(
  text: string,
  minFontSize = 9.5,
) {
  const panelRef = useRef<P | null>(null);
  const textRef = useRef<T | null>(null);

  const fit = useCallback(() => {
    const panel = panelRef.current;
    const el = textRef.current;
    if (!panel || !el) return;

    el.style.fontSize = "";
    const baseSize = parseFloat(window.getComputedStyle(el).fontSize);
    if (!Number.isFinite(baseSize) || baseSize <= 0) return;

    const min = Math.min(minFontSize, baseSize);
    let size = baseSize;
    let guard = 0;
    while (panel.scrollHeight > panel.clientHeight + 0.5 && size > min && guard < 80) {
      size = Math.max(min, size * 0.95);
      el.style.fontSize = `${size}px`;
      guard += 1;
    }
  }, [minFontSize]);

  useLayoutEffect(() => {
    fit();
  }, [fit, text]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    let cancelled = false;
    const scheduleFit = () => {
      if (!cancelled) fit();
    };

    // Observe the fixed-size card body rather than the panel itself: shrinking
    // the text changes the panel height and would otherwise re-trigger the fit.
    const observer = new ResizeObserver(scheduleFit);
    observer.observe(panel.parentElement ?? panel);

    if (document.fonts?.ready) {
      void document.fonts.ready.then(scheduleFit).catch(() => undefined);
    }

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [fit, text]);

  return { panelRef, textRef };
}
