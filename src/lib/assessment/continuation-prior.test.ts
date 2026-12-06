import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";

// A small passage of two ayahs with made-up words, so each case below is exact.
const vocab = [
  "<blk>",
  "|",
  "\u0621",
  "\u0628",
  "\u062a",
  "\u062b",
  "\u062c",
  "\u062d",
  "\u062e",
  "\u062f",
  "\u0630",
  "\u0631",
  "\u0632",
  "\u0633",
  "\u0634",
  "\u0635",
  "\u0636",
  "\u0637",
  "\u0638",
  "\u0639",
  "\u063a",
  "\u0641",
  "\u0642",
  "\u0643",
  "\u0644",
  "\u0645",
  "\u0646",
  "\u0647",
  "\u0648",
  "\u064a",
  "\u06ba",
  "a",
  "i",
  "u",
  "aa",
  "ii",
  "uu",
  "<foreign>",
];
const A = [
  [23, 31, 4, 31, 3, 31], // A0
  [25, 34], // A1: a short word
  [19, 31, 24, 32, 25, 31], // A2
  [11, 32, 24, 32, 25, 31], // A3: its third sound is the third sound of A2
];
const B = [
  [13, 32, 24, 31, 19, 31], // B0: its third sound is the third sound of A2
  [26, 31, 15, 31, 11, 31], // B1
];
const refOf = (key: string, ws: number[][]) => ({
  ayahKey: key,
  units: ws.flat(),
  words: ws.flatMap((w, i) => w.map(() => i)),
  wordCount: ws.length,
});
const mk = (key: string, n: number, text: string): Ayah =>
  ({
    key,
    globalNumber: n,
    surahNumber: 21,
    surahNameArabic: "x",
    surahNameEnglish: "x",
    ayahNumber: n,
    juz: 17,
    text,
  }) as Ayah;
const ayahs = [
  mk("21:5", 5, "\u0643\u062a\u0628 \u0645\u0627 \u0639\u0644\u0645 \u0631\u062d\u0645"),
  mk("21:6", 6, "\u0633\u0644\u0639 \u0646\u0635\u0631"),
];
const reference = [refOf("21:5", A), refOf("21:6", B)];

const run = (heard: number[]): UnitRun => ({
  vocab,
  blankId: 0,
  wordBarId: 1,
  reference,
  heard: heard.map((id) => ({ id, confidence: 0.99 })),
});
const live = (heard: number[], minEnd = 0) =>
  unitDiffToEvidence(ayahs, run(heard), 0, { openEnd: true, minEnd });
/** Reads the learner's progress after `heard`, as the live round does between updates. */
const progress = (heard: number[]) => live(heard).frontier;

const allOfA = A.flat();
const upToA2 = [...A[0]!, ...A[1]!, ...A[2]!];

describe("live: going on is the starting guess, going back needs a clear reason", () => {
  it("does not take two wrong sounds at the first word of an ayah for a word read again", () => {
    // B0 starts with two other sounds, then its own third sound: the same three sounds start A2.
    const fragment = [19, 31, 24];
    const r = live([...allOfA, ...fragment], progress(allOfA));
    expect(r.attempts).toHaveLength(1);
    expect(r.rereading).toEqual([]);
  });

  it("does not take two wrong sounds in the middle of an ayah for a word read again", () => {
    const fragment = [19, 31, 24]; // A3 starts 11, 32, 24: two sounds wrong
    const r = live([...upToA2, ...fragment], progress(upToA2));
    expect(r.attempts).toHaveLength(1);
    expect(r.rereading).toEqual([]);
  });

  it("still takes a whole earlier word read again, right, for a re-read", () => {
    const r = live([...upToA2, ...A[2]!], progress(upToA2));
    expect(r.attempts.length).toBeGreaterThan(1);
  });

  it("still takes a short whole word read again for a re-read, even where going on is nearly as cheap", () => {
    // Going on would cost only two substitutions at the first word of the next ayah; the whole word is read again.
    const r = live([...allOfA, ...A[1]!], progress(allOfA));
    expect(r.attempts.length).toBeGreaterThan(1);
  });

  it("leaves the learner's first reading of a wrong word as it was judged", () => {
    const wrongA2 = [19, 31, 20, 32, 25, 31]; // one sound wrong
    const before = [...A[0]!, ...A[1]!, ...wrongA2];
    const r = live([...before, ...A[2]!], progress(before));
    expect(r.blocked).toEqual([{ ayahIndex: 0, wordIndex: 2 }]);
  });
});
