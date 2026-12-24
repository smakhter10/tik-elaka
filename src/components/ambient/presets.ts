type ParticleKind = "firefly" | "shadow" | "leaf" | "ember" | "dust" | "emerald";
type Region = "edge" | "sides" | "portrait" | "upper";

interface Zone {
  tone: "gold" | "violet" | "emerald" | "neutral";
  region: Region;
  particles: readonly ParticleKind[];
  particleScale?: number;
  mist?: "mist" | "dark" | "edge";
  lighting?: "glow" | "rays";
}

interface Preset {
  desktop: { low: number; high: number };
  mobile: { low: number; high: number };
  intensity: number;
  zones: readonly Zone[];
}

type ActiveLevel = "low" | "high";
const presets = {
  menu: {
    desktop: { low: 11, high: 30 }, mobile: { low: 9, high: 17 }, intensity: 1.27,
    zones: [
      { tone: "gold", region: "sides", mist: "mist", lighting: "glow", particleScale: 1.55,
        particles: ["firefly", "firefly", "leaf", "firefly", "firefly", "ember"] },
      { tone: "violet", region: "sides", mist: "dark", particleScale: 1.3, particles: ["shadow", "dust", "shadow"] },
    ],
  },
  factions: {
    desktop: { low: 12, high: 28 }, mobile: { low: 10, high: 18 }, intensity: 1.15,
    zones: [
      { tone: "emerald", region: "portrait", mist: "mist", lighting: "glow",
        particles: ["firefly", "ember", "firefly", "firefly", "leaf", "firefly", "dust"] },
      { tone: "violet", region: "portrait", mist: "dark", lighting: "glow", particles: ["shadow"] },
    ],
  },
  deck: {
    desktop: { low: 6, high: 10 }, mobile: { low: 5, high: 8 }, intensity: 0.58,
    zones: [{ tone: "gold", region: "sides", particles: ["emerald", "dust"] }],
  },
  battle: {
    desktop: { low: 8, high: 14 }, mobile: { low: 6, high: 9 }, intensity: 0.63,
    zones: [{ tone: "emerald", region: "edge", mist: "edge", particles: ["firefly", "dust", "firefly", "emerald"] }],
  },
  loading: {
    desktop: { low: 10, high: 24 }, mobile: { low: 8, high: 15 }, intensity: 0.92,
    zones: [{ tone: "violet", region: "sides", mist: "mist", lighting: "glow", particles: ["ember", "dust", "shadow"] }],
  },
  victory: {
    desktop: { low: 10, high: 26 }, mobile: { low: 9, high: 16 }, intensity: 1.04,
    zones: [{ tone: "gold", region: "upper", lighting: "rays", particles: ["ember", "ember", "dust"] }],
  },
  defeat: {
    desktop: { low: 8, high: 18 }, mobile: { low: 7, high: 12 }, intensity: 0.88,
    zones: [{ tone: "violet", region: "upper", mist: "dark", lighting: "glow", particles: ["shadow"] }],
  },
  draw: {
    desktop: { low: 10, high: 22 }, mobile: { low: 8, high: 14 }, intensity: 0.81,
    zones: [{ tone: "neutral", region: "upper", lighting: "glow", particles: ["emerald", "shadow"] }],
  },
} satisfies Record<string, Preset>;

export type AmbientPreset = keyof typeof presets;

export function ambientConfig(name: AmbientPreset, level: ActiveLevel, mobile: boolean) {
  const preset: Preset = presets[name];
  return {
    zones: preset.zones,
    count: (mobile ? preset.mobile : preset.desktop)[level],
    intensity: preset.intensity * (level === "low" ? 0.77 : 1),
  };
}

export type AmbientConfig = ReturnType<typeof ambientConfig>;
export type { ParticleKind, Zone };
