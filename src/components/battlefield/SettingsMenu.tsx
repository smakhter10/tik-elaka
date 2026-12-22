import { useEffect, useRef } from "react";
import { Settings, Timer, X, Copy } from "lucide-react";

export interface BattlefieldSettings {
  timerEnabled: boolean;
  mirrorDeck: boolean;
  onToggleTimer: () => void;
  onToggleMirrorDeck: () => void;
}

interface SettingsMenuProps {
  settings: BattlefieldSettings;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Compact HUD settings button with a small preferences popover. */
export function SettingsMenu({ settings, open, onOpenChange }: SettingsMenuProps) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onOpenChange(false);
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
              type="button"
              className="bf-settings__close"
              aria-label="Close settings"
              onClick={() => onOpenChange(false)}
            >
              <X aria-hidden="true" focusable="false" />
            </button>
          </div>

          <button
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
          </button>

          <button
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
              <span className="bf-settings__row-sub">Uses your deck for the bot next match</span>
            </span>
            <span className="bf-switch" data-on={settings.mirrorDeck ? "true" : "false"} aria-hidden="true">
              <span className="bf-switch__knob" />
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
