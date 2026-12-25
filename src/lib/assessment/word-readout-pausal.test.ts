import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import type { Posteriors } from "./ctc";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";
import { applyWordReadout, DEFAULT_TAU, PAUSE_FRAMES, pausalFormOf } from "./word-readout";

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
const soundOf = (name: string) => vocab.indexOf(name);
const nameOf = (id: number) => vocab[id] ?? "";
const idOf = (sound: string) => (vocab.indexOf(sound) >= 0 ? vocab.indexOf(sound) : undefined);

describe("pausalFormOf: how a word is recited when the learner stops on it", () => {
  const ids = (...sounds: string[]) => sounds.map(soundOf);
  const names = (list: number[] | null) => list?.map(nameOf).join(" ") ?? null;

  it("turns a tanween on fatha into a long alef", () => {
    // مَالًا: م aa ل a ں
    expect(names(pausalFormOf(ids("م", "aa", "ل", "a", "ں"), "مَالًۭا", nameOf, idOf))).toBe("م aa ل aa");
  });

  it("does the same when the tanween was assimilated into the next word (only the fatha is left)", () => {
    // فَسَادًا before و: ف a س aa د a
    expect(names(pausalFormOf(ids("ف", "a", "س", "aa", "د", "a"), "فَسَادًۭا", nameOf, idOf))).toBe("ف a س aa د aa");
  });

  it("drops a tanween on kasra or damma", () => {
    expect(names(pausalFormOf(ids("ه", "uu", "ن", "i", "ن"), "هُونٍ", nameOf, idOf))).toBe("ه uu ن");
    expect(names(pausalFormOf(ids("ث", "a", "م", "a", "ر", "u", "ں"), "ثَمَرٌۭ", nameOf, idOf))).toBe("ث a م a ر");
  });

  it("drops a final short vowel", () => {
    expect(names(pausalFormOf(ids("ر", "a", "ب", "i", "ك", "a"), "رَبِّكَ", nameOf, idOf))).toBe("ر a ب i ك");
  });

  it("has no pausal form for a word ending in taa marbuta or in a long vowel", () => {
    expect(pausalFormOf(ids("ر", "a", "ح", "م", "a", "ت", "u"), "رَحْمَةُ", nameOf, idOf)).toBeNull();
    expect(pausalFormOf(ids("ق", "aa", "ل", "uu"), "قَالُوا۟", nameOf, idOf)).toBeNull();
  });
});

/**
 * Words 0..11 read right, except word 10 (هُونٍ, ه uu ن i ن), which is read as stopped on: ه uu ن. `pauseFrames`
 * blank frames follow it before the next word.
 */
function take(pauseFrames: number) {
  const word9 = said(10, 10).slice(0, 3);
  const heard = [...said(0, 9), ...word9, ...said(11, 11)];
  const run: UnitRun = {
    vocab,
    blankId: 0,
    wordBarId: 1,
    reference,
    heard: heard.map((id) => ({ id, confidence: 0.99 })),
  };
  const classes = vocab.length;
  const rows: number[] = [];
  const push = (label: number) => {
    const r = new Array<number>(classes).fill(Math.log(0.001 / (classes - 1)));
    r[label] = Math.log(0.999);
    rows.push(...r);
  };
  push(0);
  const sound = (id: number) => {
    for (let i = 0; i < 3; i++) push(id);
    push(0);
  };
  for (const id of said(0, 9)) sound(id);
  for (const id of word9) sound(id);
  for (let i = 0; i < pauseFrames; i++) push(0);
  for (const id of said(11, 11)) sound(id);
  const post: Posteriors = { frames: rows.length / classes, classes, values: rows };
  const base = unitDiffToEvidence([ayah], run, 0);
  return applyWordReadout([ayah], base, run, { logProbs: post, inter1: post }, { tau: DEFAULT_TAU.general })!;
}
const marks = (out: ReturnType<typeof take>) =>
  out.evidence[0]!.issues.filter((issue) => issue.category !== "omitted");

describe("a word the learner stopped on is judged against its pausal form", () => {
  it("is not marked when a pause follows and it was read in the pausal form", () => {
    const out = take(PAUSE_FRAMES + 8);
    expect(out.scores.get("0:10")!.pausal).toBe(true);
    expect(marks(out)).toEqual([]);
  });

  it("is marked when no pause follows: the final sounds were simply not said", () => {
    const out = take(0);
    expect(out.scores.get("0:10")!.pausal).toBeUndefined();
    expect(marks(out).length).toBeGreaterThan(0);
  });

  it("is still marked for a real mistake in the pausal form", () => {
    // Stopped on, but the first consonant of the word is wrong.
    const word9 = said(10, 10).slice(0, 3);
    const wrong = [soundOf("ب"), ...word9.slice(1)];
    const heard = [...said(0, 9), ...wrong, ...said(11, 11)];
    const run: UnitRun = {
      vocab,
      blankId: 0,
      wordBarId: 1,
      reference,
      heard: heard.map((id) => ({ id, confidence: 0.99 })),
    };
    const classes = vocab.length;
    const rows: number[] = [];
    const push = (label: number) => {
      const r = new Array<number>(classes).fill(Math.log(0.001 / (classes - 1)));
      r[label] = Math.log(0.999);
      rows.push(...r);
    };
    push(0);
    const sound = (id: number) => {
      for (let i = 0; i < 3; i++) push(id);
      push(0);
    };
    for (const id of said(0, 9)) sound(id);
    for (const id of wrong) sound(id);
    for (let i = 0; i < PAUSE_FRAMES + 8; i++) push(0);
    for (const id of said(11, 11)) sound(id);
    const post: Posteriors = { frames: rows.length / classes, classes, values: rows };
    const base = unitDiffToEvidence([ayah], run, 0);
    const out = applyWordReadout([ayah], base, run, { logProbs: post, inter1: post }, { tau: DEFAULT_TAU.general })!;
    expect(out.evidence[0]!.issues.some((issue) => issue.category !== "omitted" && issue.wordSpan.start === 11)).toBe(true);
  });
});
