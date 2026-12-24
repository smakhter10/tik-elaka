import { useLayoutEffect, useRef } from "react";
import type { CombatFrame } from "../../store/combatPlayback";

/** Event-scoped travel and connections. Only DOM positions are measured here. */
export function CombatMotion({ frame, speed }: { frame: CombatFrame; speed: number }) {
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = layer.current;
    const board = host?.closest(".bf");
    if (!host || !board || speed <= 0) return;
    const bounds = host.getBoundingClientRect();
    const animations: Animation[] = [];
    const trails: HTMLElement[] = [];
    const unitAt = (id?: string) => id && board.querySelector<HTMLElement>(`[data-testid="unit-${CSS.escape(id)}"]`);
    const slotAt = (side: string, lane: number, slot: number) =>
      board.querySelector<HTMLElement>(`.bf-zone[data-side="${side}"][data-lane="${lane}"] .bf-slot[data-slot="${slot}"]`);
    for (const event of frame.events) {
      const card = unitAt(event.targetIds?.[0]);
      if (!card) continue;
      const target = card.getBoundingClientRect();
      if (event.type === "CHARACTER_MOVED" && event.actor && typeof event.data?.fromSlot === "number") {
        const origin = slotAt(event.actor, Number(event.data.from), event.data.fromSlot)?.getBoundingClientRect();
        const wrapper = card.closest<HTMLElement>(".bf-slot");
        if (!origin || !wrapper) continue;
        animations.push(wrapper.animate([
          { transform: `translate(${origin.left - target.left}px, ${origin.top - target.top}px)`, zIndex: 9 },
          { transform: "translate(0, 0)", zIndex: 9 },
        ], { duration: Math.min(420, frame.duration) / speed, easing: "cubic-bezier(.22,.72,.26,1)" }));
        continue;
      }
      const drain = event.v3?.drainFrom;
      const from = drain ? unitAt(drain.instanceId) || slotAt(drain.side, drain.lane, drain.slot)
        : event.type === "REACTIVATED" ? unitAt(event.sourceId) : undefined;
      if (!from) continue;
      const origin = from.getBoundingClientRect();
      const x = origin.left + origin.width / 2 - bounds.left;
      const y = origin.top + origin.height / 2 - bounds.top;
      const dx = target.left + target.width / 2 - bounds.left - x;
      const dy = target.top + target.height / 2 - bounds.top - y;
      const line = document.createElement("span");
      line.className = "bf-effect-link";
      line.dataset.effect = drain ? "life-drain" : "reactivation";
      line.style.left = `${x}px`;
      line.style.top = `${y}px`;
      line.style.width = `${Math.hypot(dx, dy)}px`;
      line.style.rotate = `${Math.atan2(dy, dx)}rad`;
      host.append(line);
      trails.push(line);
      animations.push(line.animate([
        { transform: "scaleX(.04)", opacity: 0 },
        { transform: "scaleX(1)", opacity: 1, offset: .68 },
        { transform: "scaleX(1)", opacity: 0 },
      ], { duration: 420 / speed, easing: "ease-out", fill: "both" }));
    }
    return () => {
      animations.forEach((animation) => animation.cancel());
      trails.forEach((trail) => trail.remove());
    };
  }, [frame, speed]);
  return <div className="bf-effect-links" aria-hidden="true" ref={layer} />;
}
