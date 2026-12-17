import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import { mapAlignedCorrections } from "./corrections";
import type { Posteriors } from "./ctc";
import { HeadAccumulator, judgeLive } from "./live-judge";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";
import { applyWordReadout, DEFAULT_TAU, GAP_HEARD_PER_SOUND } from "./word-readout";

describe("a word the model decoded nothing for (An-Nahl 16:59)", () => {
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
  const SKIPPED = 4; // word 4 (سُوٓءِ) is the one with nothing decoded
  const SKIPPED_TEXT = "سُوٓءِ";
  const heard = [...said(0, SKIPPED - 1), ...said(SKIPPED + 1, 10)];
  const run: UnitRun = {
    vocab,
    blankId: 0,
    wordBarId: 1,
    reference,
    heard: heard.map((id) => ({ id, confidence: 0.99 })),
  };

  const row = (classes: number, label: number, p: number, blank = 0) => {
    const rest = (1 - p - (label === blank ? 0 : 0)) / (classes - 1);
    const r = new Array<number>(classes).fill(Math.log(Math.max(rest, 1e-9)));
    r[label] = Math.log(p);
    return r;
  };
  /** Audio of the decoded sounds, with the sounds of word 6 in between: said softly (each in one weak frame) or not at all. */
  const audioWith = (mode: "silence" | "soft"): Posteriors => {
    const classes = vocab.length;
    const rows: number[] = [];
    const push = (label: number, p = 0.999) => rows.push(...row(classes, label, p));
    const word = (a: number, b: number) => {
      for (const t of said(a, b)) {
        for (let i = 0; i < 3; i++) push(t);
        push(0);
      }
    };
    push(0);
    word(0, SKIPPED - 1);
    if (mode === "soft") {
      // Peaky output: blank wins every frame, but each sound of the word still holds about a quarter of one.
      for (const t of said(SKIPPED, SKIPPED)) {
        rows.push(...(() => { const r = row(classes, 0, 0.72); r[t] = Math.log(0.25); return r; })());
        push(0, 0.95);
      }
    } else {
      for (let i = 0; i < said(SKIPPED, SKIPPED).length * 2; i++) push(0, 0.999);
    }
    word(SKIPPED + 1, 10);
    return { frames: rows.length / classes, classes, values: rows };
  };
  const judge = (mode: "silence" | "soft") => {
    const base = unitDiffToEvidence([ayah], run, 0);
    const post = audioWith(mode);
    return applyWordReadout([ayah], base, run, { logProbs: post, inter1: post }, { tau: DEFAULT_TAU.general })!;
  };
  const refKey = `0:${SKIPPED}`;

  it("treats a word the audio leaves no room for as not said", () => {
    const out = judge("silence");
    expect(out.unheard.has(refKey)).toBe(false);
    const omitted = out.evidence[0]!.issues.find((i) => i.category === "omitted")!;
    expect(omitted.reviewNeeded).toBe(false);
    expect(out.mistakes.some((m) => m.kind === "missed" && m.expected === SKIPPED_TEXT)).toBe(true);
    expect(out.gapEvidence.get(refKey)!.perSound).toBeLessThan(GAP_HEARD_PER_SOUND);
  });

  it("treats a word whose sounds are still in the audio as not heard well, not as a mistake", () => {
    const out = judge("soft");
    expect(out.unheard.has(refKey)).toBe(true);
    const issue = out.evidence[0]!.issues.find((i) => i.category === "omitted")!;
    expect(issue.reviewNeeded).toBe(true);
    expect(issue.explanation).toContain("لم تُسمع بوضوح");
    expect(out.mistakes.some((m) => m.expected === SKIPPED_TEXT)).toBe(false);
    // The words after the last one said were never recited: they are still mistakes.
    expect(out.mistakes.some((m) => m.kind === "missed")).toBe(true);
    expect(mapAlignedCorrections([ayah], out.evidence).ayahs[0]?.state).toBe("needs_review");
    expect(out.gapEvidence.get(refKey)!.perSound).toBeGreaterThanOrEqual(GAP_HEARD_PER_SOUND);
  });

  it("scores a soft word clearly above silence", () => {
    const soft = judge("soft").gapEvidence.get(refKey)!.perSound;
    const silent = judge("silence").gapEvidence.get(refKey)!.perSound;
    expect(soft - silent).toBeGreaterThan(2);
  });

  it("does not look for words after the last one said", () => {
    // Everything after word 10 is simply not recited: there is no gap to score.
    const out = judge("silence");
    expect([...out.gapEvidence.keys()]).toEqual([refKey]);
  });

  const live = (mode: "silence" | "soft") => {
    const post = audioWith(mode);
    const heads = new HeadAccumulator();
    const chunk = { frames: post.frames, classes: post.classes, frameMs: 40, values: post.values };
    heads.add(chunk, chunk, post.frames);
    return judgeLive([ayah], run, 0, heads, null, post.frames * 40);
  };

  it("live: does not mark a word the model did not hear well as wrong, and says why in the record", () => {
    const out = live("soft");
    expect(out.method).toBe("readout");
    expect(out.faulty).not.toContain(refKey);
    const meta = out.wordsMeta.find((m) => m.refWord === SKIPPED)!;
    expect(meta.gap?.unheard).toBe(true);
    expect(meta.gap!.perSound).toBeGreaterThanOrEqual(GAP_HEARD_PER_SOUND);
    const issue = out.evidence[0]!.issues.find((i) => i.category === "omitted" && i.reviewNeeded);
    expect(issue).toBeDefined();
  });

  it("live: still counts a word the audio leaves no room for as skipped", () => {
    const out = live("silence");
    expect(out.faulty).toContain(refKey);
    const meta = out.wordsMeta.find((m) => m.refWord === SKIPPED)!;
    expect(meta.gap?.unheard).toBe(false);
  });
});
