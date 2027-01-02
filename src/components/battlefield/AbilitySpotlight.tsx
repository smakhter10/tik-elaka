import { useLayoutEffect, useRef } from "react";
import { CharacterCard } from "../cards";
import { AbilityIcons } from "../cards/AbilityIcons";
import { cardDataForUnit } from "./battlefieldData";
import { impactLabel, SPOTLIGHT_RETURN_MS, type EffectFamily, type SpotlightFrame } from "../../store/abilityPresentation";
import type { Side } from "../../engine/types";
import { SIDE_LABEL } from "../../utils/describe";
import { useText } from "../../i18n/useText";
import "./abilitySpotlight.css";

const tones: Record<EffectFamily, string> = {
  heal: "#a5e3a0", damage: "#ff9866", protect: "#88ddf3", buff: "#ffd478",
  debuff: "#d2abff", hp: "#ffe8a5", move: "#a4e2e9", summon: "#ffd9a0",
  draw: "#cdb7ff", energy: "#92bcff", copy: "#dbb4f8",
  drain: "#f1a7f2", shield: "#a9edff", ward: "#88ddf3", immune: "#a9edff", reactivate: "#e9b7ff",
};

function mark(ctx: CanvasRenderingContext2D, bounds: DOMRect, rect: DOMRect, tone: string) {
  const left = Math.max(rect.left - 3, bounds.left);
  const top = Math.max(rect.top - 3, bounds.top);
  const width = Math.min(bounds.right, rect.right + 3) - left;
  const height = Math.min(bounds.bottom, rect.bottom + 3) - top;
  if (width <= 0 || height <= 0) return;
  ctx.clearRect(left, top, width, height);
  ctx.strokeStyle = tone;
  ctx.strokeRect(left + 1, top + 1, width - 2, height - 2);
}

export function AbilitySpotlight({ spotlight, speed, duration, humanSide }: {
  spotlight: SpotlightFrame; speed: number; duration: number; humanSide: Side;
}) {
  const t = useText();
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLElement>(null);
  const portrait = useRef<HTMLDivElement>(null);
  const { focus, stage, impacts, exit } = spotlight;
  const card = cardDataForUnit(focus.source);
  const tone = tones[(impacts[0] ?? focus.impacts[0])!.effect];
  const current = stage === "reveal" || !impacts.length ? focus.impacts : impacts;
  const totals = new Map<EffectFamily, number>();
  for (const impact of current) {
    totals.set(impact.effect, (totals.get(impact.effect) ?? 0) + impact.amount);
  }
  const wardTargets = new Set(current.filter(({ effect }) => effect === "ward").flatMap(({ targets }) => targets)).size;

  useLayoutEffect(() => {
    const host = surface.current;
    const sheet = panel.current;
    const piece = portrait.current;
    const board = host?.closest(".bf");
    const art = canvas.current;
    const ctx = art?.getContext("2d");
    if (!host || !sheet || !board || !art || !ctx) return;
    const find = (id: string) => board.querySelector<HTMLElement>(`[data-testid="${CSS.escape(id)}"]`);
    const source = () => find(`unit-${focus.source.instanceId}`);
    const marks = new Map<Element, string>();
    function paint() {
      if (!host || !sheet || !board || !art || !ctx) return;
      marks.clear();
      const bounds = host.getBoundingClientRect();
      const main = board.querySelector(".bf__main")?.getBoundingClientRect() ?? bounds;
      const dock = board.querySelector(".bf-dock")?.getBoundingClientRect();
      const drawTargets = (x: HTMLElement | null, color: string) => { if (x) marks.set(x, color); };
      drawTargets(source(), "#e5c47f");
      for (const impact of impacts) {
        for (const id of impact.targets) {
          const target = find(`unit-${id}`);
          drawTargets(target, tones[impact.effect]);
          if (impact.effect === "buff" || impact.effect === "debuff" || impact.effect === "copy") {
            drawTargets(target?.querySelector(".te-stat-badge--power") ?? null, tones[impact.effect]);
          }
        }
        if (impact.copiedFrom) drawTargets(find(`unit-${impact.copiedFrom}`), tones.copy);
        if (impact.from !== undefined) drawTargets(find(`location-${impact.from}`), tones.move);
        if (impact.to !== undefined) drawTargets(find(`location-${impact.to}`), tones.move);
        if (impact.effect === "draw") drawTargets(find(impact.actor === humanSide ? "hand" : "opponent-hand"), tones.draw);
        if (impact.effect === "energy" && impact.actor === humanSide) drawTargets(find("energy-indicator"), tones.energy);
      }
      const boxes = [...marks].map(([el, color]) => [el.getBoundingClientRect(), color] as const);
      const midX = main.left + main.width / 2;
      const midY = main.top + main.height / 2;
      const avgX = boxes.length ? boxes.reduce((sum, [rect]) => sum + rect.left + rect.width / 2, 0) / boxes.length : midX;
      const avgY = boxes.length ? boxes.reduce((sum, [rect]) => sum + rect.top + rect.height / 2, 0) / boxes.length : midY;
      sheet.dataset.anchor = avgX >= midX ? "left" : "right";
      sheet.dataset.vertical = avgY >= midY ? "top" : "bottom";
      host.style.setProperty("--spot-top", `${main.top + 6}px`);
      host.style.setProperty("--spot-bottom", `${Math.max(8, bounds.bottom - (dock?.top ?? main.bottom) + 5)}px`);
      const ratio = Math.min(devicePixelRatio || 1, 1.5);
      art.width = Math.ceil(bounds.width * ratio);
      art.height = Math.ceil(bounds.height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, -bounds.left * ratio, -bounds.top * ratio);
      ctx.fillStyle = "rgba(3, 12, 13, .61)";
      ctx.fillRect(bounds.left, bounds.top, bounds.width, bounds.height);
      ctx.lineWidth = 2;
      for (const [rect, color] of boxes) mark(ctx, rect.top >= main.top && rect.bottom <= main.bottom ? main : bounds, rect, color);
      for (const impact of impacts) {
        if (stage !== "effect" || impact.from === undefined || impact.to === undefined) continue;
        const from = find(`location-${impact.from}`)?.getBoundingClientRect();
        const to = find(`location-${impact.to}`)?.getBoundingClientRect();
        if (!from || !to) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(main.left, main.top, main.width, main.height);
        ctx.clip();
        ctx.beginPath();
        ctx.setLineDash([4, 7]);
        ctx.strokeStyle = tones.move;
        ctx.moveTo(from.left + from.width / 2, from.top + 8);
        ctx.lineTo(to.left + to.width / 2, to.top + 8);
        ctx.stroke();
        ctx.restore();
      }
    }

    paint();
    const fly = () => {
      const from = source()?.getBoundingClientRect();
      const to = piece?.getBoundingClientRect();
      if (!from || !to || !to.width) return "translateY(10px) scale(.9)";
      return `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.width / to.width})`;
    };
    const animations: Animation[] = [];
    if (stage === "reveal") animations.push(...[
      piece?.animate([{ transform: fly(), opacity: .25 }, { transform: "none", opacity: 1 }], { duration: 250 / speed, easing: "ease-out" }),
      art.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 / speed }),
    ].filter((animation): animation is Animation => !!animation));
    if (exit) {
      const timing = { delay: Math.max(0, duration - SPOTLIGHT_RETURN_MS) / speed, duration: SPOTLIGHT_RETURN_MS / speed, fill: "forwards" as const };
      if (piece) animations.push(piece.animate([{ transform: "none", opacity: 1 }, { transform: fly(), opacity: 0 }], timing));
      animations.push(art.animate([{ opacity: 1 }, { opacity: 0 }], timing));
      animations.push(sheet.animate([{ opacity: 1 }, { opacity: 0 }], timing));
    }
    window.addEventListener("resize", paint);
    board.addEventListener("scroll", paint, true);
    return () => {
      window.removeEventListener("resize", paint);
      board.removeEventListener("scroll", paint, true);
      animations.forEach((animation) => animation.cancel());
    };
  }, [focus, stage, impacts, exit, duration, speed, humanSide]);

  return (
    <div className="bf-spotlight" ref={surface} data-testid="ability-spotlight" data-stage={stage}
      data-source={focus.source.instanceId} data-targets={[...new Set(impacts.flatMap((impact) => impact.targets))].join(" ")}>
      <canvas ref={canvas} aria-hidden="true" />
      <aside ref={panel} className="bf-spotlight__panel" role="status" data-side={focus.source.owner}>
        <div ref={portrait} className="bf-spotlight__card" aria-hidden="true">
          <CharacterCard {...card} disabled />
        </div>
        <div className="bf-spotlight__copy">
          <span className="bf-spotlight__source">{t(card.name)} · {t(SIDE_LABEL[focus.source.owner])}{focus.reaction && ` · ${t("Reaction")}`}</span>
          <h2>{!card.rules && <AbilityIcons definitionId={card.id} />}{t(card.abilityName)}</h2>
          {!card.rules && <p>{t(card.abilityDescription)}</p>}
          <p className="bf-spotlight__result" style={{ color: tone }}>
            {[...totals].map(([effect, amount]) => effect === "ward" && wardTargets > 1
              ? `Ward on ${wardTargets} allies` : impactLabel(effect, amount)).join(" · ")}
          </p>
        </div>
      </aside>
    </div>
  );
}
