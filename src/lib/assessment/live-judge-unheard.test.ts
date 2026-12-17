import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import type { Posteriors } from "./ctc";
import { HeadAccumulator, judgeLive } from "./live-judge";
import type { UnitRun } from "./unit-diff";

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
const said = (a: number, b: number) =>
  units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);

function audio(tokens: readonly number[], classes: number): Posteriors {
  const rows: number[] = [];
  const push = (label: number) => {
    const row = new Array<number>(classes).fill(Math.log(0.001 / (classes - 1)));
    row[label] = Math.log(0.999);
    rows.push(...row);
  };
  push(0);
  for (const t of tokens) {
    for (let i = 0; i < 3; i++) push(t);
    push(0);
  }
  return { frames: rows.length / classes, classes, values: rows };
}

/** Live judging of a take in which `heard` is everything that was decoded (as clear audio). */
function live(heard: number[]) {
  const run: UnitRun = {
    vocab,
    blankId: 0,
    wordBarId: 1,
    reference: [{ ayahKey: "16:59", units, words, wordCount: 19 }],
    heard: heard.map((id) => ({ id, confidence: 0.99 })),
  };
  const post = audio(heard, vocab.length);
  const heads = new HeadAccumulator();
  const chunk = { frames: post.frames, classes: post.classes, frameMs: 40, values: post.values };
  heads.add(chunk, chunk, post.frames);
  return judgeLive([ayah], run, 0, heads, null, post.frames * 40);
}
const omittedIssue = (out: ReturnType<typeof live>) =>
  out.evidence[0]!.issues.find((issue) => issue.category === "omitted");

describe("live: words nothing was heard for, between recited words", () => {
  it("shows one such word for review, grey, and does not count or hold it back", () => {
    const out = live([...said(0, 3), ...said(5, 10)]); // word 4 missing
    expect(out.method).toBe("readout");
    expect(out.faulty).not.toContain("0:4");
    expect(out.blocked).toEqual([]);
    expect(omittedIssue(out)?.reviewNeeded).toBe(true);
  });

  it("does the same for a short run of them", () => {
    const out = live([...said(0, 3), ...said(6, 10)]); // words 4 and 5 missing
    expect(out.faulty).not.toContain("0:4");
    expect(out.faulty).not.toContain("0:5");
    expect(omittedIssue(out)?.reviewNeeded).toBe(true);
  });

  it("keeps a long run red: that many words in a row were skipped, not missed", () => {
    const out = live([...said(0, 1), ...said(6, 10)]); // words 2 to 5 missing
    expect(out.faulty).toEqual(expect.arrayContaining(["0:2", "0:3", "0:4", "0:5"]));
    expect(omittedIssue(out)?.reviewNeeded).toBe(false);
  });

  it("keeps a word red when nothing recited follows it", () => {
    const out = live(said(0, 3)); // word 4 and later not said yet
    expect(out.evidence[0]!.issues.every((issue) => issue.reviewNeeded === false)).toBe(true);
  });
});
