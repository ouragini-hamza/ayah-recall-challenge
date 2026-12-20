import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import type { Posteriors } from "./ctc";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";
import { applyWordReadout, DEFAULT_TAU } from "./word-readout";

// An-Nahl 16:59 as a real capture: vocabulary, expected sounds and the word of each sound.
const vocab = [
  "<blk>", "|", "ء", "ب", "ت", "ث", "ج", "ح", "خ", "د", "ذ", "ر", "ز", "س", "ش", "ص", "ض", "ط", "ظ", "ع",
  "غ", "ف", "ق", "ك", "ل", "م", "ن", "ه", "و", "ي", "ں", "a", "i", "u", "aa", "ii", "uu", "<foreign>",
];
const units = [
  29, 31, 4, 31, 28, 34, 11, 34, 1, 25, 32, 26, 31, 1, 24, 22, 31, 28, 25, 32, 1, 25, 32, 30, 1,
  13, 36, 2, 32, 1, 25, 34, 1, 3, 33, 14, 32, 11, 31, 1, 3, 32, 27, 35, 1, 2, 31, 29, 33, 25, 13,
  32, 23, 33, 27, 36, 1, 19, 31, 24, 34, 1, 27, 36, 26, 32, 26, 1, 2, 31, 25, 1, 29, 31, 9, 33,
  13, 33, 27, 36, 1, 21, 32, 1, 4, 33, 11, 34, 3, 32, 1, 2, 31, 24, 34, 1, 13, 34, 2, 31, 1, 25,
  34, 1, 29, 31, 7, 23, 33, 25, 36, 26,
];
const words = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5,
  5, 6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 10,
  10, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12, 12, 12, 12, 12, 12, 13, 13, 13, 14, 14, 14,
  14, 14, 14, 14, 15, 15, 15, 15, 15, 16, 16, 16, 16, 16, 17, 17, 17, 18, 18, 18, 18, 18, 18, 18,
  18,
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
const said = (a: number, b: number) =>
  units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);

const UU = vocab.indexOf("uu");
const II = vocab.indexOf("ii");
const I = vocab.indexOf("i");
const U = vocab.indexOf("u");

/**
 * Word 4 (سُوٓءِ) is س uu ء i. `heard` is what the model decoded for it; `strength` is how firmly the audio holds
 * each wrong sound, and `keeps` how much the expected sound there keeps. Sounds that are not wrong are sharp.
 */
function take(heardWord: number[], strength: number, keeps = 0.04, weakAfter?: { id: number; p: number }) {
  const expectedWord = said(4, 4);
  const heard = [...said(0, 3), ...heardWord, ...said(5, 10)];
  const run: UnitRun = {
    vocab,
    blankId: 0,
    wordBarId: 1,
    reference,
    heard: heard.map((id) => ({ id, confidence: 0.99 })),
  };
  const classes = vocab.length;
  const rows: number[] = [];
  const push = (label: number, p: number, other?: number, q = 0) => {
    const r = new Array<number>(classes).fill(Math.log(0.001 / (classes - 1)));
    r[label] = Math.log(p);
    if (other !== undefined) r[other] = Math.log(q);
    rows.push(...r);
  };
  push(0, 0.999);
  const sound = (id: number, expectedId?: number) => {
    const wrong = expectedId !== undefined && expectedId !== id;
    // Peaky, like the model: a wrong sound sits in one frame; a sure sound is held for three.
    if (wrong) push(id, strength, expectedId, keeps);
    else for (let i = 0; i < 3; i++) push(id, 0.999);
    push(0, 0.999);
  };
  for (const id of said(0, 3)) sound(id);
  heardWord.forEach((id, k) => sound(id, expectedWord[k]));
  // A sound the model did not decode, but the audio still holds this much of.
  if (weakAfter) {
    push(0, 1 - weakAfter.p - 0.01, weakAfter.id, weakAfter.p);
    push(0, 0.999);
  }
  for (const id of said(5, 10)) sound(id);
  const post: Posteriors = { frames: rows.length / classes, classes, values: rows };
  const base = unitDiffToEvidence([ayah], run, 0);
  return applyWordReadout([ayah], base, run, { logProbs: post, inter1: post }, { tau: DEFAULT_TAU.general })!;
}
const flagged = (out: ReturnType<typeof take>) =>
  out.evidence[0]!.issues.filter((issue) => issue.category !== "omitted");

describe("a word the model decoded with several wrong sounds", () => {
  it("is flagged when each wrong vowel alone is too weak but together they are clear", () => {
    // uu read as ii, and i read as u: each one alone is worth about 3 nats, the pair about 6.
    const out = take([said(4, 4)[0]!, II, said(4, 4)[2]!, U], 0.93);
    expect(flagged(out)).toHaveLength(1);
    expect(out.scores.get("0:4")!.best!.kind).toBe("decoded");
    expect(out.scores.get("0:4")!.score).toBeGreaterThanOrEqual(DEFAULT_TAU.general);
    expect(flagged(out)[0]!.explanation).toContain("الصواب");
    expect(out.mistakes.some((m) => m.kind === "substituted")).toBe(true);
  });

  it("is only shown to review (not a mistake) when just one wrong vowel is that weak", () => {
    const out = take([said(4, 4)[0]!, II, said(4, 4)[2]!, I], 0.93);
    expect(flagged(out)).toHaveLength(1);
    expect(flagged(out)[0]!.reviewNeeded).toBe(true);
    expect(out.mistakes.some((m) => m.kind === "substituted")).toBe(false);
  });

  it("is not flagged when the model only dropped sounds the audio still holds (not wrong ones)", () => {
    // The final vowel was not decoded, but the audio keeps nearly half of it: a peaky drop, not a mistake.
    const out = take(said(4, 4).slice(0, 3), 0.999, 0.04, { id: I, p: 0.45 });
    expect(flagged(out)).toEqual([]);
  });

  it("does nothing for a word read as expected", () => {
    const out = take(said(4, 4), 0.999);
    expect(flagged(out)).toEqual([]);
    expect(UU).toBeGreaterThan(0);
  });
});
