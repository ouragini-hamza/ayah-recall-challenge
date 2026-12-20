import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import type { Posteriors } from "./ctc";
import { HeadAccumulator, judgeLive } from "./live-judge";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";
import { applyWordReadout, DEFAULT_TAU, REVIEW_FLOOR } from "./word-readout";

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
const II = vocab.indexOf("ii");
const I = vocab.indexOf("i");
const U = vocab.indexOf("u");

/**
 * Words 0..`last` are read; word 4 (سُوٓءِ, س uu ء i) is read with the vowels given: each wrong vowel sits in one frame
 * with `strength` and the expected vowel keeps `keeps` there.
 */
function build(last: number, heardWord: number[], strength: number, keeps = 0.04) {
  const expectedWord = said(4, 4);
  const heard = [...said(0, 3), ...heardWord, ...said(5, last)];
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
    if (wrong) push(id, strength, expectedId, keeps);
    else for (let i = 0; i < 3; i++) push(id, 0.999);
    push(0, 0.999);
  };
  for (const id of said(0, 3)) sound(id);
  heardWord.forEach((id, k) => sound(id, expectedWord[k]));
  for (const id of said(5, last)) sound(id);
  const post: Posteriors = { frames: rows.length / classes, classes, values: rows };
  return { run, post };
}
function judge(last: number, heardWord: number[], strength: number, options: { live?: boolean; keeps?: number } = {}) {
  const { run, post } = build(last, heardWord, strength, options.keeps);
  const base = unitDiffToEvidence([ayah], run, 0, { openEnd: options.live === true });
  return applyWordReadout(
    [ayah],
    base,
    run,
    { logProbs: post, inter1: post },
    { tau: DEFAULT_TAU.general, ...(options.live ? { live: true } : {}) },
  )!;
}
const marks = (out: ReturnType<typeof judge>) =>
  out.evidence[0]!.issues.filter((issue) => issue.category !== "omitted");
const two = [said(4, 4)[0]!, II, said(4, 4)[2]!, U]; // two wrong vowels: about 6 nats together
const one = [said(4, 4)[0]!, II, said(4, 4)[2]!, I]; // one wrong vowel: about 3 nats

describe("a word between the review floor and the threshold is shown to review", () => {
  it("is grey and not a mistake", () => {
    const out = judge(10, one, 0.93);
    const score = out.scores.get("0:4")!.score;
    expect(score).toBeGreaterThanOrEqual(REVIEW_FLOOR);
    expect(score).toBeLessThan(DEFAULT_TAU.general);
    expect(marks(out)).toHaveLength(1);
    expect(marks(out)[0]!.reviewNeeded).toBe(true);
    expect(marks(out)[0]!.explanation).toContain("غير مؤكد");
    expect(out.mistakes.some((m) => m.kind === "substituted")).toBe(false);
  });

  it("is red above the threshold, and counted", () => {
    const out = judge(10, two, 0.93);
    expect(marks(out)).toHaveLength(1);
    expect(marks(out)[0]!.reviewNeeded).toBe(false);
    expect(out.mistakes.some((m) => m.kind === "substituted")).toBe(true);
  });

  it("shows nothing for a word read as expected", () => {
    const out = judge(10, said(4, 4), 0.999);
    expect(marks(out)).toEqual([]);
  });
});

describe("live: a red judgement waits for the next word", () => {
  it("shows the last word said to review while its score reaches the threshold but may still move", () => {
    const out = judge(4, two, 0.93, { live: true }); // word 4 is the last word said
    expect(out.scores.get("0:4")!.score).toBeGreaterThanOrEqual(DEFAULT_TAU.general);
    expect(marks(out)).toHaveLength(1);
    expect(marks(out)[0]!.reviewNeeded).toBe(true);
    expect(out.mistakes.some((m) => m.kind === "substituted")).toBe(false);
  });

  it("turns it red once the next word has been said", () => {
    const out = judge(5, two, 0.93, { live: true });
    expect(marks(out)).toHaveLength(1);
    expect(marks(out)[0]!.reviewNeeded).toBe(false);
  });

  it("is red at once when the evidence is far above the threshold", () => {
    const out = judge(4, two, 0.999, { live: true, keeps: 0.0001 });
    expect(out.scores.get("0:4")!.score).toBeGreaterThanOrEqual(1.5 * DEFAULT_TAU.general);
    expect(marks(out)[0]!.reviewNeeded).toBe(false);
  });

  it("never holds the learner up for a word only shown to review", () => {
    const { run, post } = build(8, one, 0.93);
    const heads = new HeadAccumulator();
    const chunk = { frames: post.frames, classes: post.classes, frameMs: 40, values: post.values };
    heads.add(chunk, chunk, post.frames);
    const out = judgeLive([ayah], run, 0, heads, null, post.frames * 40);
    expect(out.faulty).not.toContain("0:4");
    expect(out.blocked).toEqual([]);
    expect(out.evidence[0]!.issues.some((issue) => issue.reviewNeeded && issue.wordSpan.start === 4)).toBe(true);
  });
});
