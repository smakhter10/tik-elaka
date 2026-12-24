import { memo, useEffect, useRef } from "react";
import { ambientConfig, type AmbientPreset } from "./presets";
import { renderParticles } from "./renderParticles";
import { useAmbientPreferences } from "./useAmbientPreferences";
import "./ambient.css";

export const AmbientEffects = memo(function AmbientEffects({ preset }: { preset: AmbientPreset }) {
  const { level, reduced, mobile } = useAmbientPreferences();
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (level === "off" || reduced || !host.current || !canvas.current) return;
    return renderParticles(host.current, canvas.current, ambientConfig(preset, level, mobile));
  }, [level, mobile, preset, reduced]);

  if (level === "off" || reduced) return null;
  const { count, zones } = ambientConfig(preset, level, mobile);
  return (
    <div className={`te-ambient te-ambient--${preset}`} ref={host} aria-hidden="true"
      data-ambient-preset={preset} data-ambient-level={level} data-ambient-budget={count}>
      {zones.map((zone) => (
        <div className="te-ambient__zone" key={zone.tone} data-ambient-zone={zone.tone}
          data-mist={zone.mist} data-lighting={zone.lighting}>
          {zone.lighting && <span className="te-ambient__light" />}
        </div>
      ))}
      <canvas className="te-ambient__particles" ref={canvas} />
    </div>
  );
});
