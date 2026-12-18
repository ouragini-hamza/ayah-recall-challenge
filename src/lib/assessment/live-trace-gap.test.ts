import { describe, expect, it } from "vitest";

import { LiveTrace } from "./live-trace";
import type { WordMeta } from "./unit-diff";

type Meta = WordMeta & {
  gap?: { delta: number; sounds: number; perSound: number; unheard: boolean };
};

const word = (i: number, patch: Partial<Meta> = {}): Meta => ({
  ayahIndex: 0,
  refWord: i,
  wordIndex: i,
  text: `w${i}`,
  ids: [i, i + 1],
  heardNames: [],
  status: "recited",
  mismatch: 0,
  substituted: 0,
  unsure: false,
  ...patch,
});

describe("LiveTrace verdict words", () => {
  const verdict = (wordsMeta: Parameters<LiveTrace["addVerdict"]>[0]["wordsMeta"]) => {
    const trace = new LiveTrace();
    trace.start({});
    trace.addVerdict({
      settled: 1,
      heardMs: 100,
      method: "readout",
      frontier: 0,
      blocked: [],
      revealedUntil: [0],
      rereading: [],
      wordsMeta,
      faulty: [],
    });
    return trace.toJSON().verdicts[0]!;
  };

  it("records the expected sounds of each word and the evidence for a word nothing was decoded for", () => {
    const out = verdict([
      word(0),
      word(1, {
        status: "omitted",
        gap: { delta: -4.2346, sounds: 8, perSound: -0.52931, unheard: true },
      }),
    ]);
    expect(out.words[0]!.expected).toEqual([0, 1]);
    expect(out.words[0]!.gap).toBeUndefined();
    expect(out.words[1]!.gap).toEqual({ delta: -4.235, sounds: 8, perSound: -0.529, unheard: true });
  });

  it("keeps the last twelve words reached, not six", () => {
    const out = verdict(Array.from({ length: 20 }, (_, i) => word(i)));
    expect(out.words).toHaveLength(12);
    expect(out.words[0]!.w).toBe(8);
  });
});
