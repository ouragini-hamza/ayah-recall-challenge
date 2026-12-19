import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import { mapAlignedCorrections } from "./corrections";
import type { Posteriors } from "./ctc";
import { HeadAccumulator, judgeLive } from "./live-judge";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";
import {
  alphabetFrom,
  applyWordReadout,
  DEFAULT_TAU,
  WORD_ERROR_THRESHOLD,
  EDIT_THRESHOLDS,
  classifyEditScore,
  thresholdForEdit,
  editsOf,
  readCalibration,
  scoreWords,
  DEFAULT_FUSION,
  type WordScore,
} from "./word-readout";

/** Synthetic audio: each token fills `width` frames, with a blank frame between tokens. */
function audio(tokens: readonly number[], classes: number, width = 3, sharp = 0.999): Posteriors {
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

describe("editsOf", () => {
  const toy = ["<blk>", "|", "ب", "ت", "ك", "a", "i", "aa"];
  const al = alphabetFrom(toy, 0, 1);

  it("builds the consonant and vowel alphabets without blank, bar or specials", () => {
    expect(al.consonants).toEqual([2, 3, 4]);
    expect(al.vowels).toEqual([5, 6, 7]);
  });

  it("lists substitutions, deletions and vowel/consonant insertions", () => {
    const edits = editsOf([2, 5, 3], al, DEFAULT_FUSION); // ب a ت
    expect(edits.filter((e) => e.kind === "cons_sub")).toHaveLength(2 * 2); // 2 consonants x 2 other consonants
    expect(edits.filter((e) => e.kind === "vowel_sub")).toHaveLength(2);
    expect(edits.filter((e) => e.kind === "cons_del")).toHaveLength(2);
    expect(edits.filter((e) => e.kind === "vowel_del")).toHaveLength(1);
    // A vowel may only be inserted after a consonant that has none after it: the final ت.
    const inserts = edits.filter((e) => e.kind === "vowel_ins");
    expect(inserts).toHaveLength(3);
    expect(inserts.every((e) => e.from === 3)).toBe(true);
    const consonantInserts = edits.filter((e) => e.kind === "cons_ins");
    expect(consonantInserts.length).toBeGreaterThan(0);
    expect(consonantInserts.every((e) => e.to !== null && al.consonants.includes(e.to))).toBe(true);
    // A single-sound word is never emptied.
    expect(editsOf([2], al, DEFAULT_FUSION).some((e) => e.tokens.length === 0)).toBe(false);
  });

  it("uses the fusion weights: 0.5 for consonant substitution and deletion, 0.8 otherwise", () => {
    const edits = editsOf([2, 5, 3], al, DEFAULT_FUSION);
    expect(edits.find((e) => e.kind === "cons_sub")?.a).toBe(0.5);
    expect(edits.find((e) => e.kind === "cons_del")?.a).toBe(0.5);
    expect(edits.find((e) => e.kind === "vowel_sub")?.a).toBe(0.8);
    expect(edits.find((e) => e.kind === "vowel_ins")?.a).toBe(0.8);
  });
});

describe("per-edit thresholds", () => {
  it("uses a lower threshold for vowel deletions than for consonant edits", () => {
    expect(thresholdForEdit("vowel_del", "error")).toBe(1.5);
    expect(thresholdForEdit("cons_ins", "error")).toBe(3.8);
    expect(thresholdForEdit("cons_sub", "error")).toBe(4.5);
    expect(EDIT_THRESHOLDS.vowel_del.review).toBeLessThan(EDIT_THRESHOLDS.vowel_del.error);
  });

  it("shows weak evidence grey, strong evidence red, and below-review evidence green", () => {
    expect(classifyEditScore("vowel_del", 1.852)).toBe("error");
    expect(classifyEditScore("vowel_del", 1.2)).toBe("review");
    expect(classifyEditScore("vowel_del", 0.2)).toBe("match");
    expect(classifyEditScore("cons_ins", 4.281)).toBe("error");
    expect(classifyEditScore("cons_ins", 4.281, true)).toBe("review");
  });

  it("classifies the two recorded examples using their own edit scales", () => {
    // live-take-1797664367929: missing short vowel in أُكُلَهَا; ثَمَرٌ had a
    // stronger consonant-insertion candidate which dipped after its first peak.
    expect(1.852).toBeGreaterThan(thresholdForEdit("vowel_del", "error"));
    expect(4.281).toBeGreaterThan(thresholdForEdit("cons_ins", "error"));
  });
});

describe("readCalibration", () => {
  it("falls back to the published thresholds and weights", () => {
    expect(readCalibration(null, "general").tau).toBe(WORD_ERROR_THRESHOLD);
    expect(readCalibration(null, "strict").tau).toBe(WORD_ERROR_THRESHOLD);
    expect(readCalibration(null, "beginner").tau).toBe(WORD_ERROR_THRESHOLD);
    expect(readCalibration(undefined, "beginner").fusion.consSub).toBe(0.5);
  });
  it("prefers the model's own calibration", () => {
    const data = {
      fusion: { a: { cons_sub: 0.4, cons_del: 0.6, default: 0.7 }, clip: [-20, 20] },
      word: { presets: { general: { tau: 6.1 } } },
    };
    const c = readCalibration(data, "general");
    expect(c.tau).toBe(WORD_ERROR_THRESHOLD);
    expect(c.fusion).toEqual({ consSub: 0.4, consDel: 0.6, other: 0.7, clip: [-20, 20] });
  });
});

describe("scoreWords (synthetic audio)", () => {
  // ids: 0 blank, 1 bar, 2 ب, 3 ت, 4 ك, 5 س, 6 a, 7 i, 8 u, 9 aa
  const vocab = ["<blk>", "|", "ب", "ت", "ك", "س", "a", "i", "u", "aa"];
  const al = alphabetFrom(vocab, 0, 1);
  const expected = [
    [2, 6, 3, 6],
    [4, 7, 5, 8],
    [3, 9, 2, 6],
  ];
  const score = (spoken: number[][]) => {
    const post = audio(spoken.flat(), vocab.length);
    return scoreWords({ logProbs: post, inter1: post }, al, expected)!;
  };

  it("gives low scores to a flawless recitation", () => {
    for (const s of score(expected)) expect(s.score).toBeLessThan(1);
  });

  it("flags a different consonant in the right word only", () => {
    const [a, b, c] = score([expected[0]!, [4, 7, 2, 8], expected[2]!]);
    expect(b!.score).toBeGreaterThan(DEFAULT_TAU.general);
    expect(b!.best).toMatchObject({ kind: "cons_sub", from: 5, to: 2 });
    expect(a!.score).toBeLessThan(1);
    expect(c!.score).toBeLessThan(1);
  });

  it("flags a vowel of the wrong length", () => {
    const [, , c] = score([expected[0]!, expected[1]!, [3, 6, 2, 6]]);
    expect(c!.score).toBeGreaterThan(DEFAULT_TAU.general);
    expect(c!.best).toMatchObject({ kind: "vowel_sub", from: 9, to: 6 });
  });

  it("flags a vowel that was not said", () => {
    const [a] = score([[2, 3, 6], expected[1]!, expected[2]!]);
    expect(a!.score).toBeGreaterThan(DEFAULT_TAU.general);
    expect(a!.best?.kind).toBe("vowel_del");
  });

  it("flags an extra vowel after a consonant that has none", () => {
    const post = audio([2, 7, 3, 6, ...expected[1]!], vocab.length);
    const result = scoreWords({ logProbs: post, inter1: post }, al, [[2, 3, 6], expected[1]!])!;
    expect(result[0]!.score).toBeGreaterThan(DEFAULT_TAU.general);
    expect(result[0]!.best).toMatchObject({ kind: "vowel_ins", to: 7 });
  });

  it("returns null when the heads disagree in shape", () => {
    const a = audio([2, 6], vocab.length);
    const b = audio([2, 6, 3], vocab.length);
    expect(scoreWords({ logProbs: a, inter1: b }, al, [[2, 6]])).toBeNull();
  });
});

describe("applyWordReadout (An-Nahl 16:59, real learner sounds as synthetic audio)", () => {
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
  const heardIds = [
    24, 31, 4, 31, 34, 11, 34, 25, 32, 26, 31, 24, 22, 31, 28, 25, 32, 25, 32, 30, 13, 36, 2, 32,
    25, 34, 3, 33, 14, 32, 11, 31, 3, 32, 27, 35, 2, 31, 29, 33, 25, 13, 32, 23, 36, 27, 36, 19, 31,
    24, 34, 27, 36, 26, 32, 26, 2, 31, 25, 29, 31, 9, 33, 13, 27, 36, 21, 32, 4, 33, 11, 34, 3, 32,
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
  const judge = (heard: number[]) => {
    const r = run(heard);
    const base = unitDiffToEvidence([ayah], r, 0);
    const post = audio(heard, vocab.length);
    const out = applyWordReadout(
      [ayah],
      base,
      r,
      { logProbs: post, inter1: post },
      { tau: DEFAULT_TAU.general },
    );
    return { out, base };
  };

  it("flags exactly the words the learner got wrong, plus the omitted tail", () => {
    const { out } = judge(heardIds);
    expect(out).not.toBeNull();
    const issues = out!.evidence[0]!.issues;
    expect(issues.map((i) => i.wordSpan.start)).toEqual([0, 9, 13, 17]);
    expect(issues.find((i) => i.wordSpan.start === 17)?.category).toBe("omitted");
    expect(issues.find((i) => i.wordSpan.start === 9)?.explanation).toContain("لكنك مددتها");
    expect(mapAlignedCorrections([ayah], out!.evidence).ayahs[0]?.issues).toHaveLength(4);
  });

  it("counts a word wrong when any complete reading of it was wrong, even if it is re-read correctly", () => {
    const said = (a: number, b: number) =>
      units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);
    const slip = said(3, 3).map((id, k) => (k === 0 ? 3 : id));
    // Fine up to word 2, a slip in word 3, then back to word 3 and on to word 8.
    const corrected = judge([...said(0, 2), ...slip, ...said(3, 8)]);
    const wrong = corrected.out!.evidence[0]!.issues.filter((i) => i.category !== "omitted");
    expect(wrong.map((i) => i.wordSpan.start)).toEqual([3]);
    expect(wrong[0]!.detail?.expected).toBe("مِن");
    // A stretch simply read twice is not a mistake either.
    const repeated = judge([...said(0, 4), ...said(2, 8)]);
    expect(repeated.out!.evidence[0]!.issues.filter((i) => i.category !== "omitted")).toEqual([]);
    // The same slip with no re-read is still caught.
    const uncorrected = judge([...said(0, 2), ...slip, ...said(4, 8)]);
    expect(uncorrected.out!.evidence[0]!.issues.some((i) => i.wordSpan.start === 3)).toBe(true);
  });

  it("does not flag words that were never recited when noise follows the last word", () => {
    const said = (a: number, b: number) =>
      units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);
    const { out } = judge([...said(0, 4), 20, 36]);
    expect(out!.evidence[0]!.issues.filter((i) => i.category !== "omitted")).toEqual([]);
  });

  it("flags nothing in a flawless recitation", () => {
    const perfect = units.filter((id) => id !== 1);
    const { out } = judge(perfect);
    expect(out!.evidence[0]!.issues).toEqual([]);
  });

  describe("live judging with the calibrated readout", () => {
    const said = (a: number, b: number) =>
      units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);
    const slip = said(3, 3).map((id, k) => (k === 0 ? 3 : id)); // word 3 said with a wrong first letter
    const chunk = (post: ReturnType<typeof audio>) => ({
      frames: post.frames,
      classes: post.classes,
      frameMs: 40,
      values: post.values,
    });
    const live = (heard: number[], withHeads = true) => {
      const post = audio(heard, vocab.length);
      const acc = new HeadAccumulator();
      acc.add(chunk(post), chunk(post), post.frames);
      return judgeLive([ayah], run(heard), 0, withHeads ? acc : null, null, post.frames * 40);
    };

    it("holds back a word whose letter the model heard wrongly", () => {
      const r = live([...said(0, 2), ...slip]);
      expect(r.method).toBe("readout");
      expect(r.blocked).toEqual([{ ayahIndex: 0, wordIndex: 3 }]);
      expect(r.revealedUntil[0]).toBe(3);
    });

    it("holds back nothing while every word so far is right", () => {
      const r = live(said(0, 3));
      expect(r.method).toBe("readout");
      expect(r.blocked).toEqual([]);
      expect(r.revealedUntil[0]).toBe(4);
    });

    it("shows the wrong word, red, once the next word is right", () => {
      const r = live([...said(0, 2), ...slip, ...said(4, 4)]);
      expect(r.blocked).toEqual([]);
      expect(r.revealedUntil[0]).toBe(5);
      expect(r.evidence[0]!.issues.map((i) => i.wordSpan.start)).toEqual([3]);
    });

    it("falls back to the plain letter comparison without the model's output", () => {
      const r = live([...said(0, 2), ...slip], false);
      expect(r.method).toBe("greedy");
      expect(r.blocked).toEqual([{ ayahIndex: 0, wordIndex: 3 }]);
    });

    it("joins the heads of several chunks into the heads of the whole take", () => {
      const heard = said(0, 4);
      const whole = audio(heard, vocab.length);
      const acc = new HeadAccumulator();
      const rows = whole.frames;
      const cut = [0, 5, 11, rows];
      for (let k = 0; k < 3; k++) {
        const part = {
          frames: cut[k + 1]! - cut[k]!,
          classes: whole.classes,
          frameMs: 40,
          values: Array.from(whole.values).slice(
            cut[k]! * whole.classes,
            cut[k + 1]! * whole.classes,
          ),
        };
        acc.add(part, part, cut[k + 1]!);
      }
      const joined = acc.headSet()!;
      expect(joined.logProbs.frames).toBe(rows);
      expect(Array.from(joined.logProbs.values)).toEqual(
        Array.from(Float32Array.from(whole.values)),
      );
      expect(acc.headSet(4)!.logProbs.frames).toBe(4);
    });

    it("gives the same judgement with kept scores as when every word is scored again", () => {
      const cache = new Map<string, WordScore>();
      const judgeAt = (k: number, kept?: Map<string, WordScore>) => {
        const heard = heardIds.slice(0, k);
        const post = audio(heard, vocab.length);
        const acc = new HeadAccumulator();
        acc.add(chunk(post), chunk(post), post.frames);
        return judgeLive([ayah], run(heard), 0, acc, null, post.frames * 40, kept);
      };
      for (const k of [20, 33, 47, 60, heardIds.length]) {
        const withCache = judgeAt(k, cache);
        const fresh = judgeAt(k);
        expect(withCache.evidence).toEqual(fresh.evidence);
        expect(withCache.blocked).toEqual(fresh.blocked);
        expect(withCache.revealedUntil).toEqual(fresh.revealedUntil);
      }
      expect(cache.size).toBeGreaterThan(0);
    });

    it("refuses chunks that do not add up to the take", () => {
      const post = audio(said(0, 1), vocab.length);
      const acc = new HeadAccumulator();
      acc.add(chunk(post), chunk(post), post.frames + 3);
      expect(acc.usable).toBe(false);
      expect(acc.headSet()).toBeNull();
    });

    it("ignores empty silence chunks without losing accumulated heads", () => {
      const post = audio(said(0, 1), vocab.length);
      const empty = { frames: 0, classes: post.classes, frameMs: 40, values: [] };
      const acc = new HeadAccumulator();
      acc.add(null, null, 0);
      acc.add(chunk(post), chunk(post), post.frames);
      acc.add(empty, empty, post.frames);
      expect(acc.usable).toBe(true);
      expect(acc.headSet()?.logProbs.frames).toBe(post.frames);
    });

    it("passes the chosen sensitivity preset through judgeLive", () => {
      const heard = said(0, 3);
      // Word 3 vowel swapped in the audio posteriors so its readout score (~10 nats) sits between strict and beginner.
      const spoken = [...said(0, 2), ...said(3, 3).map((id) => (id === 32 ? 31 : id))];
      const post = audio(spoken, vocab.length, 3, 0.7);
      const acc = new HeadAccumulator();
      acc.add(chunk(post), chunk(post), post.frames);
      const cal = { word: { presets: { beginner: { tau: 20 }, strict: { tau: 1 } } } };
      const strict = judgeLive([ayah], run(heard), 0, acc, cal, post.frames * 40, undefined, 0, "strict");
      const beginner = judgeLive([ayah], run(heard), 0, acc, cal, post.frames * 40, undefined, 0, "beginner");
      expect(strict.faulty).toContain("0:3");
      expect(strict.blocked).toEqual([{ ayahIndex: 0, wordIndex: 3 }]);
      expect(beginner.faulty).toEqual([]);
      expect(beginner.blocked).toEqual([]);
    });
  });

  it("returns null without usable heads so callers can fall back", () => {
    const r = run(heardIds);
    expect(
      applyWordReadout([ayah], unitDiffToEvidence([ayah], r, 0), r, null, { tau: 5 }),
    ).toBeNull();
  });
});
