import { createContext } from "react";
import type { CombatFrame } from "../../store/combatPlayback";

export const CombatPresentation = createContext<{ frame: CombatFrame | null; speed: number; cinematic?: boolean }>({
  frame: null,
  speed: 1,
});
