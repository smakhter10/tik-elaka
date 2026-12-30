/** Local display only. The server decides whether a turn can still be submitted. */
export function secondsUntil(deadline: string | null, serverOffsetMs: number, nowMs: number): number | null {
  if (!deadline) return null;
  const end = Date.parse(deadline);
  if (!Number.isFinite(end)) return null;
  return Math.max(0, Math.ceil((end - nowMs - serverOffsetMs) / 1000));
}

export function reconnectDelay(attempt: number, jitter = Math.random()): number {
  const bounded = Math.max(0, Math.min(5, attempt));
  return Math.round(Math.min(20_000, 750 * 2 ** bounded * (0.75 + jitter / 2)));
}
