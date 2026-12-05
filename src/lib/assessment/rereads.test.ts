import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import type { Posteriors } from "./ctc";
import { HeadAccumulator, judgeLive } from "./live-judge";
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

/** Synthetic audio: each token fills three frames, with a blank frame between tokens. */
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

const said = (a: number, b: number) =>
  units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);
const slip = (a: number) => said(a, a).map((id, k) => (k === 0 ? 3 : id)); // first letter wrong
/** A different word said in the place of word 3 (م ِ ن): three clear sounds, none of them its own. */
const otherWord = [3, 33, 4];

const closed = (heard: number[]) => unitDiffToEvidence([ayah], run(heard), 0);
const live = (heard: number[], minEnd = 0) =>
  unitDiffToEvidence([ayah], run(heard), 0, { openEnd: true, minEnd });
const issueWords = (r: ReturnType<typeof closed>) =>
  r.evidence[0]!.issues.filter((i) => i.category !== "omitted").map((i) => i.wordSpan.start);
const liveHeads = (heard: number[]) => {
  const post = audio(heard, vocab.length);
  const part = { frames: post.frames, classes: post.classes, frameMs: 40, values: post.values };
  const acc = new HeadAccumulator();
  acc.add(part, part, post.frames);
  return judgeLive([ayah], run(heard), 0, acc, null, post.frames * 40);
};

describe("a word is judged once, by its first complete reading", () => {
  it("keeps a word right when it is read again and the second reading is wrong", () => {
    // Words 0-6 right, then back to word 3 with a slip, then on.
    const r = closed([...said(0, 6), ...slip(3), ...said(7, 8)]);
    expect(r.attempts.length).toBeGreaterThan(1);
    expect(issueWords(r)).not.toContain(3);
  });

  it("keeps a word wrong when it is read again and the second reading is right", () => {
    const r = closed([...said(0, 2), ...slip(3), ...said(3, 7)]);
    expect(issueWords(r)).toContain(3);
  });

  it("shows no mistakes in words that were read right when the learner goes back and reads on", () => {
    const r = live([...said(0, 7), ...said(3, 4)]);
    expect(r.evidence[0]!.issues).toEqual([]);
    expect(r.blocked).toEqual([]);
  });
});

describe("a re-read is recognised, not judged again", () => {
  it("names the word being read again, not the whole stretch", () => {
    const r = live([...said(0, 5), ...said(3, 4)]);
    expect(r.rereading.map((w) => w.wordIndex)).toEqual([4]);
  });

  it("lists nothing when the learner only goes forward", () => {
    expect(live(said(0, 5)).rereading).toEqual([]);
  });

  it("keeps the learner's progress while they read an earlier part again", () => {
    const before = live(said(0, 7));
    const after = live([...said(0, 7), ...said(3, 4)], before.frontier);
    expect(after.frontier).toBeGreaterThanOrEqual(before.frontier);
    expect(after.reached[0]).toBe(before.reached[0]);
  });
});

describe("a different word in the place of the right one", () => {
  it("is a wrong word, not noise: it is held back live", () => {
    const r = live([...said(0, 2), ...otherWord]);
    expect(r.blocked).toEqual([{ ayahIndex: 0, wordIndex: 3 }]);
    expect(r.revealedUntil[0]).toBe(3);
  });

  it("is also held back when judged with the calibrated readout", () => {
    const r = liveHeads([...said(0, 2), ...otherWord]);
    expect(r.method).toBe("readout");
    expect(r.blocked).toEqual([{ ayahIndex: 0, wordIndex: 3 }]);
  });

  it("is flagged in the final judgement even where the readout alone would not", () => {
    const heard = [...said(0, 2), ...otherWord, ...said(4, 8)];
    const base = unitDiffToEvidence([ayah], run(heard), 0);
    const post = audio(heard, vocab.length);
    const out = applyWordReadout(
      [ayah],
      base,
      run(heard),
      { logProbs: post, inter1: post },
      { tau: DEFAULT_TAU.general },
    );
    expect(out!.evidence[0]!.issues.map((i) => i.wordSpan.start)).toContain(3);
  });

  it("still ignores one or two stray sounds after the last word", () => {
    const r = live([...said(0, 4), 20, 36]);
    expect(r.blocked).toEqual([]);
    expect(r.reached[0]).toBe(5);
  });
});

describe("the mark for a word read again moves with the learner", () => {
  const judged = (heard: number[]) => {
    const post = audio(heard, vocab.length);
    const part = { frames: post.frames, classes: post.classes, frameMs: 40, values: post.values };
    const acc = new HeadAccumulator();
    acc.add(part, part, post.frames);
    return judgeLive([ayah], run(heard), 0, acc, null, post.frames * 40);
  };

  it("marks only the word being read now, not the whole stretch", () => {
    expect(judged([...said(0, 7), ...said(3, 4)]).rereading.map((w) => w.wordIndex)).toEqual([4]);
    expect(judged([...said(0, 7), ...said(3, 3)]).rereading.map((w) => w.wordIndex)).toEqual([3]);
  });

  it("marks nothing once the learner is past where they had got to", () => {
    expect(judged([...said(0, 5), ...said(3, 8)]).rereading).toEqual([]);
  });

  it("marks nothing when the ayah is finished", () => {
    expect(judged([...said(0, 18), ...said(16, 18)]).rereading).toEqual([]);
  });

  it("marks nothing when the learner only reads forward", () => {
    expect(judged(said(0, 6)).rereading).toEqual([]);
  });
});

describe("a wrong word that is read again right", () => {
  // Word 6 (ب ُ ش ِّ ر َ) said as a different word of the same length: three of its sounds are other sounds.
  const wrong6 = [20, 33, 15, 32, 12, 31];
  const issues = (r: ReturnType<typeof liveHeads>) =>
    r.evidence[0]!.issues.map((i) => i.wordSpan.start);
  const held = [{ ayahIndex: 0, wordIndex: 6 }];

  it("is held back while the learner has not read it again", () => {
    const r = liveHeads([...said(0, 5), ...wrong6]);
    expect(r.blocked).toEqual(held);
  });

  it("is shown red, and no longer holds the learner back, once read again right", () => {
    const r = liveHeads([...said(0, 5), ...wrong6, ...said(6, 6)]);
    expect(issues(r)).toContain(6);
    expect(r.blocked).toEqual([]);
    expect(r.revealedUntil[0]).toBeGreaterThan(6);
  });

  it("is still held back when it is read again wrongly", () => {
    const r = liveHeads([...said(0, 5), ...wrong6, ...wrong6]);
    expect(r.blocked).toEqual(held);
  });

  it("is still held back while the second reading is only half said", () => {
    const r = liveHeads([...said(0, 5), ...wrong6, ...said(6, 6).slice(0, 3)]);
    expect(r.blocked).toEqual(held);
  });
});

describe("recitation that goes on past the end of the passage", () => {
  // The learner finishes the passage right and keeps going: more words, some like words of the passage.
  const onwards = [27, 34, 4, 36, 3, 11, 27, 34, 26, 23, 33, 25];
  const beyond: Record<string, number[]> = {
    "a short run": onwards,
    "a long run with words of the passage": [...said(5, 9), ...said(12, 13), ...onwards],
    "a longer run with words of the passage": [...said(0, 3), ...said(7, 12), ...onwards],
  };

  for (const [label, extra] of Object.entries(beyond)) {
    it(`does not change how the passage itself was read: ${label}`, () => {
      const heard = [...said(0, 18), ...extra];
      const base = closed(heard);
      const post = audio(heard, vocab.length);
      const out = applyWordReadout(
        [ayah],
        base,
        run(heard),
        { logProbs: post, inter1: post },
        { tau: DEFAULT_TAU.general },
      );
      expect(out!.evidence[0]!.issues).toEqual([]);
      expect(base.wordsMeta.every((m) => m.status === "recited")).toBe(true);
      expect(base.wordsMeta[18]!.heardNames.join("")).toBe(
        said(18, 18)
          .map((id) => vocab[id])
          .join(""),
      );
    });
  }

  it("still marks a word wrong that was read wrongly before the learner went on", () => {
    const heard = [...said(0, 3), ...slip(4), ...said(5, 18), ...onwards];
    expect(issueWords(closed(heard))).toContain(4);
  });
});
