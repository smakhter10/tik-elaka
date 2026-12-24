import type { AmbientConfig, ParticleKind, Zone } from "./presets";

const TAU = Math.PI * 2;
const FRAME_MS = 1000 / 30;
const MAX_PIXELS = 1_500_000;
const GLOW_SIZE = 32;

const styles = {
  firefly: { core: "#fff5a2", halo: "#c6ef67", size: [0.8, 1.4], speed: [-4, 3] },
  shadow: { core: "#e0aaff", halo: "#985be0", size: [0.8, 1.7], speed: [-12, -5] },
  leaf: { core: "#b8c57b", halo: "#548953", size: [2.2, 4.0], speed: [5, 11] },
  ember: { core: "#ffedac", halo: "#f5a541", size: [0.8, 1.6], speed: [-18, -9] },
  dust: { core: "#e9d5a4", halo: "#d6ac64", size: [0.55, 1.0], speed: [-8, -3] },
  emerald: { core: "#a9edd5", halo: "#43ba97", size: [0.65, 1.25], speed: [-10, -4] },
} as const;

interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  side: number;
  dx: number;
  dy: number;
  age: number;
  life: number;
  radius: number;
  phase: number;
  blink: number;
  brightness: number;
}

interface RenderZone {
  element: HTMLElement;
  preset: Zone;
  particles: Particle[];
  x: number;
  y: number;
  width: number;
  height: number;
}

const random = (min: number, max: number) => min + Math.random() * (max - min);

function respawn(particle: Particle, region: Zone["region"], scatter = false) {
  const style = styles[particle.kind];
  particle.side = Math.random() < 0.5 ? -1 : 1;
  particle.x = random(0.06, 0.94);
  particle.y = region === "upper" ? random(0.29, 0.68) : random(0.18, 0.86);
  particle.dx = random(-9, 9);
  particle.dy = random(style.speed[0], style.speed[1]);
  particle.life = random(7, 17);
  particle.age = scatter ? Math.random() * particle.life : 0;
  particle.radius = random(style.size[0], style.size[1]);
  particle.phase = random(0, TAU);
  particle.blink = random(0.9, 2.9);
  particle.brightness = random(0.45, 0.9);
}

function glowSprite(kind: ParticleKind) {
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = GLOW_SIZE;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;

  const { core, halo } = styles[kind];
  const center = GLOW_SIZE / 2;
  const glow = ctx.createRadialGradient(center, center, 0, center, center, center);
  glow.addColorStop(0, core);
  glow.addColorStop(0.16, core + "ee");
  glow.addColorStop(0.28, halo + "8a");
  glow.addColorStop(0.57, halo + "28");
  glow.addColorStop(1, halo + "00");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
  return sprite;
}

function drawLeaf(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(-r, 0);
  ctx.quadraticCurveTo(-r * 0.15, -r, r * 1.25, -r * 0.16);
  ctx.quadraticCurveTo(r * 0.1, r * 0.83, -r, 0);
  ctx.fillStyle = styles.leaf.halo;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-r, 0);
  ctx.quadraticCurveTo(0, r * 0.12, r * 0.8, -r * 0.1);
  ctx.lineWidth = 0.65;
  ctx.strokeStyle = styles.leaf.core;
  ctx.stroke();
  ctx.restore();
}

function drawZone(
  ctx: CanvasRenderingContext2D, zone: RenderZone, sprites: Map<ParticleKind, HTMLCanvasElement>,
  elapsed: number, intensity: number,
) {
  const { width, height, preset } = zone;
  if (!width || !height) return;
  const scale = preset.particleScale ?? 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(zone.x, zone.y, width, height);
  ctx.clip();

  for (const p of zone.particles) {
    p.age += elapsed;
    p.x += p.dx * elapsed / width;
    p.y += p.dy * elapsed / height;
    if (p.age >= p.life || p.y < -0.04 || p.y > 1.04) respawn(p, preset.region);

    const wave = p.age * p.blink + p.phase;
    const curve = Math.sin(wave * 0.52) * 6 + Math.sin(wave * 0.28 + p.phase) * 4;
    const drift = p.x + curve / width;
    const position = Math.min(0.98, Math.max(0.02, drift));
    let x = position;
    if (preset.region === "sides" || preset.region === "edge") {
      const band = preset.region === "edge" ? 0.10 : 0.29;
      const distance = 0.018 + position * band;
      x = p.side === -1 ? distance : 1 - distance;
    } else if (preset.region === "portrait") {
      x = p.side === -1 ? position * 0.41 : 1 - position * 0.41;
    }
    const y = p.y * height + Math.cos(wave * 0.56) * 3;
    const fade = Math.min(1, p.age / 2, (p.life - p.age) / 2,
      Math.max(0, Math.min(p.y, 1 - p.y) * 12));
    const pulse = p.kind === "firefly"
      ? 0.07 + 0.93 * Math.pow(Math.max(0, 0.40 + Math.sin(wave) * 0.42 + Math.sin(wave * 0.37) * 0.18), 2)
      : 0.72 + Math.sin(wave * 0.42) * 0.28;
    ctx.globalAlpha = Math.min(1, fade * p.brightness * intensity * pulse);
    const px = zone.x + x * width;
    const py = zone.y + y;
    if (p.kind === "leaf") {
      drawLeaf(ctx, px, py, p.radius * scale, p.phase + Math.sin(wave * 0.43) * 1.4);
    } else {
      const diameter = p.radius * 10 * scale;
      const sprite = sprites.get(p.kind);
      if (sprite) ctx.drawImage(sprite, px - diameter / 2, py - diameter / 2, diameter, diameter);
    }
  }
  ctx.restore();
}

export function renderParticles(host: HTMLElement, canvas: HTMLCanvasElement, config: AmbientConfig) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const sprites = new Map<ParticleKind, HTMLCanvasElement>();
  const elements = host.querySelectorAll<HTMLElement>("[data-ambient-zone]");
  const zones = config.zones.map((preset, index): RenderZone => {
    const count = Math.floor(config.count / config.zones.length) + Number(index < config.count % config.zones.length);
    const particles = Array.from({ length: count }, (_, i) => {
      const kind = preset.particles[i % preset.particles.length]!;
      if (kind !== "leaf" && !sprites.has(kind)) sprites.set(kind, glowSprite(kind));
      const particle: Particle = {
        kind, x: 0, y: 0, dx: 0, dy: 0, side: 0, age: 0, life: 0, radius: 0, phase: 0, blink: 0, brightness: 0,
      };
      respawn(particle, preset.region, true);
      return particle;
    });
    return { element: elements[index]!, preset, particles, x: 0, y: 0, width: 0, height: 0 };
  });

  let width = 0;
  let height = 0;
  let frame = 0;
  let previous = -1;

  function resize() {
    const rect = host.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
    const w = Math.max(1, Math.floor(width * ratio));
    const h = Math.max(1, Math.floor(height * ratio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx!.setTransform(w / Math.max(1, width), 0, 0, h / Math.max(1, height), 0, 0);
    for (const zone of zones) {
      const box = zone.element.getBoundingClientRect();
      zone.x = box.left - rect.left;
      zone.y = box.top - rect.top;
      zone.width = box.width;
      zone.height = box.height;
    }
  }

  function tick(now: number) {
    if (document.hidden) {
      updateVisibility();
      return;
    }
    if (previous < 0 || now - previous >= FRAME_MS - 1) {
      const elapsed = previous < 0 ? 0 : Math.min(0.05, (now - previous) / 1000);
      previous = now;
      ctx!.clearRect(0, 0, width, height);
      for (const zone of zones) drawZone(ctx!, zone, sprites, elapsed, config.intensity);
    }
    frame = requestAnimationFrame(tick);
  }

  function updateVisibility() {
    host.dataset.ambientPaused = String(document.hidden);
    cancelAnimationFrame(frame);
    frame = 0;
    previous = -1;
    if (!document.hidden) frame = requestAnimationFrame(tick);
  }

  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : undefined;
  observer?.observe(host);
  for (const zone of zones) observer?.observe(zone.element);
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", updateVisibility);
  resize();
  updateVisibility();
  return () => {
    cancelAnimationFrame(frame);
    observer?.disconnect();
    window.removeEventListener("resize", resize);
    document.removeEventListener("visibilitychange", updateVisibility);
    canvas.width = canvas.height = 1;
  };
}
