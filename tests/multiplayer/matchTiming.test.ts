import { describe, expect, it } from "vitest";
import { reconnectDelay, secondsUntil } from "../../src/multiplayer/timing";
import { timedPresentationSeconds } from "../../src/multiplayer/server/operations";

describe("Phase 9E shared timing", () => {
  it("counts down against the server clock and never adds time below zero", () => {
    const deadline = "2026-12-30T11:00:45.000Z";
    const serverNow = Date.parse(deadline) - 9999;
    expect(secondsUntil(deadline, 2400, serverNow - 2400)).toBe(10);
    expect(secondsUntil(deadline, 2400, serverNow - 2400 + 10_500)).toBe(0);
    expect(secondsUntil(null, 0, serverNow)).toBeNull();
  });

  it("reserves time for the longer seat's cinematic and caps slow sequences", () => {
    const short = [{ duration: 100 }];
    const long = [{ duration: 500, cinematicDuration: 11000 }, { duration: 1300 }];
    expect(timedPresentationSeconds([short, short], 3)).toBe(3);
    expect(timedPresentationSeconds([short, long], 3)).toBe(14);
    expect(timedPresentationSeconds([[{ duration: 90_000 }]], 3)).toBe(60);
  });

  it("backs off with jitter and bounds delays", () => {
    expect(reconnectDelay(0, 0)).toBe(563);
    expect(reconnectDelay(0, 1)).toBe(938);
    expect(reconnectDelay(2, 0.5)).toBe(3000);
    expect(reconnectDelay(20, 1)).toBe(20_000);
  });
});
