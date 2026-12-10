import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import type { Posteriors } from "./ctc";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";
import { applyWordReadout, DEFAULT_TAU } from "./word-readout";

// Real TajweedFormer capture of a learner reciting An-Nahl 16:59 (vocabulary, expected units, heard sounds).
const vocab = [
  "<blk>",
  "|",
  "ء",
  "ب",
  "ت",
  "ث",
  "ج",
  "ح",
  "خ",
  "د",
  "ذ",
  "ر",
  "ز",
  "س",
  "ش",
  "ص",
  "ض",
  "ط",
  "ظ",
  "ع",
  "غ",
  "ف",
  "ق",
  "ك",
  "ل",
  "م",
  "ن",
  "ه",
  "و",
  "ي",
  "ں",
  "a",
  "i",
  "u",
  "aa",
  "ii",
  "uu",
  "<foreign>",
];
const units = [
  29, 31, 4, 31, 28, 34, 11, 34, 1, 25, 32, 26, 31, 1, 24, 22, 31, 28, 25, 32, 1, 25, 32, 30, 1, 13,
  36, 2, 32, 1, 25, 34, 1, 3, 33, 14, 32, 11, 31, 1, 3, 32, 27, 35, 1, 2, 31, 29, 33, 25, 13, 32,
  23, 33, 27, 36, 1, 19, 31, 24, 34, 1, 27, 36, 26, 32, 26, 1, 2, 31, 25, 1, 29, 31, 9, 33, 13, 33,
  27, 36, 1, 21, 32, 1, 4, 33, 11, 34, 3, 32, 1, 2, 31, 24, 34, 1, 13, 34, 2, 31, 1, 25, 34, 1, 29,
  31, 7, 23, 33, 25, 36, 26,
];
const words = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5,
  6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 10, 10, 10,
  10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12, 12, 12, 12, 12, 12, 13, 13, 13, 14, 14, 14, 14, 14,
  14, 14, 15, 15, 15, 15, 15, 16, 16, 16, 16, 16, 17, 17, 17, 18, 18, 18, 18, 18, 18, 18, 18,
];

const ayah: Ayah = {
  key: "16:59",
  globalNumber: 2000,
  surahNumber: 16,
  surahNameArabic: "النحل",
  surahNameEnglish: "An-Nahl",
  ayahNumber: 59,
  juz: 14,
  text: "يَتَوَٰرَىٰ مِنَ ٱلْقَوْمِ مِن سُوٓءِ مَا بُشِّرَ بِهِۦٓ ۚ أَيُمْسِكُهُۥ عَلَىٰ هُونٍ أَمْ يَدُسُّهُۥ فِى ٱلتُّرَابِ ۗ أَلَا سَآءَ مَا يَحْكُمُونَ",
};
const reference = [{ ayahKey: "16:59", units, words, wordCount: 19 }];
const run = (heard: number[]): UnitRun => ({
  vocab,
  blankId: 0,
  wordBarId: 1,
  reference,
  heard: heard.map((id) => ({ id, confidence: 0.99 })),
});

/** Audio where each sound has its own strength: how much of its three frames the sound holds against blank. */
function audio(tokens: readonly { id: number; strength: number }[], classes: number): Posteriors {
  const rows: number[] = [];
  const push = (label: number, strength: number) => {
    const rest = 1 - strength;
    const row = new Array<number>(classes).fill(Math.log(0.001 / (classes - 1)));
    row[0] = Math.log(label === 0 ? 0.999 : Math.max(rest - 0.001, 1e-6));
    row[label] = Math.log(label === 0 ? 0.999 : strength);
    rows.push(...row);
  };
  push(0, 1);
  for (const t of tokens) {
    for (let i = 0; i < 3; i++) push(t.id, t.strength);
    push(0, 1);
  }
  return { frames: rows.length / classes, classes, values: rows };
}

const said = (a: number, b: number) =>
  units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);
const clear = (ids: number[]) => ids.map((id) => ({ id, strength: 0.999 }));
const faint = (ids: number[]) => ids.map((id) => ({ id, strength: 0.3 }));
const absent = (ids: number[]) => ids.map((id) => ({ id, strength: 0.001 }));

/**
 * The model decodes only the last two sounds of word 4 (the greedy reading drops the first ones), and the audio
 * holds the first sounds either faintly (they were said, softly, after a pause) or not at all (not said).
 */
function judge(firstSounds: (ids: number[]) => { id: number; strength: number }[]) {
  const word = said(4, 4);
  const heard = [...said(0, 3), ...word.slice(2), ...said(5, 8)];
  const base = unitDiffToEvidence([ayah], run(heard), 0);
  const post = audio(
    [
      ...clear(said(0, 3)),
      ...firstSounds(word.slice(0, 2)),
      ...clear(word.slice(2)),
      ...clear(said(5, 8)),
    ],
    vocab.length,
  );
  const out = applyWordReadout(
    [ayah],
    base,
    run(heard),
    { logProbs: post, inter1: post },
    { tau: DEFAULT_TAU.general },
  );
  return {
    meta: base.wordsMeta.find((m) => m.refWord === 4)!,
    completeAttempt: base.attempts.flat().some((part) => part.refWord === 4 && part.complete),
    flagged: out!.evidence[0]!.issues.map((i) => i.wordSpan.start),
  };
}

describe("a word whose first sounds were said softly", () => {
  it("is not flagged when the audio still holds its first sounds", () => {
    const r = judge(faint);
    expect(r.meta.status).toBe("recited");
    expect(r.meta.mismatch).toBeGreaterThanOrEqual(0.5);
    expect(r.flagged).not.toContain(r.meta.wordIndex);
  });

  it("does not issue a word-level candidate when the decoded attempt lacks the word's first sounds", () => {
    const r = judge(absent);
    expect(r.completeAttempt).toBe(false);
    expect(r.flagged).not.toContain(r.meta.wordIndex);
  });
});
