/**
 * Deterministic, serializable PRNG (mulberry32) and seeded shuffles.
 * No Math.random, no wall-clock. State is a single uint32.
 */

export function nextRandom(state: number): { value: number; state: number } {
  const a = (state + 0x6d2b79f5) >>> 0;
  const nextState = a;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, state: nextState };
}

/** Fisher-Yates shuffle returning a new array and the next RNG state. */
export function shuffle<T>(
  items: readonly T[],
  state: number,
): { items: T[]; state: number } {
  const arr = items.slice();
  let s = state;
  for (let i = arr.length - 1; i > 0; i--) {
    const r = nextRandom(s);
    s = r.state;
    const j = Math.floor(r.value * (i + 1));
    const tmp = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = tmp;
  }
  return { items: arr, state: s };
}

/** Uniform integer in [0, maxExclusive). */
export function randomInt(
  state: number,
  maxExclusive: number,
): { value: number; state: number } {
  const r = nextRandom(state);
  return { value: Math.floor(r.value * maxExclusive), state: r.state };
}

/** Sample `count` distinct items uniformly without replacement. */
export function sampleWithoutReplacement<T>(
  items: readonly T[],
  count: number,
  state: number,
): { items: T[]; state: number } {
  const pool = items.slice();
  const chosen: T[] = [];
  let s = state;
  const n = Math.min(count, pool.length);
  for (let k = 0; k < n; k++) {
    const r = nextRandom(s);
    s = r.state;
    const idx = Math.floor(r.value * pool.length);
    chosen.push(pool[idx] as T);
    pool.splice(idx, 1);
  }
  return { items: chosen, state: s };
}

/** Coin flip: true if value < 0.5. */
export function coinFlip(state: number): { value: boolean; state: number } {
  const r = nextRandom(state);
  return { value: r.value < 0.5, state: r.state };
}
