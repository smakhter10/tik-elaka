import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { LaneIndex } from "../../engine/types";
import type { CharacterCardData } from "../cards/types";

type DragCard = { id: string; card: CharacterCardData };
type Gesture = DragCard & { pointer: number; type: string; x: number; y: number; node: HTMLElement; lifted: boolean };

export function handGesture(dx: number, dy: number, type: string) {
  if (Math.hypot(dx, dy) < (type === "touch" ? 12 : 6)) return "tap";
  return type === "touch" && Math.abs(dx) >= Math.abs(dy) ? "scroll" : "drag";
}

function laneAt(x: number, y: number): LaneIndex | null {
  const lane = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-bf-drop-lane]")?.dataset.bfDropLane;
  return lane === "0" || lane === "1" || lane === "2" ? Number(lane) as LaneIndex : null;
}

export function useHandDrag(enabled: boolean, drop: (id: string, lane: LaneIndex | null) => void) {
  const gesture = useRef<Gesture | null>(null);
  const swallowClickUntil = useRef(0);
  const preview = useRef<HTMLDivElement>(null);
  const point = useRef({ x: 0, y: 0 });
  const hovered = useRef<LaneIndex | null>(null);
  const [drag, setDrag] = useState<DragCard | null>(null);
  const [over, setOver] = useState<LaneIndex | null>(null);
  const commitDrop = useRef(drop);
  commitDrop.current = drop;

  function movePreview() {
    const { x, y } = point.current;
    preview.current?.style.setProperty("transform", `translate3d(${x}px,${y}px,0)`);
  }

  useEffect(movePreview, [drag]);
  useEffect(() => {
    function end() {
      const active = gesture.current;
      if (!active) return;
      gesture.current = null;
      if (active.node.hasPointerCapture(active.pointer)) active.node.releasePointerCapture(active.pointer);
      if (active.lifted) swallowClickUntil.current = performance.now() + 400;
      setDrag(null);
      hovered.current = null;
      setOver(null);
    }
    if (!enabled) { end(); return; }
    function motion(event: PointerEvent) {
      const active = gesture.current;
      if (!active || active.pointer !== event.pointerId) return;
      if (!active.lifted) {
        const intent = handGesture(event.clientX - active.x, event.clientY - active.y, active.type);
        if (intent === "scroll") {
          swallowClickUntil.current = performance.now() + 400;
          end();
          return;
        }
        if (intent === "tap") return;
        active.lifted = true;
        if (active.node.isConnected) active.node.setPointerCapture(event.pointerId);
        setDrag({ id: active.id, card: active.card });
      }
      if (event.cancelable) event.preventDefault();
      point.current = { x: event.clientX, y: event.clientY };
      movePreview();
      const lane = laneAt(event.clientX, event.clientY);
      if (lane !== hovered.current) {
        hovered.current = lane;
        setOver(lane);
      }
    }
    function release(event: PointerEvent) {
      const active = gesture.current;
      if (!active || active.pointer !== event.pointerId) return;
      end();
      if (active.lifted) commitDrop.current(active.id, laneAt(event.clientX, event.clientY));
    }
    function cancelPointer(event: PointerEvent) { if (gesture.current?.pointer === event.pointerId) end(); }
    function lostCapture(event: PointerEvent) {
      if (gesture.current?.node === event.target) cancelPointer(event);
    }
    function escape(event: KeyboardEvent) { if (event.key === "Escape") end(); }
    function hide() { if (document.hidden) end(); }
    window.addEventListener("pointermove", motion, { passive: false });
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", cancelPointer);
    window.addEventListener("lostpointercapture", lostCapture);
    window.addEventListener("keydown", escape);
    window.addEventListener("resize", end);
    window.addEventListener("blur", end);
    document.addEventListener("visibilitychange", hide);
    return () => {
      end();
      window.removeEventListener("pointermove", motion);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", cancelPointer);
      window.removeEventListener("lostpointercapture", lostCapture);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("resize", end);
      window.removeEventListener("blur", end);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [enabled]);

  function begin(event: ReactPointerEvent<HTMLElement>, id: string, card: CharacterCardData) {
    if (!enabled || !event.isPrimary || event.button !== 0 || gesture.current) return;
    swallowClickUntil.current = 0;
    gesture.current = {
      id, card, pointer: event.pointerId, type: event.pointerType,
      x: event.clientX, y: event.clientY, node: event.currentTarget, lifted: false,
    };
  }

  return {
    drag, over, preview, begin,
    clearClickGuard: () => { swallowClickUntil.current = 0; },
    consumeClick: () => performance.now() < swallowClickUntil.current,
  };
}
