import { DEFAULT_AUDIO, type AudioPreferences } from "../services/preferences";
import { effects, loadAudio, music, musicLoop, type MusicScene, type SoundId, type Track } from "./assets";

const FADE = 0.8;

type Voice = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  group: "music" | "ui" | "combat";
  id: SoundId | Track;
  fading: boolean;
};
type Graph = { context: AudioContext; master: GainNode; music: GainNode; effects: GainNode };

function browserContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Constructor = window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Constructor ? new Constructor() : null;
}

function ramp(parameter: AudioParam, value: number, now: number, duration: number): void {
  if (typeof parameter.cancelAndHoldAtTime === "function") parameter.cancelAndHoldAtTime(now);
  else {
    const current = parameter.value;
    parameter.cancelScheduledValues(now);
    parameter.setValueAtTime(current, now);
  }
  parameter.linearRampToValueAtTime(value, now + duration);
}

export class AudioManager {
  private graph: Graph | null = null;
  private preferences: AudioPreferences = DEFAULT_AUDIO;
  private scene: MusicScene | null = null;
  private musicVoice: Voice | null = null;
  private musicLoad: AbortController | null = null;
  private effectsLoad: AbortController | null = null;
  private lastResult: string | null = null;
  private readonly voices = new Set<Voice>();
  private readonly buffers = new Map<SoundId, AudioBuffer>();
  private readonly effectRequests = new Map<SoundId, Promise<AudioBuffer | null>>();
  private unlocked = false;
  private visible = true;
  private pendingUi: SoundId | null = null;
  private uiRequest = 0;

  constructor(private readonly createContext: () => AudioContext | null = browserContext) {}

  /** Only a trusted gesture may create the browser audio graph. */
  unlock(): void {
    if (!this.visible || this.preferences.muted) return;
    try {
      if (!this.graph) {
        const context = this.createContext();
        if (!context) return;
        const master = context.createGain();
        const music = context.createGain();
        const effects = context.createGain();
        const limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.knee.value = 8;
        limiter.ratio.value = 8;
        limiter.attack.value = 0.004;
        limiter.release.value = 0.13;
        music.connect(master);
        effects.connect(master);
        master.connect(limiter);
        limiter.connect(context.destination);
        master.gain.value = this.preferences.master / 100;
        music.gain.value = this.preferences.music / 100;
        effects.gain.value = this.preferences.effects / 100;
        this.graph = { context, master, music, effects };
      }
      this.resume();
    } catch {
      // Audio availability must never affect the application.
    }
  }

  private resume(): void {
    const graph = this.graph;
    if (!graph || !this.visible || this.preferences.muted) return;
    const ready = () => {
      if (this.graph !== graph || graph.context.state !== "running" ||
          !this.visible || this.preferences.muted) return;
      this.unlocked = true;
      const pending = this.pendingUi;
      this.pendingUi = null;
      this.syncMusic();
      this.preloadEffects(graph);
      if (pending) this.playUi(pending);
    };
    if (graph.context.state === "running") ready();
    else void graph.context.resume().then(ready).catch(() => {
      if (this.graph === graph) this.pendingUi = null;
    });
  }

  setPreferences(preferences: AudioPreferences): void {
    const wasMuted = this.preferences.muted;
    this.preferences = preferences;
    const graph = this.graph;
    if (graph) {
      const now = graph.context.currentTime;
      ramp(graph.master.gain, preferences.muted ? 0 : preferences.master / 100, now, 0.018);
      ramp(graph.music.gain, preferences.music / 100, now, 0.04);
      ramp(graph.effects.gain, preferences.effects / 100, now, 0.025);
    }
    if (preferences.muted && !wasMuted) {
      this.pendingUi = null;
      this.uiRequest++;
      this.cancelMusicLoad();
      for (const voice of this.voices) this.fade(voice, 0.02);
      this.musicVoice = null;
      this.consumeSilentResult();
    } else if (wasMuted && !preferences.muted && this.unlocked) {
      this.resume();
    }
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!visible) {
      this.pendingUi = null;
      this.uiRequest++;
      this.cancelMusicLoad();
      for (const voice of this.voices) this.stop(voice);
      this.musicVoice = null;
      this.consumeSilentResult();
      if (this.graph?.context.state === "running") void this.graph.context.suspend().catch(() => undefined);
    } else if (this.unlocked) {
      this.resume();
    }
  }

  setScene(scene: MusicScene | null): void {
    if (this.scene?.key === scene?.key) return;
    this.scene = scene;
    this.cancelMusicLoad();
    if (!scene || (this.musicVoice && !this.musicVoice.source.loop)) this.fadeMusic();
    if (this.preferences.muted || !this.visible) this.consumeSilentResult();
    this.syncMusic();
  }

  playUi(id: SoundId): void {
    const graph = this.graph;
    if (!graph || this.preferences.muted || !this.visible) return;
    if (graph.context.state !== "running") {
      // At most the latest feedback sound from the unlocking gesture is retained.
      this.pendingUi = id;
      return;
    }
    const request = ++this.uiRequest;
    const buffer = this.buffers.get(id);
    if (buffer) {
      this.playEffect(id, buffer, "ui", 2);
      return;
    }
    // The unlocking gesture can arrive before its MP3 is decoded. Only
    // backfill the latest UI cue, while its feedback is still relevant.
    const time = graph.context.currentTime;
    this.preloadEffects(graph);
    void this.effectRequests.get(id)?.then((loaded) => {
      if (loaded && this.graph === graph && this.uiRequest === request &&
          graph.context.currentTime - time < 0.35) {
        this.playEffect(id, loaded, "ui", 2);
      }
    });
  }

  playCombat(ids: readonly SoundId[], speed: number): void {
    const limit = speed === 0 ? 1 : speed > 1 ? 2 : speed < 1 ? 4 : 3;
    const cues = speed === 0 ? ids.filter((id) => id === "turn") : ids;
    for (const id of [...new Set(cues)].slice(0, limit)) {
      const buffer = this.buffers.get(id);
      // Combat cues only belong to the frame that requested them.
      if (buffer) this.playEffect(id, buffer, "combat", limit);
    }
  }

  cancelCombat(): void {
    for (const voice of this.voices) {
      if (voice.group === "combat") this.fade(voice, 0.022);
    }
  }

  dispose(): void {
    const graph = this.graph;
    this.graph = null;
    this.cancelMusicLoad();
    this.effectsLoad?.abort();
    this.effectsLoad = null;
    for (const voice of this.voices) this.stop(voice);
    this.buffers.clear();
    this.effectRequests.clear();
    this.musicVoice = null;
    this.scene = null;
    this.lastResult = null;
    this.pendingUi = null;
    this.uiRequest++;
    this.unlocked = false;
    this.visible = true;
    if (graph && graph.context.state !== "closed") void graph.context.close().catch(() => undefined);
  }

  private consumeSilentResult(): void {
    if (this.scene && !("loop" in music[this.scene.track])) this.lastResult = this.scene.key;
  }

  private syncMusic(): void {
    const scene = this.scene;
    const graph = this.graph;
    if (!scene || !graph || this.musicLoad || this.preferences.muted || !this.visible ||
        graph.context.state !== "running" || this.lastResult === scene.key ||
        this.musicVoice?.id === scene.track) return;
    const track = music[scene.track];
    const request = new AbortController();
    this.musicLoad = request;
    // Keep the current loop audible while the next track loads.
    void loadAudio(graph.context, `music/${track.file}`, request.signal).then((buffer) => {
      if (this.musicLoad !== request) return;
      this.musicLoad = null;
      if (!buffer) {
        this.fadeMusic();
        return;
      }
      const loop = "loop" in track ? musicLoop(buffer, track.loop.head, track.loop.tail) : null;
      const voice = this.createVoice(scene.track, buffer, "music");
      if (!voice) return;
      for (const old of this.voices) {
        if (old.group === "music" && old.fading) this.stop(old);
      }
      if (loop) {
        voice.source.loop = true;
        voice.source.loopStart = loop.start;
        voice.source.loopEnd = loop.end;
      }
      const now = graph.context.currentTime;
      voice.gain.gain.setValueAtTime(0, now);
      voice.gain.gain.linearRampToValueAtTime(track.volume, now + FADE);
      try {
        voice.source.start(now);
        this.fadeMusic();
        this.musicVoice = voice;
        if (!loop) this.lastResult = scene.key;
      } catch {
        this.release(voice);
      }
    });
  }

  private preloadEffects(graph: Graph): void {
    if (this.effectsLoad) return;
    const load = new AbortController();
    this.effectsLoad = load;
    for (const id of Object.keys(effects) as SoundId[]) {
      const request = loadAudio(graph.context, `sfx/${effects[id][0]}`, load.signal).then((buffer) => {
        if (buffer && this.effectsLoad === load) this.buffers.set(id, buffer);
        return buffer;
      });
      this.effectRequests.set(id, request);
    }
  }

  private playEffect(id: SoundId, buffer: AudioBuffer, group: "ui" | "combat", limit: number): void {
    if (!this.graph || this.preferences.effects === 0 || this.preferences.master === 0) return;
    const voice = this.createVoice(id, buffer, group);
    if (!voice) return;
    const previous = [...this.voices].filter((old) => old !== voice && old.group === group);
    for (const old of previous.slice(0, Math.max(0, previous.length - limit + 1))) this.stop(old);
    const [, volume, offset = 0] = effects[id];
    voice.gain.gain.value = volume;
    try { voice.source.start(0, Math.min(offset, buffer.duration / 2)); }
    catch { this.release(voice); }
  }

  private createVoice(id: Voice["id"], buffer: AudioBuffer, group: Voice["group"]): Voice | null {
    const graph = this.graph;
    if (!graph || graph.context.state !== "running" || !this.visible || this.preferences.muted) return null;
    try {
      const source = graph.context.createBufferSource();
      const gain = graph.context.createGain();
      source.buffer = buffer;
      source.connect(gain);
      gain.connect(group === "music" ? graph.music : graph.effects);
      const voice: Voice = { source, gain, group, id, fading: false };
      source.onended = () => this.release(voice);
      this.voices.add(voice);
      return voice;
    } catch {
      return null;
    }
  }

  private cancelMusicLoad(): void {
    this.musicLoad?.abort();
    this.musicLoad = null;
  }

  private fadeMusic(): void {
    if (this.musicVoice) this.fade(this.musicVoice, FADE);
    this.musicVoice = null;
  }

  private fade(voice: Voice, seconds: number): void {
    const context = this.graph?.context;
    if (!context || context.state !== "running") {
      this.stop(voice);
      return;
    }
    try {
      voice.fading = true;
      ramp(voice.gain.gain, 0, context.currentTime, seconds);
      voice.source.stop(context.currentTime + seconds);
    } catch {
      this.release(voice);
    }
  }

  private stop(voice: Voice): void {
    try { voice.source.stop(); } catch { /* Source already ended. */ }
    this.release(voice);
  }

  private release(voice: Voice): void {
    this.voices.delete(voice);
    if (this.musicVoice === voice) this.musicVoice = null;
    voice.source.onended = null;
    voice.source.disconnect();
    voice.gain.disconnect();
  }
}

export const gameAudio = new AudioManager();
