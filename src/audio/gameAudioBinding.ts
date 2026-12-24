import { DEFAULT_AUDIO } from "../services/preferences";
import { useAppStore, type AppState } from "../store/useAppStore";
import { SPEED_FACTOR } from "../store/combatPlayback";
import { outcomeTitle } from "../store/matchConclusion";
import { gameAudio } from "./AudioManager";
import { combatSounds, protectionRevealed } from "./audioRouting";
import type { MusicScene, SoundId } from "./assets";

let uiSerial = 0;
const resultMusic = { Victory: "victory", Defeat: "defeat", Draw: "draw" } as const;

/** Domain actions call this only after a valid selection or edit. */
export function playUiSound(id: SoundId): void {
  uiSerial++;
  gameAudio.playUi(id);
}

function sceneFor(state: AppState): MusicScene {
  const view = state.view;
  if (view?.result && (state.screen === "results" ||
    (state.screen === "battle" && state.conclusion && state.conclusion.stage !== "settle"))) {
    return {
      track: resultMusic[outcomeTitle(view.result, view.side)],
      key: `result:${state.matchSeed}`,
    };
  }
  if (state.screen === "battle") return { track: "battle", key: `battle:${state.matchSeed}` };
  return { track: "menu", key: "menu" };
}

export function installGameAudio(): () => void {
  function sync(state: AppState, previous: AppState | null): void {
    if (!previous || state.prefs.audio !== previous.prefs.audio) gameAudio.setPreferences(state.prefs.audio ?? DEFAULT_AUDIO);

    const newMatch = state.matchSeed !== previous?.matchSeed;
    const newScreen = state.screen !== previous?.screen;
    if (newMatch || newScreen ||
        (previous?.view?.phase === "RESOLVE" && state.view?.phase !== "RESOLVE") ||
        (state.prefs.playbackSpeed === "instant" && previous?.prefs.playbackSpeed !== "instant")) {
      gameAudio.cancelCombat();
    }
    if (newMatch || newScreen || state.conclusion?.stage !== previous?.conclusion?.stage) {
      gameAudio.setScene(sceneFor(state));
    }

    if (previous && state.errorMessage && state.errorMessage !== previous.errorMessage) {
      playUiSound("invalid");
    } else if (previous && state.prefs.faction !== previous.prefs.faction) {
      playUiSound("select");
    } else if (previous && newScreen && state.screen !== "results" && state.screen !== "battle") {
      playUiSound("click");
    } else if (previous && state.selectedCardId !== previous.selectedCardId &&
        state.screen === "battle" && previous.view === state.view) {
      playUiSound("select");
    }

    if (state.screen !== "battle" || !state.view) return;
    if (!newMatch && previous?.view?.phase === "PLAN" && state.view.phase === "RESOLVE") playUiSound("lock");

    const cues = new Set<SoundId>();
    const speed = SPEED_FACTOR[state.prefs.playbackSpeed];
    const frame = state.frame;
    if (state.view.phase === "PLAN" &&
        (newScreen || previous?.view?.phase !== "PLAN" || state.view.turn !== previous.view.turn)) {
      cues.add("turn");
      if (speed > 0 &&
          state.view.lanes.some((lane) => lane.location.revealed && (newScreen || !previous?.view?.lanes[lane.lane].location.revealed))) {
        cues.add("reveal");
        if (protectionRevealed(state.view, newScreen ? null : previous?.view ?? null)) cues.add("protection");
      }
    }
    if (frame && frame !== previous?.frame && speed !== 0) {
      // A frame is published once. Lane presentation can reorder event IDs.
      for (const cue of combatSounds(frame, previous?.view ?? null, 0)) cues.add(cue);
    }
    if (cues.size) gameAudio.playCombat([...cues], speed);
  }

  // Capture unlocks before a React handler runs. The bubble handler supplies
  // ordinary button feedback only if the action didn't already emit a cue.
  let beforeClick = 0;
  const activateClick = (event: MouseEvent) => {
    beforeClick = uiSerial;
    if (event.isTrusted) gameAudio.unlock();
  };
  const activateKey = (event: KeyboardEvent) => {
    if (event.isTrusted && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) gameAudio.unlock();
  };
  const clickSound = (event: MouseEvent) => {
    if (!event.isTrusted || beforeClick !== uiSerial || !(event.target instanceof Element)) return;
    const button = event.target.closest("button:not(:disabled), a[href], summary");
    if (!button || button.getAttribute("aria-disabled") === "true") return;
    playUiSound("click");
  };
  const changeSound = (event: Event) => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    if (event.target.matches('input[type="checkbox"], select')) {
      gameAudio.unlock();
      playUiSound("click");
    }
  };
  const visibility = () => gameAudio.setVisible(document.visibilityState !== "hidden");
  const background = () => gameAudio.setVisible(false);
  visibility();
  sync(useAppStore.getState(), null);
  const unsubscribe = useAppStore.subscribe(sync);
  document.addEventListener("click", activateClick, true);
  document.addEventListener("click", clickSound);
  document.addEventListener("keydown", activateKey, true);
  document.addEventListener("change", changeSound);
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pagehide", background);
  window.addEventListener("pageshow", visibility);
  return () => {
    unsubscribe();
    document.removeEventListener("click", activateClick, true);
    document.removeEventListener("click", clickSound);
    document.removeEventListener("keydown", activateKey, true);
    document.removeEventListener("change", changeSound);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("pagehide", background);
    window.removeEventListener("pageshow", visibility);
    gameAudio.dispose();
  };
}
