import { useText } from "../i18n/useText";
import { DEFAULT_AUDIO } from "../services/preferences";
import { useAppStore } from "../store/useAppStore";
import "./audioControls.css";

const controls = [
  ["master", "Master volume"], ["music", "Music volume"], ["effects", "Sound effects volume"],
] as const;

export function AudioMuteControl() {
  const t = useText();
  const muted = useAppStore((state) => state.prefs.audio?.muted ?? DEFAULT_AUDIO.muted);
  const setAudio = useAppStore((state) => state.setAudio);
  return <label className="te-audio-controls__mute">
    <span>{t("Mute audio")}</span>
    <input type="checkbox" checked={muted} onChange={(event) => setAudio({ muted: event.target.checked })} />
  </label>;
}

export function AudioControls({ compact = false, quickMute = false }: { compact?: boolean; quickMute?: boolean }) {
  const t = useText();
  const sound = useAppStore((state) => state.prefs.audio ?? DEFAULT_AUDIO);
  const setAudio = useAppStore((state) => state.setAudio);
  return (
    <section className={compact ? "te-audio-controls te-audio-controls--compact" : "te-panel te-audio-controls"} aria-label={t("Audio")}>
      <h2>{t("Audio")}</h2>
      {!quickMute && <AudioMuteControl />}
      {controls.map(([key, label]) => (
        <label className="te-audio-controls__range" key={key}>
          <span>{t(label)}</span>
          <input type="range" min={0} max={100} step={1} value={sound[key]} aria-label={t(label)}
            aria-valuetext={`${sound[key]} percent`} onChange={(event) => setAudio({ [key]: event.target.valueAsNumber })} />
          <span aria-hidden="true">{sound[key]}%</span>
        </label>
      ))}
    </section>
  );
}
