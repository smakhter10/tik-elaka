import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

const HOLD_MS = 450;
const MOVE_THRESHOLD = 10;

/** Detect touch holds without taking over native scrolling or mouse input. */
export function useTouchHold() {
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    timer?: number;
    suppressClick: boolean;
  } | null>(null);

  function clearTimer() {
    if (gesture.current?.timer !== undefined) window.clearTimeout(gesture.current.timer);
  }

  useEffect(() => () => {
    if (gesture.current?.timer !== undefined) window.clearTimeout(gesture.current.timer);
  }, []);

  return {
    start(event: PointerEvent, onHold?: () => void) {
      if (!event.isPrimary) return;
      clearTimer();
      gesture.current = null;
      if (event.pointerType !== "touch") return;
      // Avoid a synthesized mousedown on a dialog backdrop when a held
      // finger lifts. The control's touch-action still governs scrolling.
      event.preventDefault();
      const next = { id: event.pointerId, x: event.clientX, y: event.clientY, suppressClick: false };
      gesture.current = next;
      if (onHold) gesture.current.timer = window.setTimeout(() => {
        next.suppressClick = true;
        onHold();
      }, HOLD_MS);
    },
    handlers: {
      onPointerMove(event: PointerEvent) {
        const current = gesture.current;
        if (current?.id !== event.pointerId ||
          Math.hypot(event.clientX - current.x, event.clientY - current.y) < MOVE_THRESHOLD) return;
        clearTimer();
        current.suppressClick = true;
      },
      onPointerUp(event: PointerEvent) {
        if (gesture.current?.id === event.pointerId) clearTimer();
      },
      onPointerCancel(event: PointerEvent) {
        if (gesture.current?.id !== event.pointerId) return;
        clearTimer();
        gesture.current.suppressClick = true;
      },
      onContextMenu(event: MouseEvent) {
        if (gesture.current) event.preventDefault();
      },
    },
    activation(event: MouseEvent): "default" | "tap" | "ignore" {
      // Some browsers dispatch a MouseEvent for touch clicks. Track the
      // preceding pointer to support them while retaining keyboard activation.
      if (event.detail === 0 || !gesture.current) return "default";
      const { suppressClick } = gesture.current;
      clearTimer();
      gesture.current = null;
      return suppressClick ? "ignore" : "tap";
    },
  };
}
