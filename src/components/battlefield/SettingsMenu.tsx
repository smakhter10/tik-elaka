import { AudioControls, AudioMuteControl } from "../AudioControls";
import { PLAYBACK_SPEEDS, type PlaybackSpeed } from "../../services/preferences";
import { useEffect, useRef, type ReactNode } from "react";
import { Settings, Timer, X, Copy } from "lucide-react";

export interface BattlefieldSettings {
  timerEnabled: boolean;
  mirrorDeck: boolean;
  playbackSpeed?: PlaybackSpeed;
  onPlaybackSpeedChange?: (speed: PlaybackSpeed) => void;
  reducedMotion?: boolean;
  cinematicAbilities?: boolean;
  showAudio?: boolean;
  environmentalEffects?: ReactNode;
  showCombatLog?: boolean;
  onPresentationChange?: (options: { reducedMotion?: boolean; showCombatLog?: boolean; cinematicAbilities?: boolean }) => void;
  onToggleTimer?: () => void;
  onToggleMirrorDeck?: () => void;
}

interface SettingsMenuProps {
  settings: BattlefieldSettings;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Compact HUD settings button with a small preferences popover. */
export function SettingsMenu({ settings, open, onOpenChange }: SettingsMenuProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onOpenChange(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && !root.contains(event.target)) {
        onOpenChange(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, onOpenChange]);

  return (
    <div className="bf-settings" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="bf-settings__btn"
        aria-label="Match settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="battle-settings"
        onClick={() => onOpenChange(!open)}
      >
        <Settings aria-hidden="true" focusable="false" />
      </button>

      {open ? (
        <div
          className="bf-settings__panel"
          role="dialog"
          aria-label="Match settings"
          data-testid="settings-panel"
        >
          <div className="bf-settings__head">
            <span className="bf-settings__title">Settings</span>
            <button
              ref={closeRef}
              type="button"
              className="bf-settings__close"
              aria-label="Close settings"
              onClick={() => {
                onOpenChange(false);
                triggerRef.current?.focus({ preventScroll: true });
              }}
            >
              <X aria-hidden="true" focusable="false" />
            </button>
          </div>

          <div className="bf-settings__quick">
          {settings.onPlaybackSpeedChange && (
            <label className="bf-settings__row bf-speed-setting">
              <span>Combat playback</span>
              <select value={settings.playbackSpeed} onChange={(event) =>
                settings.onPlaybackSpeedChange?.(PLAYBACK_SPEEDS[event.target.selectedIndex] ?? "normal")}>
                <option value="slow">Slow (0.5×)</option>
                <option value="normal">Normal (1×)</option>
                <option value="fast">Fast (2×)</option>
                <option value="instant">Instant</option>
              </select>
            </label>
          )}
          {settings.showAudio && <AudioMuteControl />}
          </div>

          <h3 className="bf-settings__group">Visuals and Accessibility</h3>
          {settings.onPresentationChange && (
            <>
              <label className="bf-settings__row bf-speed-setting">
                <span>Reduced motion</span>
                <input type="checkbox" checked={!!settings.reducedMotion}
                  onChange={(event) => settings.onPresentationChange?.({ reducedMotion: event.target.checked })} />
              </label>
              <label className="bf-settings__row bf-speed-setting">
                <span>Cinematic Ability Reveals</span>
                <input type="checkbox" checked={settings.cinematicAbilities !== false}
                  onChange={(event) => settings.onPresentationChange?.({ cinematicAbilities: event.target.checked })} />
              </label>
              <label className="bf-settings__row bf-speed-setting">
                <span>Show combat log control</span>
                <input type="checkbox" checked={settings.showCombatLog !== false}
                  onChange={(event) => settings.onPresentationChange?.({ showCombatLog: event.target.checked })} />
              </label>
            </>
          )}

          {settings.environmentalEffects}
          {settings.showAudio && <AudioControls compact quickMute />}

          {(settings.onToggleTimer || settings.onToggleMirrorDeck) && <details className="bf-settings__more">
          <summary>Match options</summary>
          {settings.onToggleTimer && <button
            type="button"
            role="switch"
            aria-checked={settings.timerEnabled}
            className="bf-settings__row"
            data-testid="settings-timer"
            onClick={settings.onToggleTimer}
          >
            <Timer className="bf-settings__row-icon" aria-hidden="true" focusable="false" />
            <span className="bf-settings__row-text">
              <span className="bf-settings__row-title">Planning timer</span>
              <span className="bf-settings__row-sub">25 seconds per planning phase</span>
            </span>
            <span className="bf-switch" data-on={settings.timerEnabled ? "true" : "false"} aria-hidden="true">
              <span className="bf-switch__knob" />
            </span>
          </button>}

          {settings.onToggleMirrorDeck && <button
            type="button"
            role="switch"
            aria-checked={settings.mirrorDeck}
            className="bf-settings__row"
            data-testid="settings-mirror"
            onClick={settings.onToggleMirrorDeck}
          >
            <Copy className="bf-settings__row-icon" aria-hidden="true" focusable="false" />
            <span className="bf-settings__row-text">
              <span className="bf-settings__row-title">Mirror opponent deck</span>
              <span className="bf-settings__row-sub">Uses your deck for your next practice opponent</span>
            </span>
            <span className="bf-switch" data-on={settings.mirrorDeck ? "true" : "false"} aria-hidden="true">
              <span className="bf-switch__knob" />
            </span>
          </button>}
          </details>}
        </div>
      ) : null}
    </div>
  );
}
