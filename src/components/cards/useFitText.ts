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
  /** Wait until the label is near the viewport before measuring it. */
  defer?: boolean;
}

const pendingFits = new Map<Element, () => void>();
let fitObserver: IntersectionObserver | undefined;

function observeFit(element: Element, fit: () => void): () => void {
  fitObserver ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const run = pendingFits.get(entry.target);
      pendingFits.delete(entry.target);
      fitObserver?.unobserve(entry.target);
      run?.();
    }
  }, { rootMargin: "60px 0px" });
  pendingFits.set(element, fit);
  fitObserver.observe(element);
  return () => {
    pendingFits.delete(element);
    fitObserver?.unobserve(element);
  };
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
  const fittedWidth = useRef<number | null>(null);
  const resolved: FitSingleLineOptions =
    typeof options === "number" ? { minFontSize: options } : options;
  const { minFontSize = 11, minScale = 0, safetyScale = 0, step = 0.97, defer = false } = resolved;
  const lazy = defer && typeof IntersectionObserver !== "undefined";

  const fit = useCallback(() => {
    const el = textRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    const available = parent.clientWidth;
    fittedWidth.current = available;
    el.style.fontSize = "";
    const baseSize = parseFloat(window.getComputedStyle(el).fontSize);
    if (!Number.isFinite(baseSize) || baseSize <= 0 || available <= 0) return;

    const range = typeof document.createRange === "function" ? document.createRange() : null;
    range?.selectNodeContents(el);
    const measure = () => {
      // getBoundingClientRect includes ancestor transforms (e.g. reveal
      // animations scaling a card); divide them out so fitting compares
      // against the untransformed layout width of the parent.
      const elRect = el.getBoundingClientRect();
      const scale =
        el.offsetWidth > 0 && elRect.width > 0 ? elRect.width / el.offsetWidth : 1;
      const width = range?.getBoundingClientRect().width;
      if (width) return width / scale;
      return el.scrollWidth;
    };

    const min = Math.max(Math.min(minFontSize, baseSize), baseSize * minScale);
    const limit = available + 0.5;
    let occupied = measure() + baseSize * safetyScale;
    if (occupied <= limit || baseSize <= min) return;

    // Text width largely scales with font size. Make one proportional jump,
    // then verify the fit to account for glyph hinting and rounding.
    let size = Math.max(min, baseSize * limit / occupied);
    el.style.fontSize = `${size}px`;
    for (let attempt = 0; attempt < 3 && size > min; attempt++) {
      occupied = measure() + size * safetyScale;
      if (occupied <= limit) break;
      size = Math.max(min, size * Math.min(step, limit / occupied));
      el.style.fontSize = `${size}px`;
    }
  }, [minFontSize, minScale, safetyScale, step]);

  useLayoutEffect(() => {
    if (!lazy) fit();
  }, [fit, lazy, text]);

  useEffect(() => {
    const el = textRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    let cancelled = false;
    const scheduleFit = () => {
      if (!cancelled) fit();
    };

    // Setting the font can resize the label's height. Only width changes
    // require another fit, including when a previously hidden card appears.
    let observer: ResizeObserver | undefined;
    const start = () => {
      if (lazy) scheduleFit();
      observer = new ResizeObserver(() => {
        if (parent.clientWidth !== fittedWidth.current) scheduleFit();
      });
      observer.observe(parent);
      if (document.fonts?.status === "loading") {
        void document.fonts.ready.then(scheduleFit).catch(() => undefined);
      }
    };
    const stopWaiting = lazy ? observeFit(parent, start) : undefined;
    if (!lazy) start();

    return () => {
      cancelled = true;
      stopWaiting?.();
      observer?.disconnect();
    };
  }, [fit, lazy, text]);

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
