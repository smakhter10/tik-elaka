import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioManager } from "../../src/audio/AudioManager";
import { effects, music, musicLoop } from "../../src/audio/assets";
import { DEFAULT_AUDIO } from "../../src/services/preferences";

function param(value: number) {
  return { value, cancelAndHoldAtTime: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
}

function gainNode() {
  return { gain: param(1), connect: vi.fn(), disconnect: vi.fn() };
}

function sourceNode() {
  return {
    loop: false, loopStart: 0, loopEnd: 0, playbackRate: param(1), onended: null as null | (() => void),
    start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn(),
  };
}

function fakeContext() {
  const gains: ReturnType<typeof gainNode>[] = [];
  const sources: ReturnType<typeof sourceNode>[] = [];
  const fetchFile = vi.fn(async (_url: string, _init: RequestInit) => new Response(new ArrayBuffer(1)));
  vi.stubGlobal("fetch", fetchFile);
  const context = {
    state: "suspended",
    currentTime: 1,
    destination: {},
    createGain: () => {
      const gain = gainNode();
      gains.push(gain);
      return gain;
    },
    createDynamicsCompressor: () => ({
      threshold: param(0), knee: param(0), ratio: param(0), attack: param(0), release: param(0),
      connect: vi.fn(),
    }),
    decodeAudioData: vi.fn(async () => ({
      duration: 10, length: 100, sampleRate: 10, numberOfChannels: 1,
      getChannelData: () => new Float32Array(100),
    })),
    createBufferSource: () => {
      const source = sourceNode();
      sources.push(source);
      return source;
    },
    resume: vi.fn(async () => { context.state = "running"; }),
    suspend: vi.fn(async () => { context.state = "suspended"; }),
    close: vi.fn(async () => { context.state = "closed"; }),
  };
  const factory = vi.fn(() => context as unknown as AudioContext);
  return { context, gains, sources, factory, fetchFile, audio: new AudioManager(factory) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("MP3 playback lifecycle", () => {
  it("loads one menu loop after a gesture, crossfades to battle and plays each result once", async () => {
    const { audio, factory, fetchFile, sources } = fakeContext();
    audio.setScene({ track: "menu", key: "menu" });
    expect(factory).not.toHaveBeenCalled();
    expect(fetchFile).not.toHaveBeenCalled();
    audio.unlock();
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    expect(factory).toHaveBeenCalledTimes(1);
    expect(fetchFile).toHaveBeenCalledTimes(21);
    expect(sources[0]).toMatchObject({ loop: true, loopStart: 0.8, loopEnd: 9.8 });
    audio.setScene({ track: "menu", key: "menu" });
    audio.unlock();
    expect(sources).toHaveLength(1);
    expect(factory).toHaveBeenCalledTimes(1);

    audio.setScene({ track: "battle", key: "battle:first" });
    expect(sources[0]?.stop).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[1]?.loop).toBe(true);
    expect(sources[0]?.stop).toHaveBeenCalledWith(1.8);

    for (const [index, track] of (["victory", "defeat", "draw"] as const).entries()) {
      const scene = { track, key: `result:${index}` };
      audio.setScene(scene);
      await vi.waitFor(() => expect(sources).toHaveLength(index + 3));
      const result = sources.at(-1)!;
      expect(result.loop).toBe(false);
      result.onended?.();
      audio.setScene(scene);
      audio.unlock();
      expect(sources).toHaveLength(index + 3);
    }
    expect(sources[0]?.disconnect).toHaveBeenCalledTimes(1);
    audio.setScene({ track: "battle", key: "battle:rematch" });
    await vi.waitFor(() => expect(sources).toHaveLength(6));
    expect(sources[5]?.loop).toBe(true);
    audio.dispose();
    expect(sources[5]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("ramps independent buses, stops current effects when muted and resumes on unmute", async () => {
    const { audio, context, gains, sources } = fakeContext();
    audio.setScene({ track: "menu", key: "menu" });
    audio.unlock();
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledTimes(21));
    audio.playUi("select");
    audio.setPreferences({ master: 80, music: 0, effects: 47, muted: false });
    expect(gains[0]?.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0.8, 1.018);
    expect(gains[1]?.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 1.04);
    expect(gains[2]?.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0.47, 1.025);
    audio.setPreferences({ ...DEFAULT_AUDIO, muted: true });
    expect(gains[0]?.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 1.018);
    expect(sources[1]?.stop).toHaveBeenCalledWith(1.02);
    audio.setVisible(false);
    audio.setVisible(true);
    audio.playUi("select");
    expect(sources).toHaveLength(2);
    expect(context.suspend).toHaveBeenCalledTimes(1);
    expect(context.resume).toHaveBeenCalledTimes(1);
    audio.setPreferences(DEFAULT_AUDIO);
    await vi.waitFor(() => expect(sources[2]?.loop).toBe(true));
    audio.dispose();
  });

  it("bounds combat layering without pitch changes, cancels tails on skip and filters Instant", async () => {
    const { audio, context, sources } = fakeContext();
    audio.unlock();
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledTimes(20));
    audio.playCombat(["damage", "damage", "block", "ability"], 2);
    expect(sources).toHaveLength(2);
    expect(sources[0]?.playbackRate.value).toBe(1);
    audio.playCombat(["summon", "heal", "destroy", "buff"], 0.5);
    expect(sources).toHaveLength(6);
    expect(sources.slice(0, 2).every((source) => !source.onended)).toBe(true);
    audio.cancelCombat();
    expect(sources.slice(2).every((source) => source.stop.mock.calls.length === 1)).toBe(true);
    sources.forEach((source) => source.onended?.());
    expect(sources.every((source) => source.disconnect.mock.calls.length === 1)).toBe(true);
    audio.playCombat(["damage", "turn", "deploy"], 0);
    expect(sources).toHaveLength(7);
    audio.dispose();
  });

  it("discards an obsolete music download and reports an unreadable file by name", async () => {
    const { audio, context, fetchFile, sources } = fakeContext();
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    let finishBattle: (response: Response) => void = () => {};
    fetchFile.mockImplementation((url) => {
      if (url.includes("music_battlefield")) return new Promise((resolve) => { finishBattle = resolve; });
      if (url.includes("music_defeat")) return Promise.resolve(new Response(null, { status: 404 }));
      return Promise.resolve(new Response(new ArrayBuffer(1)));
    });
    audio.setScene({ track: "menu", key: "menu" });
    audio.unlock();
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    audio.setScene({ track: "battle", key: "battle:first" });
    const battleRequest = fetchFile.mock.calls.find(([url]) => url.includes("music_battlefield"));
    expect(battleRequest?.[1].signal?.aborted).toBe(false);
    audio.setScene({ track: "defeat", key: "result:first" });
    expect(battleRequest?.[1].signal?.aborted).toBe(true);
    finishBattle(new Response(new ArrayBuffer(1)));
    await vi.waitFor(() => expect(warning).toHaveBeenCalledWith(
      expect.stringContaining("music_defeat.mp3"), expect.any(Error),
    ));
    expect(context.decodeAudioData).toHaveBeenCalledTimes(21);
    expect(sources).toHaveLength(1);
    audio.dispose();
  });

  it("ignores disallowed playback and drops combat cues that precede decoding", async () => {
    const { audio, context, sources } = fakeContext();
    context.resume.mockRejectedValueOnce(new Error("Denied"));
    audio.unlock();
    audio.playCombat(["damage"], 1);
    await Promise.resolve();
    expect(sources).toHaveLength(0);
    audio.unlock();
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledTimes(20));
    expect(sources).toHaveLength(0);
    audio.dispose();
    const unavailable = new AudioManager(() => null);
    expect(() => { unavailable.unlock(); unavailable.playUi("click"); }).not.toThrow();
  });

  it("maps 25 distinct files and blends the end of decoded loop audio toward its restart", () => {
    const files = new Set([
      ...Object.values(effects).map(([file]) => file),
      ...Object.values(music).map(({ file }) => file),
    ]);
    expect(files.size).toBe(25);
    const samples = new Float32Array(1000);
    samples.fill(0.1, 20, 100);
    samples.fill(0.8, 900);
    const loop = musicLoop({
      length: samples.length, numberOfChannels: 1, sampleRate: 100, duration: 10,
      getChannelData: () => samples,
    }, 0.2, 0.1);
    expect(loop).toEqual({ start: 0.85, end: 9.9 });
    expect(Math.abs(samples[989]! - samples[85]!)).toBeLessThan(0.02);
  });
});
