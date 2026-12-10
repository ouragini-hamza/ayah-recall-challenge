import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import { mapAlignedCorrections } from "./corrections";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";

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
    // يَدُسُّهُۥ (source word 13): a short vowel not heard.
    expect(issueAt(r, 13)?.category).toBe("pronunciation");
    expect(issueAt(r, 13)?.explanation).toContain("لم تنطق الضمة");
    // The recitation stopped after فِى ٱلتُّرَابِ: the rest is reported as one omitted span.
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
    // Complete words with clear phoneme differences are shown live, including short-vowel/length differences.
    expect(r.evidence[0]?.issues.map((i) => i.wordSpan.start)).toEqual([0, 9, 13]);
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

describe("automatic passage completion", () => {
  const said = (a: number, b: number) =>
    units.filter((id, i) => id !== 1 && words[i]! >= a && words[i]! <= b);

  it("recognises a complete attempt at the final word", () => {
    const out = unitDiffToEvidence([ayah], run(said(0, 18)), 0, { openEnd: true });
    const last = out.wordsMeta.filter((word) => word.ayahIndex === 0).at(-1)!;
    expect(out.attempts.flat().find((part) => part.refWord === last.refWord)?.complete).toBe(true);
  });

  it("does not treat a partial final word as completion", () => {
    const heard = [...said(0, 17), ...said(18, 18).slice(0, 2)];
    const out = unitDiffToEvidence([ayah], run(heard), 0, { openEnd: true });
    const last = out.wordsMeta.filter((word) => word.ayahIndex === 0).at(-1)!;
    expect(out.attempts.flat().find((part) => part.refWord === last.refWord)?.complete).not.toBe(
      true,
    );
  });

  it("does not treat a final word with an omitted internal sound as complete", () => {
    const finalWord = said(18, 18);
    const heard = [...said(0, 17), ...finalWord.slice(1)];
    const out = unitDiffToEvidence([ayah], run(heard), 0, { openEnd: true });
    const last = out.wordsMeta.filter((word) => word.ayahIndex === 0).at(-1)!;
    const part = out.attempts.flat().find((attempt) => attempt.refWord === last.refWord);
    expect(part?.ids).toHaveLength(finalWord.length);
    expect(part?.heardUnits).toBe(finalWord.length - 1);
    expect(part?.complete).toBe(false);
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
