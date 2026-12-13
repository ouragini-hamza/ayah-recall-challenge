import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import { mapAlignedCorrections } from "./corrections";
import {
  CONFIDENCE_FLOOR_WEIGHT,
  CONFUSABLE_COST,
  NASAL_VARIANT_COST,
  confidenceWeight,
  createAlignCache,
  pairCost,
  unitDiffToEvidence,
  type UnitRun,
} from "./unit-diff";
import { loadExpectedAyah } from "./reference-forms";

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
const heardIds = [
  24, 31, 4, 31, 34, 11, 34, 25, 32, 26, 31, 24, 22, 31, 28, 25, 32, 25, 32, 30, 13, 36, 2, 32, 25,
  34, 3, 33, 14, 32, 11, 31, 3, 32, 27, 35, 2, 31, 29, 33, 25, 13, 32, 23, 36, 27, 36, 19, 31, 24,
  34, 27, 36, 26, 32, 26, 2, 31, 25, 29, 31, 9, 33, 13, 27, 36, 21, 32, 4, 33, 11, 34, 3, 32,
];

// The ayah text is built from code points so that the order of the vowel and shadda marks is exact.
const cp = (...codes: number[]) => String.fromCodePoint(...codes);
const AYAH_TEXT = [
  cp(0x64a, 0x64e, 0x62a, 0x64e, 0x648, 0x64e, 0x670, 0x631, 0x64e, 0x649, 0x670),
  cp(0x645, 0x650, 0x646, 0x64e),
  cp(0x671, 0x644, 0x652, 0x642, 0x64e, 0x648, 0x652, 0x645, 0x650),
  cp(0x645, 0x650, 0x646),
  cp(0x633, 0x64f, 0x648, 0x653, 0x621, 0x650),
  cp(0x645, 0x64e, 0x627),
  cp(0x628, 0x64f, 0x634, 0x650, 0x651, 0x631, 0x64e),
  cp(0x628, 0x650, 0x647, 0x650, 0x6e6, 0x653),
  cp(0x6da),
  cp(0x623, 0x64e, 0x64a, 0x64f, 0x645, 0x652, 0x633, 0x650, 0x643, 0x64f, 0x647, 0x64f, 0x6e5),
  cp(0x639, 0x64e, 0x644, 0x64e, 0x649, 0x670),
  cp(0x647, 0x64f, 0x648, 0x646, 0x64d),
  cp(0x623, 0x64e, 0x645, 0x652),
  cp(0x64a, 0x64e, 0x62f, 0x64f, 0x633, 0x64f, 0x651, 0x647, 0x64f, 0x6e5),
  cp(0x641, 0x650, 0x649),
  cp(0x671, 0x644, 0x62a, 0x64f, 0x651, 0x631, 0x64e, 0x627, 0x628, 0x650),
  cp(0x6d7),
  cp(0x623, 0x64e, 0x644, 0x64e, 0x627),
  cp(0x633, 0x64e, 0x622, 0x621, 0x64e),
  cp(0x645, 0x64e, 0x627),
  cp(0x64a, 0x64e, 0x62d, 0x652, 0x643, 0x64f, 0x645, 0x64f, 0x648, 0x646, 0x64e),
].join(" ");

const ayah: Ayah = {
  key: "16:59",
  globalNumber: 2000,
  surahNumber: 16,
  surahNameArabic: "النحل",
  surahNameEnglish: "An-Nahl",
  ayahNumber: 59,
  juz: 14,
  text: AYAH_TEXT,
};
const reference = [{ ayahKey: "16:59", units, words, wordCount: 19 }];
const run = (heard = heardIds, ref = reference): UnitRun => ({
  vocab,
  blankId: 0,
  wordBarId: 1,
  reference: ref,
  heard: heard.map((id) => ({ id, confidence: 0.99 })),
});
const report = (r: UnitRun, promptWords = 0) => {
  const { evidence, mistakes } = unitDiffToEvidence([ayah], r, promptWords);
  return { evidence, mistakes, mapped: mapAlignedCorrections([ayah], evidence) };
};
const issueAt = (r: ReturnType<typeof report>, start: number) =>
  r.evidence[0]?.issues.find((i) => i.wordSpan.start === start);

describe("unitDiffToEvidence (real capture)", () => {
  it("finds the sound-level differences in the real recitation and nothing else", () => {
    const r = report(run());
    const issues = r.evidence[0]!.issues;
    // First word: ي heard as ل, و not heard.
    expect(issueAt(r, 0)?.category).toBe("substituted");
    expect(issueAt(r, 0)?.explanation).toContain("نطقتَ «ل» بدل «ي»");
    expect(issueAt(r, 0)?.explanation).toContain("لم تنطق «و»");
    // أَيُمْسِكُهُۥ (source word 9): short u heard long.
    expect(issueAt(r, 9)?.category).toBe("pronunciation");
    expect(issueAt(r, 9)?.explanation).toContain("لكنك مددتها");
    // The word at source index 13 (yadussuhu): a short vowel not heard.
    expect(issueAt(r, 13)?.category).toBe("pronunciation");
    expect(issueAt(r, 13)?.explanation).toContain("لم تنطق الضمة");
    // The recitation stopped after the words at source index 15 and 16: the rest is reported as one omitted span.
    const tail = issueAt(r, 17);
    expect(tail?.category).toBe("omitted");
    expect(tail?.wordSpan.end).toBe(21);
    expect(issues.map((i) => i.wordSpan.start)).toEqual([0, 9, 13, 17]);
    expect(r.mapped.ayahs[0]?.issues).toHaveLength(4);
  });

  it("reports a flawless recitation as correct", () => {
    const perfect = units.filter((id) => id !== 1);
    const r = report(run(perfect));
    expect(r.evidence[0]?.issues).toEqual([]);
    expect(r.mapped.ayahs[0]?.state).toBe("correct");
  });

  it("does not penalise prompt words that were shown rather than recited", () => {
    const withoutPrompt = heardIds.slice(heardIds.indexOf(25)); // start from the second word
    const r = report(run(withoutPrompt), 3);
    expect(issueAt(r, 0)).toBeUndefined();
    expect(issueAt(r, 1)).toBeUndefined();
    expect(issueAt(r, 9)?.category).toBe("pronunciation");
  });

  it("flags an extra sound next to the word it follows", () => {
    const perfect = units.filter((id) => id !== 1);
    const extra = [...perfect.slice(0, 13), 3, ...perfect.slice(13)]; // an extra ب after the first word
    const r = report(run(extra));
    expect(r.evidence[0]?.issues).toHaveLength(1);
    expect(r.evidence[0]?.issues[0]?.explanation).toContain("زدتَ");
  });

  it("asks for review when the differing sound was heard with low confidence", () => {
    const base = run();
    const shaky = {
      ...base,
      heard: base.heard.map((t, i) => (i === 0 ? { ...t, confidence: 0.4 } : t)),
    };
    expect(issueAt(report(shaky), 0)?.reviewNeeded).toBe(true);
    expect(report(shaky).mapped.ayahs[0]?.state).toBe("needs_review");
  });

  it("falls back to needs_review when nothing was heard", () => {
    expect(report(run([])).mapped.ayahs[0]?.state).toBe("needs_review");
  });

  it("falls back to needs_review when expected sounds do not match the ayah text", () => {
    const broken = [{ ayahKey: "16:59", units, words, wordCount: 18 }];
    expect(report(run(heardIds, broken)).mapped.ayahs[0]?.state).toBe("needs_review");
  });
});

describe("unitDiffToEvidence (live, open end)", () => {
  const live = (heard: number[], promptWords = 0) => {
    const out = unitDiffToEvidence([ayah], run(heard), promptWords, { openEnd: true });
    return { ...out, mapped: mapAlignedCorrections([ayah], out.evidence) };
  };

  it("judges only what has been recited and does not call the rest omitted", () => {
    const r = live(heardIds);
    expect(r.reached).toEqual([15]);
    // Only the wrong letter (word 0) is judged live; vowel lengths and short vowels are left to the final readout.
    expect(r.evidence[0]?.issues.map((i) => i.wordSpan.start)).toEqual([0]);
    expect(r.evidence[0]?.issues.some((i) => i.category === "omitted")).toBe(false);
  });

  it("reveals more words as more is heard, never fewer", () => {
    const counts = [6, 12, 24, 40, 60, heardIds.length].map(
      (k) => live(heardIds.slice(0, k)).reached[0]!,
    );
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts[0]).toBe(0);
    expect(counts[counts.length - 1]).toBe(15);
  });

  it("keeps a word hidden until all of its sounds have been heard", () => {
    // Only part of the first word (يَتَوَٰرَىٰ) has been said.
    expect(live(heardIds.slice(0, 6)).reached[0]).toBe(0);
  });

  it("shows a fault as soon as its word is reached", () => {
    const r = live(heardIds.slice(0, 8)); // the whole first word, with its two faults
    expect(r.reached[0]).toBe(1);
    expect(r.evidence[0]?.issues[0]?.wordSpan.start).toBe(0);
    expect(r.evidence[0]?.issues[0]?.category).toBe("substituted");
  });

  it("has nothing revealed and no faults before anything is heard", () => {
    const r = live([]);
    expect(r.reached).toEqual([0]);
    expect(r.evidence[0]?.issues).toEqual([]);
  });
});

describe("going back to re-read", () => {
  /** Expected sounds of words a..b (inclusive) of 16:59, without word bars. */
  const said = (a: number, b: number) =>
    units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);
  const closed = (heard: number[]) => {
    const out = unitDiffToEvidence([ayah], run(heard), 0);
    return { ...out, mapped: mapAlignedCorrections([ayah], out.evidence) };
  };

  it("does not count a re-read stretch as wrong words", () => {
    // Words 0-4, then back to word 2 and on to word 8.
    const r = closed([...said(0, 4), ...said(2, 8)]);
    expect(r.attempts).toHaveLength(2);
    const upToEight = r.evidence[0]!.issues.filter(
      (i) => i.wordSpan.start <= 8 && i.category !== "omitted",
    );
    expect(upToEight).toEqual([]);
    expect(r.wordsMeta.slice(0, 9).every((w) => w.status === "recited")).toBe(true);
  });

  it("keeps a word wrong when the first reading was wrong, even if it is re-read correctly", () => {
    const slip = said(3, 3).map((id, k) => (k === 0 ? 3 : id)); // word 3 said with a wrong first letter
    const r = closed([...said(0, 2), ...slip, ...said(3, 7)]);
    expect(r.attempts).toHaveLength(2);
    const wrong = r.evidence[0]!.issues.filter((i) => i.category !== "omitted");
    expect(wrong.map((i) => i.wordSpan.start)).toEqual([3]);
    expect(r.wordsMeta[3]!.status).toBe("recited");
  });

  it("does not hold back a word that was only stopped part-way and then restarted", () => {
    const partial = said(3, 3).slice(0, 2); // the start of word 3, then again from the start
    const r = closed([...said(0, 2), ...partial, ...said(3, 7)]);
    expect(r.evidence[0]!.issues.filter((i) => i.category !== "omitted")).toEqual([]);
  });

  it("still flags a slip that is never corrected", () => {
    const slip = said(3, 3).map((id, k) => (k === 0 ? 3 : id));
    const r = closed([...said(0, 2), ...slip, ...said(4, 7)]);
    expect(r.attempts).toHaveLength(1);
    expect(r.evidence[0]!.issues.some((i) => i.wordSpan.start === 3)).toBe(true);
  });

  it("live: going back does not reveal new words or hide revealed ones", () => {
    const live = (heard: number[]) => unitDiffToEvidence([ayah], run(heard), 0, { openEnd: true });
    const before = live(said(0, 5));
    const after = live([...said(0, 5), ...said(3, 4)]);
    expect(before.reached[0]).toBe(6);
    expect(after.reached[0]).toBe(6);
    expect(after.revealedUntil[0]).toBe(before.revealedUntil[0]);
    expect(after.evidence[0]!.issues).toEqual([]);
  });

  it("live: reading on after going back reveals the next words", () => {
    const live = (heard: number[]) => unitDiffToEvidence([ayah], run(heard), 0, { openEnd: true });
    expect(live([...said(0, 5), ...said(3, 7)]).reached[0]).toBe(8);
  });
});

describe("sounds heard after the learner stopped", () => {
  const said = (a: number, b: number) =>
    units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);
  const noise = [20, 36]; // matches nothing in word 5 (ما)
  it("does not turn them into recited (and wrong) later words", () => {
    const out = unitDiffToEvidence([ayah], run([...said(0, 4), ...noise]), 0);
    expect(out.wordsMeta[5]!.status).toBe("omitted");
    const issues = out.evidence[0]!.issues;
    expect(issues.filter((i) => i.category !== "omitted")).toEqual([]);
    expect(issues.find((i) => i.category === "omitted")!.wordSpan.start).toBe(5);
  });
  it("live: does not reveal the words the noise was matched to", () => {
    const live = unitDiffToEvidence([ayah], run([...said(0, 4), ...noise]), 0, { openEnd: true });
    expect(live.reached[0]).toBe(5);
  });
});

describe("faulty word messages", () => {
  it("say what the word should be, what was heard, and the exact difference", () => {
    const first = issueAt(report(run()), 0)!.explanation;
    expect(first).toContain("الصواب: «يَتَوَٰرَىٰ»");
    expect(first).toContain("سُمع منك: «لَتَارَا»");
    expect(first).toContain("نطقتَ «ل» بدل «ي»");
  });

  it("give the expected word next to what was said, with the differing sounds marked", () => {
    const detail = issueAt(report(run()), 0)!.detail!;
    expect(detail.expected).toBe("يَتَوَٰرَىٰ");
    // ي (the only ي in the word's letters) was said as ل.
    expect(detail.expectedWrong.map((at) => detail.expected[at])).toEqual(["ي", "و"]);
    expect(detail.heard!.map((p) => p.text).join("")).toBe("لَتَارَا");
    expect(detail.heard!.some((p) => p.wrong && p.text.includes("ل"))).toBe(true);
    expect(detail.heard!.some((p) => !p.wrong)).toBe(true);
  });

  it("show a word that was never said without anything heard", () => {
    const tail = issueAt(report(run()), 17)!;
    expect(tail.category).toBe("omitted");
    expect(tail.detail!.heard).toBeNull();
  });
});

describe("live: a wrong word is held back", () => {
  const said = (a: number, b: number) =>
    units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);
  const slip = said(3, 3).map((id, k) => (k === 0 ? 3 : id)); // word 3 said with a wrong first letter
  const live = (heard: number[], promptWords = 0) =>
    unitDiffToEvidence([ayah], run(heard), promptWords, { openEnd: true });

  it("holds back the wrong word and shows nothing after it", () => {
    const r = live([...said(0, 2), ...slip]);
    expect(r.blocked).toEqual([{ ayahIndex: 0, wordIndex: 3 }]);
    expect(r.revealedUntil[0]).toBe(3);
  });

  it("shows nothing held back while every word so far is right", () => {
    const r = live(said(0, 3));
    expect(r.blocked).toEqual([]);
    expect(r.revealedUntil[0]).toBe(4);
  });

  it("lets the learner on, showing the wrong word, once the next word is right", () => {
    const r = live([...said(0, 2), ...slip, ...said(4, 4)]);
    expect(r.blocked).toEqual([]);
    expect(r.revealedUntil[0]).toBe(5);
    expect(r.evidence[0]!.issues.map((i) => i.wordSpan.start)).toEqual([3]);
  });

  it("keeps holding back while the next word is wrong as well", () => {
    const slip4 = said(4, 4).map((id, k) => (k === 0 ? 3 : id));
    const r = live([...said(0, 2), ...slip, ...slip4]);
    expect(r.blocked.map((b) => b.wordIndex)).toEqual([3, 4]);
    expect(r.revealedUntil[0]).toBe(3);
  });

  it("does not let the learner on by saying the wrong word again correctly", () => {
    const r = live([...said(0, 2), ...slip, ...said(3, 3)]);
    expect(r.blocked.map((b) => b.wordIndex)).toEqual([3]);
    expect(r.revealedUntil[0]).toBe(3);
  });

  it("treats a word that was skipped like a wrong one, shown once the learner goes on", () => {
    const r = live([...said(0, 2), ...said(4, 6)]); // word 3 skipped
    expect(r.blocked).toEqual([]);
    expect(r.evidence[0]!.issues[0]).toMatchObject({ category: "omitted", wordSpan: { start: 3 } });
    expect(r.revealedUntil[0]).toBe(7);
  });

  it("does not hold the learner up for a stray extra sound", () => {
    const r = live([...said(0, 2), 20, ...said(3, 3)]);
    expect(r.blocked).toEqual([]);
    expect(r.revealedUntil[0]).toBe(4);
  });

  it("never holds back the prompt words", () => {
    const r = live(said(3, 5), 3);
    expect(r.blocked).toEqual([]);
  });
});

describe("alignment: confidence, confusable sounds, word bars, lengthened vowels, skipped words", () => {
  const perfect = units.filter((id) => id !== 1);
  const wordUnits = (w: number) => units.filter((id, k) => id !== 1 && words[k] === w);

  it("weighs a heard sound by its confidence", () => {
    expect(confidenceWeight(null)).toBe(1);
    expect(confidenceWeight(1)).toBe(1);
    expect(confidenceWeight(0)).toBe(CONFIDENCE_FLOOR_WEIGHT);
    expect(confidenceWeight(0.3)).toBeLessThan(confidenceWeight(0.9));
  });

  it("costs a near consonant less than a far one, and a nasal variant least", () => {
    const name = (id: number) => vocab[id]!;
    expect(pairCost(name(22), name(23))).toBe(CONFUSABLE_COST); // ق / ك
    expect(pairCost(name(5), name(15))).toBe(CONFUSABLE_COST); // ث / ص
    expect(pairCost(name(26), name(30))).toBe(NASAL_VARIANT_COST); // ن / ں
    expect(pairCost(name(3), name(22))).toBe(1); // ب / ق
    expect(pairCost(name(22), name(22))).toBe(0);
  });

  it("still reports a near consonant as the fault it is", () => {
    // ق of القوم (word 3) heard as ك: one substitution, in that word only.
    const at = perfect.indexOf(22);
    const heard = [...perfect.slice(0, at), 23, ...perfect.slice(at + 1)];
    const r = report(run(heard));
    expect(r.evidence[0]?.issues.map((i) => i.category)).toEqual(["substituted"]);
  });

  it("keeps a flawless recitation flawless when word bars are heard where they belong", () => {
    expect(report(run(units)).evidence[0]?.issues).toEqual([]);
  });

  it("keeps a flawless recitation flawless when a stray word bar is heard in the middle of a word", () => {
    const stray = [...perfect.slice(0, 5), 1, ...perfect.slice(5)];
    expect(report(run(stray)).evidence[0]?.issues).toEqual([]);
  });

  it("takes a vowel heard twice as one lengthened vowel, not as an extra sound", () => {
    const doubled = [...perfect.slice(0, 2), perfect[1]!, ...perfect.slice(2)]; // the first vowel twice
    expect(report(run(doubled)).evidence[0]?.issues).toEqual([]);
    // A different extra sound is still reported.
    const extra = [...perfect.slice(0, 13), 3, ...perfect.slice(13)];
    expect(report(run(extra)).evidence[0]?.issues).toHaveLength(1);
  });

  it.each([
    [2, 1],
    [1, 2],
    [3, 2],
    [0, 3],
  ])(
    "reports words %i to +%i left out as one omitted run, not as faults in their neighbours",
    (first, count) => {
      const left = new Set(Array.from({ length: count }, (_, k) => first + k));
      const skipped = units.filter((id, k) => id !== 1 && !left.has(words[k]!));
      const issues = report(run(skipped)).evidence[0]!.issues;
      expect(issues.map((i) => [i.category, i.wordSpan.end - i.wordSpan.start])).toEqual([
        ["omitted", count],
      ]);
    },
  );
});

describe("alignment: the other legal forms of a word", () => {
  const perfect = units.filter((id) => id !== 1);
  const last = units.filter((id, k) => id !== 1 && words[k] === 18);
  const joined = [...last, 31]; // the last word read on into the next ayah: its final fatha is heard
  const withForms = [
    {
      ayahKey: "16:59",
      units,
      words,
      wordCount: 19,
      forms: Array.from({ length: 19 }, (_, w) => (w === 18 ? [joined] : [])),
    },
  ];

  it("flags the joined reading when the word's legal forms are unknown", () => {
    const heard = [...perfect, 31];
    expect(unitDiffToEvidence([ayah], run(heard), 0).evidence[0]?.issues).toHaveLength(1);
  });

  it("accepts a word read exactly in one of its other legal forms", () => {
    const heard = [...perfect, 31];
    const out = unitDiffToEvidence([ayah], run(heard, withForms), 0);
    expect(out.evidence[0]?.issues).toEqual([]);
    expect(out.wordsMeta[18]?.ids).toEqual(joined);
    expect(out.attempts.flat().find((p) => p.refWord === 18)?.ids).toEqual(joined);
  });

  it("does not accept a reading that is not one of the legal forms", () => {
    const wrong = [...perfect.slice(0, -1), 25]; // the last sound م instead of ن
    expect(unitDiffToEvidence([ayah], run(wrong, withForms), 0).evidence[0]?.issues).toHaveLength(
      1,
    );
  });

  it("loads the forms of each word from the reference pack, without the canonical reading", async () => {
    const reference = {
      units: async () => ({ units: [1, 2], words: [0, 1], wordCount: 2 }),
      words: async () => [
        { index: 0, units: [1], forms: [{ units: [1] }, { units: [1, 3] }, { units: [1, 3] }] },
        { index: 1, units: [2], forms: [{ units: [2] }] },
      ],
    };
    const loaded = await loadExpectedAyah(reference as never, {
      key: "1:1",
      surahNumber: 1,
      ayahNumber: 1,
    });
    expect(loaded.forms).toEqual([[[1, 3]], []]);
  });

  it("falls back to the canonical sounds when the reference pack cannot be read", async () => {
    const reference = {
      units: async () => ({ units: [1, 2], words: [0, 1], wordCount: 2 }),
      words: async () => {
        throw new Error("reference_missing");
      },
    };
    const loaded = await loadExpectedAyah(reference as never, {
      key: "1:1",
      surahNumber: 1,
      ayahNumber: 1,
    });
    expect(loaded.forms).toBeUndefined();
    expect(loaded.units).toEqual([1, 2]);
  });
});

describe("alignment: incremental live updates", () => {
  const snapshot = (out: ReturnType<typeof unitDiffToEvidence>) => ({
    reached: out.reached,
    revealedUntil: out.revealedUntil,
    reachedUntil: out.reachedUntil,
    frontier: out.frontier,
    blocked: out.blocked,
    rereading: out.rereading,
    issues: out.evidence.map((e) =>
      e.issues.map((i) => [i.category, i.wordSpan.start, i.wordSpan.end]),
    ),
    status: out.wordsMeta.map((w) => w.status),
  });

  it("gives exactly what a full recomputation gives, while sounds are confirmed a few at a time", () => {
    const cache = createAlignCache();
    let minEnd = 0;
    for (let k = 3; k <= heardIds.length + 6; k += 7) {
      const heard = run(heardIds.slice(0, Math.min(k, heardIds.length)));
      const fresh = unitDiffToEvidence([ayah], heard, 0, { openEnd: true, minEnd });
      const kept = unitDiffToEvidence([ayah], heard, 0, {
        openEnd: true,
        minEnd,
        alignCache: cache,
      });
      expect(snapshot(kept)).toEqual(snapshot(fresh));
      minEnd = Math.max(minEnd, fresh.frontier);
    }
  });

  it("starts again when earlier sounds are not the same any more", () => {
    const cache = createAlignCache();
    unitDiffToEvidence([ayah], run(heardIds.slice(0, 40)), 0, { openEnd: true, alignCache: cache });
    const changed = [...heardIds.slice(0, 40)];
    for (let k = 2; k < 30; k++) changed[k] = 22; // the first words are now something else
    const heard = run(changed);
    const kept = unitDiffToEvidence([ayah], heard, 0, { openEnd: true, alignCache: cache });
    const fresh = unitDiffToEvidence([ayah], heard, 0, { openEnd: true });
    expect(snapshot(kept)).toEqual(snapshot(fresh));
    expect(snapshot(fresh)).not.toEqual(
      snapshot(unitDiffToEvidence([ayah], run(heardIds.slice(0, 40)), 0, { openEnd: true })),
    );
  });
});

describe("alignment: what is said before the passage begins", () => {
  const perfect = units.filter((id) => id !== 1);
  // About twenty-five sounds that are nothing of the passage: the isti'adha, the basmalah, a remark.
  const leadIn = [
    2, 31, 19, 36, 10, 3, 32, 24, 24, 31, 27, 25, 32, 26, 14, 34, 17, 31, 26, 11, 11, 32, 6, 34, 25,
  ];
  const afterPrompt = units.filter((id, k) => id !== 1 && words[k]! >= 3);
  const live = (heard: number[], promptWords = 0) =>
    unitDiffToEvidence([ayah], run(heard), promptWords, { openEnd: true });

  it("does not turn the opening into faults of the first words", () => {
    const out = unitDiffToEvidence([ayah], run([...leadIn, ...perfect]), 0);
    expect(out.evidence[0]?.issues).toEqual([]);
    expect(out.wordsMeta.every((w) => w.status === "recited")).toBe(true);
  });

  it("live: reveals every word and marks none wrong after an opening", () => {
    const out = live([...leadIn, ...perfect]);
    expect(out.reached).toEqual([19]);
    expect(out.evidence[0]?.issues).toEqual([]);
    expect(out.blocked).toEqual([]);
  });

  it("takes the words said after the prompt as the passage, whatever came before", () => {
    const heard = [...leadIn, ...afterPrompt];
    const closed = unitDiffToEvidence([ayah], run(heard), 3);
    expect(closed.evidence[0]?.issues).toEqual([]);
    const out = live(heard, 3);
    expect(out.reached).toEqual([19]);
    expect(out.evidence[0]?.issues).toEqual([]);
    expect(out.blocked).toEqual([]);
  });

  it("takes the prompt said again as part of the passage", () => {
    const out = unitDiffToEvidence([ayah], run([...leadIn, ...perfect]), 3);
    expect(out.evidence[0]?.issues).toEqual([]);
  });

  it("live: shows nothing, not even the prompt, while only an opening has been said", () => {
    const out = live(leadIn, 3);
    expect(out.reached).toEqual([0]);
    expect(out.revealedUntil).toEqual([0]);
    expect(out.evidence[0]?.issues).toEqual([]);
    expect(out.blocked).toEqual([]);
  });

  it("still reads a first word said wrongly as that word said wrongly", () => {
    const wrongFirst = [3, 31, 6, 31, 19, 34, 8, 34]; // the same vowels, other consonants
    const heard = [...wrongFirst, ...perfect.slice(wrongFirst.length)];
    const issues = unitDiffToEvidence([ayah], run(heard), 0).evidence[0]!.issues;
    expect(issues.map((i) => [i.category, i.wordSpan.start])).toEqual([["substituted", 0]]);
  });
});
