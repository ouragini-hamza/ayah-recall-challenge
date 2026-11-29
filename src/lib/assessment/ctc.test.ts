import { describe, expect, it } from "vitest";

import { ctcAlign, ctcLogLik, logAddExp, NEG, type Posteriors } from "./ctc";

// Toy alphabet: 0 = blank, 1..4 = tokens. Build "audio" where each token fills `width` frames.
function audio(tokens: number[], width = 3, sharp = 0.9): Posteriors {
  const classes = 5;
  const rows: number[] = [];
  const push = (label: number) => {
    const row = new Array<number>(classes).fill(Math.log((1 - sharp) / (classes - 1)));
    row[label] = Math.log(sharp);
    rows.push(...row);
  };
  push(0);
  for (const t of tokens) {
    for (let i = 0; i < width; i++) push(t);
    push(0);
  }
  return { frames: rows.length / classes, classes, values: rows };
}

describe("ctcLogLik", () => {
  it("prefers the sequence that was actually spoken", () => {
    const post = audio([1, 2, 3]);
    const right = ctcLogLik(post, 0, [1, 2, 3], 0, post.frames);
    expect(right).toBeGreaterThan(ctcLogLik(post, 0, [1, 4, 3], 0, post.frames));
    expect(right).toBeGreaterThan(ctcLogLik(post, 0, [1, 3], 0, post.frames));
    expect(right).toBeGreaterThan(ctcLogLik(post, 0, [1, 2, 2, 3], 0, post.frames));
  });

  it("matches a brute-force sum over alignments on a tiny case", () => {
    const post = audio([1], 1); // 3 frames: blank, token, blank
    const lp = (t: number, c: number) => post.values[t * post.classes + c]!;
    const collapse = (path: number[]) =>
      path.filter((c, i) => c !== 0 && (i === 0 || path[i - 1] !== c)).join(",");
    let total = Number.NEGATIVE_INFINITY;
    for (const a of [0, 1])
      for (const b of [0, 1])
        for (const c of [0, 1]) {
          if (collapse([a, b, c]) === "1") total = logAddExp(total, lp(0, a) + lp(1, b) + lp(2, c));
        }
    expect(ctcLogLik(post, 0, [1], 0, 3)).toBeCloseTo(total, 9);
  });

  it("needs a blank between repeated tokens", () => {
    const post = audio([1, 1]);
    expect(ctcLogLik(post, 0, [1, 1], 0, post.frames)).toBeGreaterThan(
      ctcLogLik(post, 0, [1], 0, post.frames),
    );
  });

  it("returns a very low value when there are too few frames", () => {
    const post = audio([1]);
    expect(ctcLogLik(post, 0, [1, 2, 3, 4, 1, 2, 3, 4], 0, 2)).toBeLessThan(NEG / 2);
  });
});

describe("ctcAlign", () => {
  it("places each token in its own span, in order", () => {
    const post = audio([1, 2, 3], 3);
    const a = ctcAlign(post, 0, [1, 2, 3])!;
    expect(a).not.toBeNull();
    for (let k = 0; k < 3; k++) {
      expect(a.end[k]! - a.start[k]!).toBeGreaterThanOrEqual(1);
      if (k > 0) expect(a.start[k]!).toBeGreaterThanOrEqual(a.end[k - 1]!);
    }
    // token 2 occupies frames 4..6 in the synthetic audio (blank, 1 1 1, blank, 2 2 2, ...)
    expect(a.start[1]).toBeGreaterThanOrEqual(4);
    expect(a.end[1]).toBeLessThanOrEqual(9);
  });

  it("returns null when the tokens cannot fit", () => {
    expect(ctcAlign(audio([1]), 0, [1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4])).toBeNull();
  });
});
