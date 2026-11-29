/** CTC maths on log-probability matrices (natural log, row-major frames x classes). */

export interface Posteriors {
  frames: number;
  classes: number;
  values: ArrayLike<number>;
}

export const NEG = -1e30;

export function logAddExp(a: number, b: number): number {
  return a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b));
}

/** log P(tokens | frames [t0, t1)) summed over every CTC alignment. */
export function ctcLogLik(
  post: Posteriors,
  blank: number,
  tokens: readonly number[],
  t0: number,
  t1: number,
): number {
  const n = tokens.length;
  if (t1 <= t0) return NEG;
  const S = 2 * n + 1;
  const { values, classes } = post;
  let prev = new Float64Array(S).fill(NEG);
  let cur = new Float64Array(S).fill(NEG);
  prev[0] = values[t0 * classes + blank]!;
  if (n > 0) prev[1] = values[t0 * classes + tokens[0]!]!;
  for (let t = t0 + 1; t < t1; t++) {
    const row = t * classes;
    for (let s = 0; s < S; s++) {
      let a = prev[s]!;
      if (s >= 1) a = logAddExp(a, prev[s - 1]!);
      if (s >= 3 && (s & 1) === 1 && tokens[(s - 1) >> 1] !== tokens[(s - 3) >> 1])
        a = logAddExp(a, prev[s - 2]!);
      const label = (s & 1) === 0 ? blank : tokens[(s - 1) >> 1]!;
      cur[s] = a <= NEG / 2 ? NEG : a + values[row + label]!;
    }
    const swap = prev;
    prev = cur;
    cur = swap;
  }
  return n === 0 ? prev[0]! : logAddExp(prev[S - 1]!, prev[S - 2]!);
}

/** Best (Viterbi) CTC alignment of the tokens over all frames: [start, end) frames per token, or null. */
export function ctcAlign(
  post: Posteriors,
  blank: number,
  tokens: readonly number[],
): { start: number[]; end: number[] } | null {
  const n = tokens.length;
  const T = post.frames;
  if (n === 0 || T < n) return null;
  const S = 2 * n + 1;
  const { values, classes } = post;
  const back = new Uint8Array(T * S);
  let prev = new Float64Array(S).fill(NEG);
  let cur = new Float64Array(S).fill(NEG);
  prev[0] = values[blank]!;
  prev[1] = values[tokens[0]!]!;
  for (let t = 1; t < T; t++) {
    const row = t * classes;
    for (let s = 0; s < S; s++) {
      let best = prev[s]!;
      let from = 0;
      if (s >= 1 && prev[s - 1]! > best) {
        best = prev[s - 1]!;
        from = 1;
      }
      if (
        s >= 3 &&
        (s & 1) === 1 &&
        tokens[(s - 1) >> 1] !== tokens[(s - 3) >> 1] &&
        prev[s - 2]! > best
      ) {
        best = prev[s - 2]!;
        from = 2;
      }
      const label = (s & 1) === 0 ? blank : tokens[(s - 1) >> 1]!;
      cur[s] = best <= NEG / 2 ? NEG : best + values[row + label]!;
      back[t * S + s] = from;
    }
    const swap = prev;
    prev = cur;
    cur = swap;
  }
  let s = prev[S - 1]! >= prev[S - 2]! ? S - 1 : S - 2;
  if (prev[s]! <= NEG / 2) return null;
  const start = new Array<number>(n).fill(-1);
  const end = new Array<number>(n).fill(-1);
  for (let t = T - 1; t >= 0; t--) {
    if ((s & 1) === 1) {
      const k = (s - 1) >> 1;
      if (end[k] === -1) end[k] = t + 1;
      start[k] = t;
    }
    s -= back[t * S + s]!;
  }
  return start.some((v) => v < 0) ? null : { start, end };
}
