import { describe, expect, it } from "vitest";

import { ayahFreshness, recitedPassages, type RecitedPassage } from "./coverage";
import { selectSmartStarts } from "./selection";
import type { ExamSession } from "@/lib/session/types";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 25);
const keys = Array.from({ length: 100 }, (_, i) => `2:${i + 1}`);
const passage = (from: number, to: number, daysAgo: number): RecitedPassage => ({
  ayahKeys: keys.slice(from, to + 1),
  at: NOW - daysAgo * DAY,
});
/** A small seeded generator, so every test is repeatable. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const trials = (run: (rng: () => number) => void, count = 300) => {
  for (let seed = 1; seed <= count; seed++) run(seeded(seed));
};

describe("ayahFreshness", () => {
  it("is 1 for an ayah never recited", () => {
    expect(ayahFreshness([], keys, NOW).get("2:5")).toBe(1);
  });

  it("is low for one recited today, higher for an older recitation, and lower still when recited twice", () => {
    const today = ayahFreshness([passage(0, 4, 0)], keys, NOW).get("2:1")!;
    const old = ayahFreshness([passage(0, 4, 60)], keys, NOW).get("2:1")!;
    const twice = ayahFreshness([passage(0, 4, 0), passage(0, 4, 1)], keys, NOW).get("2:1")!;
    expect(today).toBeLessThan(0.3);
    expect(old).toBeGreaterThan(0.9);
    expect(twice).toBeLessThan(today);
    expect(ayahFreshness([passage(0, 4, 0)], keys, NOW).get("2:6")).toBe(1);
  });
});

describe("recitedPassages", () => {
  it("takes the finished rounds of past sessions only", () => {
    const ayah = (key: string) => ({ key }) as never;
    const session = {
      rounds: [
        { finishedAt: 1000, ayahs: [ayah("2:1"), ayah("2:2")] },
        { finishedAt: null, ayahs: [ayah("2:3")] },
      ],
    } as unknown as ExamSession;
    expect(recitedPassages([session])).toEqual([{ ayahKeys: ["2:1", "2:2"], at: 1000 }]);
  });
});

describe("selectSmartStarts", () => {
  const L = 5;

  it("returns the requested number of valid starts", () => {
    const starts = selectSmartStarts(keys, { ayahsPerRound: L, rounds: 4, history: [], now: NOW, rng: seeded(1) });
    expect(starts).toHaveLength(4);
    for (const start of starts) expect(start >= 0 && start + L <= keys.length).toBe(true);
  });

  it("never overlaps the rounds of one test while there is room", () => {
    trials((rng) => {
      const starts = selectSmartStarts(keys, { ayahsPerRound: L, rounds: 6, history: [], now: NOW, rng });
      for (let i = 0; i < starts.length; i++)
        for (let j = i + 1; j < starts.length; j++) expect(Math.abs(starts[i]! - starts[j]!)).toBeGreaterThanOrEqual(L);
    });
  });

  it("does not repeat what was just recited: 22 is not followed by 23", () => {
    // 2:22 to 2:26 was recited an hour ago.
    const history = [passage(21, 25, 0.04)];
    let overlapping = 0;
    let total = 0;
    trials((rng) => {
      for (const start of selectSmartStarts(keys, { ayahsPerRound: L, rounds: 1, history, now: NOW, rng })) {
        total++;
        if (start < 26 && start + L > 21) overlapping++;
      }
    }, 1000);
    expect(overlapping / total).toBeLessThan(0.01);
  });

  it("prefers a place the learner has not been to over one mostly recited before", () => {
    // The first 40 ayahs were recited yesterday.
    const history = [passage(0, 39, 1)];
    let inUsed = 0;
    let total = 0;
    trials((rng) => {
      for (const start of selectSmartStarts(keys, { ayahsPerRound: L, rounds: 3, history, now: NOW, rng })) {
        total++;
        if (start < 40) inUsed++;
      }
    });
    expect(inUsed / total).toBeLessThan(0.05);
  });

  it("when everything was recited, takes the passages recited longest ago", () => {
    const history = [passage(0, 49, 40), passage(50, 99, 1)];
    let old = 0;
    let total = 0;
    trials((rng) => {
      for (const start of selectSmartStarts(keys, { ayahsPerRound: L, rounds: 3, history, now: NOW, rng })) {
        total++;
        if (start < 50) old++;
      }
    });
    expect(old / total).toBeGreaterThan(0.9);
  });

  it("spreads the rounds of one test out", () => {
    let near = 0;
    let pairs = 0;
    trials((rng) => {
      const starts = selectSmartStarts(keys, { ayahsPerRound: L, rounds: 4, history: [], now: NOW, rng });
      for (let i = 0; i < starts.length; i++)
        for (let j = i + 1; j < starts.length; j++) {
          pairs++;
          if (Math.abs(starts[i]! - starts[j]!) < 3 * L) near++;
        }
    });
    // Uniformly random, a pair would be this close about 28% of the time.
    expect(near / pairs).toBeLessThan(0.2);
  });

  it("still returns every round when the range is too small to avoid overlaps or repeats", () => {
    const small = keys.slice(0, 7);
    const starts = selectSmartStarts(small, { ayahsPerRound: 5, rounds: 6, history: [], now: NOW, rng: seeded(3) });
    expect(starts).toHaveLength(6);
    for (const start of starts) expect(start >= 0 && start + 5 <= 7).toBe(true);
  });

  it("returns nothing when the range is shorter than a passage", () => {
    expect(selectSmartStarts(keys.slice(0, 3), { ayahsPerRound: 5, rounds: 2, history: [], now: NOW })).toEqual([]);
  });
});
