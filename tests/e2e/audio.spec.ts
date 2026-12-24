import { expect, test, type Page } from "@playwright/test";
import { inspectForDeployment } from "./inspectHand";

interface VoiceTrace { asset: string; loop: boolean; loopStart: number; loopEnd: number; stops: number; ended: boolean }
interface AudioTrace { contexts: number; decoded: string[]; voices: VoiceTrace[] }

async function observeNativeAudio(page: Page) {
  await page.addInitScript(() => {
    const trace: AudioTrace = { contexts: 0, decoded: [], voices: [] };
    Object.defineProperty(window, "__audioTrace", { value: trace });
    const downloads = new WeakMap<ArrayBuffer, string>();
    const buffers = new WeakMap<AudioBuffer, string>();
    const fetchFile = window.fetch;
    window.fetch = async (...args) => {
      const response = await fetchFile(...args);
      const asset = decodeURIComponent(new URL(response.url).pathname.split("/").at(-1)!);
      if (asset.endsWith(".mp3")) {
        const read = response.arrayBuffer.bind(response);
        response.arrayBuffer = async () => {
          const bytes = await read();
          downloads.set(bytes, asset);
          return bytes;
        };
      }
      return response;
    };
    const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext {
      constructor() { super(); trace.contexts++; }
      async decodeAudioData(data: ArrayBuffer) {
        const asset = downloads.get(data);
        const buffer = await super.decodeAudioData(data);
        if (asset) {
          trace.decoded.push(asset);
          buffers.set(buffer, asset);
        }
        return buffer;
      }
      createDynamicsCompressor() {
        const limiter = super.createDynamicsCompressor();
        const analyser = this.createAnalyser();
        limiter.connect(analyser);
        Object.defineProperty(window, "__audioLevel", { configurable: true, value: () => {
          const samples = new Float32Array(analyser.fftSize);
          analyser.getFloatTimeDomainData(samples);
          return samples.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
        } });
        return limiter;
      }
    };
    const voiceRecords = new WeakMap<AudioBufferSourceNode, VoiceTrace>();
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      const voice = {
        asset: this.buffer ? buffers.get(this.buffer) ?? "" : "",
        loop: this.loop, loopStart: this.loopStart, loopEnd: this.loopEnd, stops: 0, ended: false,
      };
      this.addEventListener("ended", () => { voice.ended = true; }, { once: true });
      trace.voices.push(voice);
      voiceRecords.set(this, voice);
      return Reflect.apply(start, this, args);
    };
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function (...args: Parameters<typeof stop>) {
      const voice = voiceRecords.get(this);
      if (voice) voice.stops++;
      return Reflect.apply(stop, this, args);
    };
  });
}

function trace(page: Page) {
  return page.evaluate(() => (window as Window & { __audioTrace?: AudioTrace }).__audioTrace!);
}

function fromAsset(voices: VoiceTrace[], name: string) {
  return voices.filter((voice) => voice.asset.startsWith(name));
}

async function startDuel(page: Page) {
  await page.getByTestId("play").click();
  await page.getByTestId("choose-deck").click();
  await page.getByTestId("start-match").click();
  await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
}

async function queueDuel(page: Page) {
  await inspectForDeployment(page, page.locator('[data-testid^="hand-card-"][data-definition-id="TE-027"]'));
  await page.getByTestId("deploy-lane-0").click();
}

test.describe("Phase 8 native audio", () => {
  test.use({ reducedMotion: "no-preference" });

  test("unlocks once, keeps the menu loop, persists controls, and transitions through battle and result", async ({ page }) => {
    await observeNativeAudio(page);
    await page.goto("/?rules=v2&seed=2");
    expect((await trace(page)).contexts).toBe(0);
    await page.getByTestId("open-deck-builder").click();
    await expect.poll(async () => new Set((await trace(page)).decoded).size).toBe(21);
    const menu = (await trace(page)).voices.find((voice) => voice.asset.startsWith("music_main_menu"));
    expect(menu).toMatchObject({ loop: true });
    expect(menu?.loopStart).toBeGreaterThan(0);
    expect(menu?.loopEnd).toBeGreaterThan(80);
    await expect.poll(() => page.evaluate(() => (window as Window & { __audioLevel?: () => number }).__audioLevel?.() ?? 0)).toBeGreaterThan(0.001);
    await page.getByRole("button", { name: "Main Menu", exact: true }).click();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    expect(fromAsset((await trace(page)).voices, "music_main_menu")).toHaveLength(1);
    const master = page.getByRole("slider", { name: "Master volume" });
    const trackVolume = page.getByRole("slider", { name: "Music volume" });
    const effects = page.getByRole("slider", { name: "Sound effects volume" });
    await expect(master).toHaveValue("70");
    await master.focus();
    await page.keyboard.press("ArrowDown");
    await trackVolume.focus();
    await page.keyboard.press("ArrowUp");
    await effects.focus();
    await page.keyboard.press("ArrowDown");
    await page.getByLabel("Mute audio").check();
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_main_menu")[0]?.stops).toBeGreaterThan(0);
    await page.reload();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(master).toHaveValue("69");
    await expect(trackVolume).toHaveValue("36");
    await expect(effects).toHaveValue("64");
    expect((await trace(page)).contexts).toBe(0);
    await page.getByLabel("Mute audio").uncheck();
    await expect.poll(async () => (await trace(page)).contexts).toBe(1);
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_main_menu").length).toBe(1);

    await page.getByRole("button", { name: "Main Menu", exact: true }).click();
    await startDuel(page);
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_battlefield")[0]?.loop).toBe(true);
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_main_menu")[0]?.ended).toBe(true);
    await page.getByTestId("concede").click();
    await page.getByTestId("confirm-concede").click();
    const announcement = page.getByTestId("battle-conclusion");
    await expect(announcement.getByRole("heading", { name: "Defeat" })).toBeVisible();
    await expect(announcement).toContainText("You conceded the match.");
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_defeat").length).toBe(1);
    await expect(page.getByTestId("results-headline")).toHaveText("Defeat");
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_defeat")[0]?.loop).toBe(false);
    expect(fromAsset((await trace(page)).voices, "music_defeat")).toHaveLength(1);
    expect(fromAsset((await trace(page)).voices, "music_battlefield")[0]?.stops).toBeGreaterThan(0);

    await page.getByTestId("rematch").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_battlefield").length).toBe(2);
    expect(fromAsset((await trace(page)).voices, "music_defeat")).toHaveLength(1);
    expect((await trace(page)).contexts).toBe(1);
    await page.getByTestId("concede").click();
    await page.getByTestId("confirm-concede").click();
    await page.getByTestId("results-home").click();
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_main_menu").at(-1)?.ended).toBe(false);
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_battlefield").at(-1)?.ended).toBe(true);
  });

  test("syncs one damage cue to simultaneous impacts, cancels skipped cues, and suppresses Instant combat sounds", async ({ page }) => {
    await observeNativeAudio(page);
    await page.goto("/?rules=v2&seed=2");
    await startDuel(page);
    await expect.poll(async () => (await trace(page)).decoded.some((asset) => asset.startsWith("Damage impact"))).toBe(true);
    await page.getByTestId("battle-settings").click();
    await page.getByLabel("Cinematic Ability Reveals").uncheck();
    await page.getByLabel("Combat playback").selectOption("slow");
    await page.getByRole("button", { name: "Close settings" }).click();
    const before = (await trace(page)).voices.length;
    await queueDuel(page);
    expect(fromAsset((await trace(page)).voices.slice(before), "Card selection")).toHaveLength(1);
    await page.getByTestId("lock-turn").click();
    await expect(page.getByLabel("Basic attack pools")).toContainText("Guardian");
    expect(fromAsset((await trace(page)).voices.slice(before), "Damage impact")).toHaveLength(0);
    await expect(page.getByTestId("sprite-effect-damage-impact").first()).toBeVisible();
    expect(fromAsset((await trace(page)).voices.slice(before), "Damage impact")).toHaveLength(1);
    await page.getByTestId("skip-resolution").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("2 / 6");
    await expect.poll(async () => fromAsset((await trace(page)).voices.slice(before), "Damage impact")[0]?.ended).toBe(true);
    expect(fromAsset((await trace(page)).voices.slice(before), "Damage impact")).toHaveLength(1);
    const scores = await page.locator('[data-testid^="lane-score-"]').allTextContents();

    await page.reload();
    await startDuel(page);
    await page.getByTestId("battle-settings").click();
    await page.getByLabel("Combat playback").selectOption("instant");
    await page.getByRole("button", { name: "Close settings" }).click();
    const fresh = (await trace(page)).voices.length;
    await queueDuel(page);
    await page.getByTestId("lock-turn").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("2 / 6");
    await expect(page.getByTestId("sprite-effect-damage-impact")).toHaveCount(0);
    expect(fromAsset((await trace(page)).voices.slice(fresh), "Damage impact")).toHaveLength(0);
    expect(await page.locator('[data-testid^="lane-score-"]').allTextContents()).toEqual(scores);
  });
});

test.describe("Phase 8 touch audio", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a tap unlocks a single context and battle volume controls remain usable on mobile", async ({ page }) => {
    await observeNativeAudio(page);
    await page.goto("/?rules=v2&seed=2");
    expect((await trace(page)).contexts).toBe(0);
    await page.getByTestId("play").tap();
    await expect.poll(async () => fromAsset((await trace(page)).voices, "music_main_menu").length).toBe(1);
    await page.getByTestId("choose-deck").tap();
    await page.getByTestId("start-match").tap();
    await page.getByTestId("battle-settings").tap();
    await expect(page.getByRole("slider", { name: "Master volume" })).toBeVisible();
    await page.getByLabel("Mute audio").tap();
    await expect(page.getByLabel("Mute audio")).toBeChecked();
    expect((await trace(page)).contexts).toBe(1);
  });
});

const resultMatches = [
  {
    seed: 2,
    result: "Victory",
    plays: [[1, "TE-027", 0], [2, "TE-048", 0], [3, "TE-017", 1], [4, "TE-040", 0],
      [5, "TE-052", 1], [5, "TE-054", 0], [6, "TE-031", 0], [6, "TE-032", 2]],
  },
  {
    seed: 5,
    result: "Draw",
    plays: [[1, "TE-048", 0], [2, "TE-039", 1], [3, "TE-032", 0], [4, "TE-040", 1],
      [5, "TE-052", 1], [5, "TE-054", 1], [6, "TE-001", 1], [6, "TE-027", 2]],
  },
] as const;

for (const { seed, result, plays } of resultMatches) {
  test(`plays the supplied ${result} track once at the match result`, async ({ page }) => {
    await observeNativeAudio(page);
    await page.goto(`/?rules=v2&seed=${seed}`);
    await startDuel(page);
    for (let turn = 1; turn <= 6; turn++) {
      await expect(page.getByTestId("turn-indicator")).toHaveText(`${turn} / 6`);
      for (const [, card, lane] of plays.filter(([at]) => at === turn)) {
        await inspectForDeployment(page, page.locator(`[data-testid^="hand-card-"][data-definition-id="${card}"]`));
        await page.getByTestId(`deploy-lane-${lane}`).click();
      }
      await page.getByTestId("lock-turn").click();
    }
    const announcement = page.getByTestId("battle-conclusion");
    await expect(announcement.getByRole("heading", { name: result })).toBeVisible();
    await expect(page.getByTestId("results-headline")).toHaveText(result);
    await expect(page.locator(".te-result-reveal")).toBeAttached();
    const asset = `music_${result.toLowerCase()}`;
    await expect.poll(async () => fromAsset((await trace(page)).voices, asset)[0]?.ended, {
      timeout: 15_000,
    }).toBe(true);
    expect(fromAsset((await trace(page)).voices, asset)).toEqual([expect.objectContaining({ loop: false, stops: 0 })]);
  });
}
