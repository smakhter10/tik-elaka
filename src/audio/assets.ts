const urls = import.meta.glob<string>("../../audio/{music,sfx}/*.mp3", {
  eager: true,
  query: "?url",
  import: "default",
});

// Relative to the supplied audio directory. Gains are applied before the
// user's per-category and master settings.
export const effects = {
  damage: ["Damage impact.mp3", 0.72],
  heal: ["Healing.mp3", 0.95],
  deploy: ["Card deployment.mp3", 0.76],
  attack: ["Attack activation.mp3", 0.66, 0.17],
  protection: ["Protection.mp3", 0.62],
  block: ["damage_blocked.mp3", 0.68],
  buff: ["Attack buff.mp3", 0.60],
  debuff: ["Attack debuff.mp3", 1.05, 0.09],
  ability: ["Ability activation.mp3", 0.62],
  destroy: ["Character destruction.mp3", 0.72],
  move: ["Character movement.mp3", 0.64],
  summon: ["Summoning.mp3", 0.70],
  draw: ["Card draw.mp3", 1.05, 0.13],
  energy: ["Energy gain.mp3", 0.56],
  reveal: ["Location reveal.mp3", 0.65, 0.18],
  turn: ["Turn start.mp3", 0.60],
  click: ["Button click.mp3", 0.62],
  select: ["Card selection.mp3", 0.64, 0.05],
  invalid: ["Invalid action.mp3", 0.58],
  lock: ["Lock turn.mp3", 0.68],
} as const;

export const music = {
  menu: { file: "music_main_menu.mp3", volume: 0.40, loop: { head: 0.14, tail: 0.18 } },
  battle: { file: "music_battlefield.mp3", volume: 0.40, loop: { head: 0.30, tail: 2.05 } },
  victory: { file: "music_victory.mp3", volume: 0.53 },
  defeat: { file: "music_defeat.mp3", volume: 0.48 },
  draw: { file: "music_draw.mp3", volume: 0.48 },
} satisfies Record<string, { file: string; volume: number; loop?: { head: number; tail: number } }>;

export type SoundId = keyof typeof effects;
export type Track = keyof typeof music;
export type MusicScene = { track: Track; key: string };

export function musicLoop(
  buffer: Pick<AudioBuffer, "length" | "sampleRate" | "duration" | "numberOfChannels" | "getChannelData">,
  head: number,
  tail: number,
) {
  const start = Math.round(head * buffer.sampleRate);
  const end = buffer.length - Math.round(tail * buffer.sampleRate);
  const overlap = Math.round(0.65 * buffer.sampleRate);
  if (end - start <= 2 * overlap) return { start: 0, end: buffer.duration };
  // Blend only the loop seam in decoded memory. One source can then loop
  // sample-accurately without gaps, timers, or changes to the supplied MP3.
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < overlap; i++) {
      const tailIndex = end - overlap + i;
      const mix = i / overlap;
      samples[tailIndex] = samples[tailIndex]! * (1 - mix) + samples[start + i]! * mix;
    }
  }
  return { start: (start + overlap) / buffer.sampleRate, end: end / buffer.sampleRate };
}

export async function loadAudio(
  context: AudioContext, path: string, signal: AbortSignal,
): Promise<AudioBuffer | null> {
  try {
    const url = urls[`../../audio/${path}`];
    if (!url) throw new Error("File is missing");
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (signal.aborted) return null;
    return await context.decodeAudioData(bytes);
  } catch (error) {
    if (!signal.aborted) console.warn(`Tin Elaka audio: ${path}`, error);
    return null;
  }
}
