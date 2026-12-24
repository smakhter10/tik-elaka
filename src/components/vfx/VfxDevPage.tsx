/**
 * DEV-ONLY VFX test page ("VFX Lab").
 *
 * Built as its own entry (vfx-preview.html) and never imported by the
 * production app. It exercises the reusable sprite effect system
 * (SpriteEffect / CardEffectsOverlay / CardFeedback) against the original
 * CharacterCard component and the Between the Realms battlefield background,
 * using isolated mock health state — the match engine and store are not
 * touched. Effects are NOT integrated into gameplay until visual sign-off.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { CharacterCard } from "../cards";
import {
  SHOWCASE_CHARACTERS,
  type ShowcaseCharacter,
} from "../cards/showcaseData";
import { BattlefieldBackground } from "../battlefield/BattlefieldBackground";
import { CardEffectsOverlay, type VfxPlayback } from "./CardEffectsOverlay";
import { CardFeedback, type CardFeedbackItem } from "./CardFeedback";
import type { VfxEffectId } from "../../data/vfx";
import "./vfx-dev.css";

/** The four test cards required by the brief. */
const TEST_UIDS = [
  "bonbibi",
  "chhayaraj",
  "tahsaan-guardian",
  "tahsaan-shadow",
] as const;

const TEST_ROSTER: ShowcaseCharacter[] = SHOWCASE_CHARACTERS.filter((card) =>
  (TEST_UIDS as readonly string[]).includes(card.uid),
);

/** Card widths representing mobile / battlefield / hand / inspection sizes. */
const RESPONSIVE_WIDTHS = [80, 120, 160, 280] as const;
const STAGE_WIDTH = 200;

/** Instance keys: the main stage card plus one per responsive size. */
const INSTANCE_KEYS = ["main", ...RESPONSIVE_WIDTHS.map((w) => `w${w}`)] as const;
type InstanceKey = (typeof INSTANCE_KEYS)[number];

interface DevSettings {
  /** Effect width as a fraction of card width (75%–200%). */
  sizeScale: number;
  /** Playback speed multiplier (0.5x–2x). */
  speed: number;
  offsetX: number;
  offsetY: number;
  shake: boolean;
  floats: boolean;
  glow: boolean;
}

type DevPlayback = VfxPlayback & { uid: string; instance: InstanceKey };
type DevFloat = CardFeedbackItem & { uid: string; instance: InstanceKey };

interface VfxTestCardProps {
  character: ShowcaseCharacter;
  widthPx: number;
  hp: number;
  selected: boolean;
  playbacks: readonly DevPlayback[];
  floats: readonly DevFloat[];
  settings: DevSettings;
  onSelect: () => void;
  onPlaybackDone: (id: string) => void;
  onFloatDone: (id: string) => void;
  label: string;
  labelSelected: boolean;
  testId: string;
}

function VfxTestCard({
  character,
  widthPx,
  hp,
  selected,
  playbacks,
  floats,
  settings,
  onSelect,
  onPlaybackDone,
  onFloatDone,
  label,
  labelSelected,
  testId,
}: VfxTestCardProps) {
  return (
    <div className="vfx-dev__slot" style={{ width: widthPx }}>
      <CardFeedback
        items={floats}
        shakeEnabled={settings.shake}
        floatsEnabled={settings.floats}
        glowEnabled={settings.glow}
        onExpired={onFloatDone}
        testId={`${testId}-feedback`}
      >
        <CharacterCard
          id={character.id}
          name={character.name}
          faction={character.faction}
          artworkUrl={character.artworkUrl}
          energy={character.energy}
          attack={character.attack}
          hp={hp}
          maxHp={character.maxHp}
          abilityName={character.abilityName}
          abilityDescription={character.abilityDescription}
          selected={selected}
          onSelect={onSelect}
          testId={testId}
        />
        <CardEffectsOverlay
          playbacks={playbacks}
          sizeScale={settings.sizeScale}
          speed={settings.speed}
          offset={{ x: settings.offsetX, y: settings.offsetY }}
          onComplete={onPlaybackDone}
        />
      </CardFeedback>
      <span
        className={
          labelSelected
            ? "vfx-dev__slot-label vfx-dev__slot-label--selected"
            : "vfx-dev__slot-label"
        }
      >
        {label}
      </span>
    </div>
  );
}

export function VfxDevPage() {
  const [selectedUid, setSelectedUid] = useState<string>("bonbibi");
  const [hpMap, setHpMap] = useState<Record<string, number>>(() =>
    Object.fromEntries(TEST_ROSTER.map((card) => [card.uid, card.maxHp])),
  );
  const [playbacks, setPlaybacks] = useState<DevPlayback[]>([]);
  const [floats, setFloats] = useState<DevFloat[]>([]);
  const [settings, setSettings] = useState<DevSettings>({
    sizeScale: 1.4,
    speed: 1,
    offsetX: 0,
    offsetY: 0,
    shake: true,
    floats: true,
    glow: true,
  });
  const counterRef = useRef(0);

  const selected = useMemo(
    () => TEST_ROSTER.find((card) => card.uid === selectedUid) ?? TEST_ROSTER[0],
    [selectedUid],
  );

  const removePlayback = useCallback((id: string) => {
    setPlaybacks((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const removeFloat = useCallback((id: string) => {
    setFloats((prev) => prev.filter((item) => item.id !== id));
  }, []);

  /** Queue sprite + float feedback for every instance of the given cards. */
  const triggerEffects = useCallback(
    (uid: string, effects: Array<{ kind: "damage" | "heal"; amount: number }>) => {
      const base = `${uid}-${++counterRef.current}`;
      const newPlaybacks: DevPlayback[] = [];
      const newFloats: DevFloat[] = [];
      effects.forEach((effect, index) => {
        const effectId: VfxEffectId =
          effect.kind === "damage" ? "damage-impact" : "healing";
        for (const instance of INSTANCE_KEYS) {
          newPlaybacks.push({
            id: `${base}-${index}-${instance}`,
            uid,
            instance,
            effectId,
            kind: effect.kind,
            amount: effect.amount,
          });
          newFloats.push({
            id: `${base}-${index}f-${instance}`,
            uid,
            instance,
            kind: effect.kind,
            amount: effect.amount,
          });
        }
      });
      setPlaybacks((prev) => [...prev, ...newPlaybacks]);
      setFloats((prev) => [...prev, ...newFloats]);
    },
    [],
  );

  const applyDamage = useCallback(
    (amount: number) => {
      setHpMap((prev) => ({
        ...prev,
        [selected.uid]: Math.max(0, prev[selected.uid] - amount),
      }));
      triggerEffects(selected.uid, [{ kind: "damage", amount }]);
    },
    [selected.uid, triggerEffects],
  );

  const applyHeal = useCallback(
    (amount: number) => {
      setHpMap((prev) => ({
        ...prev,
        [selected.uid]: Math.min(selected.maxHp, prev[selected.uid] + amount),
      }));
      triggerEffects(selected.uid, [{ kind: "heal", amount }]);
    },
    [selected.uid, selected.maxHp, triggerEffects],
  );

  const resetHealth = useCallback(() => {
    setHpMap((prev) => ({ ...prev, [selected.uid]: selected.maxHp }));
  }, [selected.uid, selected.maxHp]);

  /** Damage −5 and Healing +3 at the same time (net −2 HP). */
  const applySimultaneous = useCallback(() => {
    setHpMap((prev) => ({
      ...prev,
      [selected.uid]: Math.min(
        selected.maxHp,
        Math.max(0, prev[selected.uid] - 5) + 3,
      ),
    }));
    triggerEffects(selected.uid, [
      { kind: "damage", amount: 5 },
      { kind: "heal", amount: 3 },
    ]);
  }, [selected.uid, selected.maxHp, triggerEffects]);

  const setSetting = <K extends keyof DevSettings>(
    key: K,
    value: DevSettings[K],
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const instancesOf = (uid: string, instance: InstanceKey) => ({
    playbacks: playbacks.filter(
      (item) => item.uid === uid && item.instance === instance,
    ),
    floats: floats.filter((item) => item.uid === uid && item.instance === instance),
  });

  return (
    <div className="vfx-dev" data-testid="vfx-dev-page">
      <BattlefieldBackground />
      <div className="vfx-dev__content">
        <header className="vfx-dev__head">
          <h1 className="vfx-dev__title">VFX Lab</h1>
          <span className="vfx-dev__badge">Dev only</span>
          <p className="vfx-dev__note">
            Sprite effect test page for the reusable gameplay VFX system. Mock
            health only — the match engine is not connected. Click a card to
            select the effect target.
          </p>
        </header>

        <section className="vfx-dev__panel" aria-label="Effect controls">
          <h2 className="vfx-dev__panel-title">Trigger effects</h2>
          <p className="vfx-dev__target-line">
            Target: <strong>{selected.name}</strong> ({selected.faction === "GUARDIAN" ? "Guardian" : "Shadow"}) ·
            mock HP <strong>{hpMap[selected.uid]}</strong>/{selected.maxHp}
          </p>
          <div className="vfx-dev__buttons">
            <button type="button" className="vfx-dev__btn vfx-dev__btn--damage" data-testid="vfx-dmg-1" onClick={() => applyDamage(1)}>
              Damage −1
            </button>
            <button type="button" className="vfx-dev__btn vfx-dev__btn--damage" data-testid="vfx-dmg-3" onClick={() => applyDamage(3)}>
              Damage −3
            </button>
            <button type="button" className="vfx-dev__btn vfx-dev__btn--damage" data-testid="vfx-dmg-5" onClick={() => applyDamage(5)}>
              Damage −5
            </button>
            <button type="button" className="vfx-dev__btn vfx-dev__btn--heal" data-testid="vfx-heal-1" onClick={() => applyHeal(1)}>
              Heal +1
            </button>
            <button type="button" className="vfx-dev__btn vfx-dev__btn--heal" data-testid="vfx-heal-3" onClick={() => applyHeal(3)}>
              Heal +3
            </button>
            <button type="button" className="vfx-dev__btn vfx-dev__btn--heal" data-testid="vfx-heal-5" onClick={() => applyHeal(5)}>
              Heal +5
            </button>
            <button type="button" className="vfx-dev__btn vfx-dev__btn--reset" data-testid="vfx-reset" onClick={resetHealth}>
              Reset Health
            </button>
            <button type="button" className="vfx-dev__btn vfx-dev__btn--both" data-testid="vfx-simultaneous" onClick={applySimultaneous}>
              Damage + Healing Simultaneously
            </button>
          </div>
        </section>

        <section className="vfx-dev__panel" aria-label="VFX tuning">
          <h2 className="vfx-dev__panel-title">Tuning</h2>
          <div className="vfx-dev__sliders">
            <label className="vfx-dev__slider">
              <span className="vfx-dev__slider-label">
                VFX size
                <span className="vfx-dev__slider-value">{Math.round(settings.sizeScale * 100)}%</span>
              </span>
              <input
                type="range"
                min={75}
                max={200}
                step={5}
                value={Math.round(settings.sizeScale * 100)}
                data-testid="vfx-size-slider"
                onChange={(event) => setSetting("sizeScale", Number(event.target.value) / 100)}
              />
            </label>
            <label className="vfx-dev__slider">
              <span className="vfx-dev__slider-label">
                Playback speed
                <span className="vfx-dev__slider-value">{settings.speed.toFixed(1)}×</span>
              </span>
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={settings.speed}
                data-testid="vfx-speed-slider"
                onChange={(event) => setSetting("speed", Number(event.target.value))}
              />
            </label>
            <label className="vfx-dev__slider">
              <span className="vfx-dev__slider-label">
                Horizontal offset
                <span className="vfx-dev__slider-value">{settings.offsetX}px</span>
              </span>
              <input
                type="range"
                min={-100}
                max={100}
                step={1}
                value={settings.offsetX}
                data-testid="vfx-offset-x"
                onChange={(event) => setSetting("offsetX", Number(event.target.value))}
              />
            </label>
            <label className="vfx-dev__slider">
              <span className="vfx-dev__slider-label">
                Vertical offset
                <span className="vfx-dev__slider-value">{settings.offsetY}px</span>
              </span>
              <input
                type="range"
                min={-100}
                max={100}
                step={1}
                value={settings.offsetY}
                data-testid="vfx-offset-y"
                onChange={(event) => setSetting("offsetY", Number(event.target.value))}
              />
            </label>
          </div>
          <div className="vfx-dev__toggles">
            <label className="vfx-dev__toggle">
              <input
                type="checkbox"
                checked={settings.shake}
                data-testid="vfx-toggle-shake"
                onChange={(event) => setSetting("shake", event.target.checked)}
              />
              Card shake
            </label>
            <label className="vfx-dev__toggle">
              <input
                type="checkbox"
                checked={settings.floats}
                data-testid="vfx-toggle-floats"
                onChange={(event) => setSetting("floats", event.target.checked)}
              />
              Floating numbers
            </label>
            <label className="vfx-dev__toggle">
              <input
                type="checkbox"
                checked={settings.glow}
                data-testid="vfx-toggle-glow"
                onChange={(event) => setSetting("glow", event.target.checked)}
              />
              Card glow
            </label>
          </div>
        </section>

        <section className="vfx-dev__stage" aria-label="Effect stage">
          <div className="vfx-dev__stage-inner">
            {TEST_ROSTER.map((card) => {
              const { playbacks: cardPlaybacks, floats: cardFloats } = instancesOf(
                card.uid,
                "main",
              );
              return (
                <VfxTestCard
                  key={card.uid}
                  character={card}
                  widthPx={STAGE_WIDTH}
                  hp={hpMap[card.uid]}
                  selected={card.uid === selectedUid}
                  playbacks={cardPlaybacks}
                  floats={cardFloats}
                  settings={settings}
                  onSelect={() => setSelectedUid(card.uid)}
                  onPlaybackDone={removePlayback}
                  onFloatDone={removeFloat}
                  label={`${card.name} · ${card.faction === "GUARDIAN" ? "Guardian" : "Shadow"}`}
                  labelSelected={card.uid === selectedUid}
                  testId={`vfx-target-main-${card.uid}`}
                />
              );
            })}
          </div>
        </section>

        <section className="vfx-dev__panel" aria-label="Responsive preview">
          <h2 className="vfx-dev__panel-title">
            Responsive preview — {selected.name} at card widths
          </h2>
          <div className="vfx-dev__sizes">
            {RESPONSIVE_WIDTHS.map((width) => {
              const instance = `w${width}` as InstanceKey;
              const { playbacks: cardPlaybacks, floats: cardFloats } = instancesOf(
                selected.uid,
                instance,
              );
              return (
                <VfxTestCard
                  key={instance}
                  character={selected}
                  widthPx={width}
                  hp={hpMap[selected.uid]}
                  selected={false}
                  playbacks={cardPlaybacks}
                  floats={cardFloats}
                  settings={settings}
                  onSelect={() => setSelectedUid(selected.uid)}
                  onPlaybackDone={removePlayback}
                  onFloatDone={removeFloat}
                  label={`${width}px`}
                  labelSelected={false}
                  testId={`vfx-target-${instance}`}
                />
              );
            })}
          </div>
        </section>

        <p className="vfx-dev__footer">
          Sprite sheets: damage-impact (4×4 @ 256px, 25ms/frame, 400ms) and
          healing (4×4 @ 256px, 50ms/frame, 800ms), played once from frame
          zero. Effects scale with the card (default 140% of card width) and
          respect prefers-reduced-motion. This page is development tooling
          only; gameplay integration is pending visual approval.
        </p>
      </div>
    </div>
  );
}