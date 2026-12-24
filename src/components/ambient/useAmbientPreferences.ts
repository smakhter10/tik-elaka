import { useSyncExternalStore } from "react";
import { useAppStore } from "../../store/useAppStore";

function mediaPreference(query: string) {
  const match = () => typeof window === "undefined" ? undefined : window.matchMedia?.(query);
  return {
    subscribe(onChange: () => void) {
      const media = match();
      media?.addEventListener("change", onChange);
      return () => media?.removeEventListener("change", onChange);
    },
    snapshot: () => match()?.matches ?? false,
  };
}

const compact = mediaPreference("(pointer: coarse), (max-width: 720px)");
const motion = mediaPreference("(prefers-reduced-motion: reduce)");
const serverSnapshot = () => false;

export function useAmbientPreferences() {
  const mobile = useSyncExternalStore(compact.subscribe, compact.snapshot, serverSnapshot);
  const systemReduced = useSyncExternalStore(motion.subscribe, motion.snapshot, serverSnapshot);
  const reduced = useAppStore((s) => !!s.prefs.reducedMotion) || systemReduced;
  const saved = useAppStore((s) => s.prefs.environmentalEffects);
  const level = saved ?? (mobile ? "low" : "high");
  return { level, reduced, mobile };
}
