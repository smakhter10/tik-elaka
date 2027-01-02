// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { V3_STARTER_DECKS } from "../../src/data/combatV3";
import { getPlayerView } from "../../src/engine/gameState";
import type { MatchSyncResponse } from "../../src/multiplayer/protocol";
import { initializeAuthoritativeMatch } from "../../src/multiplayer/server/combat";
import { OnlineBattleScreen } from "../../src/screens/OnlineBattleScreen";
import { useAppStore } from "../../src/store/useAppStore";

const onlineRequest = vi.hoisted(() => vi.fn());
vi.mock("../../src/multiplayer/client", () => ({ onlineRequest }));
vi.mock("../../src/multiplayer/usePrivateBroadcast", () => ({ usePrivateBroadcast: () => "connecting" }));
vi.mock("../../src/screens/BattleScreen", () => ({
  BattleScreen: () => createElement("main", null, "Battlefield ready"),
}));

const iso = "2026-12-31T00:00:00.000Z";
const matchId = "00000000-0000-4000-8000-000000000001";
const accountId = "00000000-0000-4000-8000-000000000002";

function quickMatch(): Extract<MatchSyncResponse, { ok: true }> {
  const { state } = initializeAuthoritativeMatch({
    seed: 2, guardianDeck: V3_STARTER_DECKS.GUARDIAN, shadowDeck: V3_STARTER_DECKS.SHADOW,
  });
  return {
    ok: true,
    state: {
      match: {
        matchId, matchType: "MATCHMAKING", rulesVersion: "V3.1", contentVersion: "qa", status: "PLANNING",
        currentTurn: 1, stateRevision: 1, planningDeadline: null, presentationDeadline: null,
        winnerSide: null, winnerPlayerId: null, resultReason: null, createdAt: iso, startedAt: iso,
        completedAt: null, lastActivityAt: iso,
      },
      viewer: {
        matchId, playerId: accountId, faction: "GUARDIAN", participationStatus: "ACTIVE",
        acknowledgedRevision: 0, joinedAt: iso, lastSeenAt: iso,
      },
      opponent: {
        userId: "00000000-0000-4000-8000-000000000003", faction: "SHADOW", username: "qa_rival", displayName: "QA Rival",
        avatarAssetId: null, participationStatus: "ACTIVE",
      },
      view: getPlayerView(state, "GUARDIAN"),
      planning: { turnNumber: 1, deadline: null, submitted: false, opponentSubmitted: false },
      presentation: null, latestEventSequence: 0, serverTime: iso,
    },
    events: [], latestSequence: 0, earliestAvailableSequence: null,
    sync: { revision: 1, latestSequence: 0, earliestAvailableSequence: null },
    fullSnapshot: true, syncedAt: iso,
  };
}

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onlineRequest.mockReset();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  useAppStore.getState().setLanguage("en");
  host.remove();
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mount() {
  await act(async () => root.render(createElement(OnlineBattleScreen, {
    accountId, matchId, onExit: vi.fn(), onReturn: vi.fn(),
  })));
}

it("shows progress while the initial sync is pending, then Match Found and the battlefield", async () => {
  let finish!: (response: MatchSyncResponse) => void;
  onlineRequest.mockReturnValueOnce(new Promise<MatchSyncResponse>((resolve) => { finish = resolve; }));
  await mount();
  expect(host.querySelector('progress[aria-label="Connecting to battle"]')).not.toBeNull();
  expect(host.querySelector("button")).toBeNull();

  await act(async () => finish(quickMatch()));
  expect(host.querySelector('[data-testid="match-found"]')?.textContent).toContain("QA Rival");
  expect(host.textContent).not.toContain("Retry Connection");
  await act(async () => vi.advanceTimersByTimeAsync(3200));
  expect(host.textContent).toContain("Battlefield ready");
});

it("offers a retry after a genuine sync failure and clears the error on recovery", async () => {
  onlineRequest.mockRejectedValueOnce(new Error("Network unavailable")).mockResolvedValueOnce(quickMatch());
  await mount();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Network unavailable");
  const retry = host.querySelector("button")!;
  expect(retry.textContent).toBe("Retry Connection");
  await act(async () => retry.click());
  await act(async () => vi.advanceTimersByTimeAsync(3200));
  expect(host.textContent).toBe("Battlefield ready");
});

it("shows Bangla match entry and faction labels while preserving player display names", async () => {
  useAppStore.getState().setLanguage("bn");
  let finish!: (response: MatchSyncResponse) => void;
  onlineRequest.mockReturnValueOnce(new Promise<MatchSyncResponse>((resolve) => { finish = resolve; }));
  await mount();
  expect(host.textContent).toContain("যুদ্ধক্ষেত্র প্রস্তুত হচ্ছে");
  await act(async () => finish(quickMatch()));
  const found = host.querySelector('[data-testid="match-found"]')?.textContent;
  expect(found).toContain("ম্যাচ পাওয়া গেছে");
  expect(found).toContain("আলোকজ্যোতি");
  expect(found).toContain("ছায়াবাহিনী");
  expect(found).toContain("QA Rival");
});
