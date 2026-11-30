import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import { mapAlignedCorrections, type AlignedAyahEvidence } from "./corrections";
import { applyHints, nextHintWord } from "./hints";

const make = (ayahNumber: number, text: string, surahNumber = 16): Ayah => ({
  key: `${surahNumber}:${ayahNumber}` as Ayah["key"],
  globalNumber: 1000 + ayahNumber,
  surahNumber,
  surahNameArabic: "",
  surahNameEnglish: "",
  ayahNumber,
  juz: 1,
  text,
});
// Words (source indices): ayah 1 = 0 مِنَ, 1 ٱلْقَوْمِ, 2 ۚ (mark), 3 مِن ; ayah 2 = 0 أَمْ, 1 يَدُسُّهُ
const a1 = make(1, "مِنَ ٱلْقَوْمِ ۚ مِن");
const a2 = make(2, "أَمْ يَدُسُّهُ");

describe("nextHintWord", () => {
  it("reveals the first word not yet recited, skipping the shown prompt", () => {
    expect(nextHintWord([a1, a2], [0, 0], 1, [])).toEqual({ ayahIndex: 0, wordIndex: 1 });
  });

  it("skips waqf signs and words already recited", () => {
    // Recited through source index 2 (the first two words and the sign).
    expect(nextHintWord([a1, a2], [3, 0], 0, [])).toEqual({ ayahIndex: 0, wordIndex: 3 });
  });

  it("moves on to the next word on each press and then to the next ayah", () => {
    const first = nextHintWord([a1, a2], [0, 0], 0, [])!;
    expect(first).toEqual({ ayahIndex: 0, wordIndex: 0 });
    const second = nextHintWord([a1, a2], [0, 0], 0, [first])!;
    expect(second).toEqual({ ayahIndex: 0, wordIndex: 1 });
    const all = [first, second, { ayahIndex: 0, wordIndex: 3 }];
    expect(nextHintWord([a1, a2], [0, 0], 0, all)).toEqual({ ayahIndex: 1, wordIndex: 0 });
  });

  it("returns null when everything has been recited or revealed", () => {
    expect(nextHintWord([a1], [4], 0, [])).toBeNull();
  });

  it("does not offer a leading Basmalah as the next word", () => {
    const withBasmalah = make(1, "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ذَٰلِكَ", 2);
    expect(nextHintWord([withBasmalah], [0], 0, [])).toEqual({ ayahIndex: 0, wordIndex: 4 });
  });
});

describe("applyHints", () => {
  const clean = (ayah: Ayah): AlignedAyahEvidence => ({
    ayahKey: ayah.key,
    referenceText: ayah.text,
    complete: true,
    reviewNeeded: false,
    issues: [],
  });

  it("marks a revealed word as forgotten", () => {
    const { evidence, mistakes } = applyHints(
      [a1, a2],
      [clean(a1), clean(a2)],
      [],
      [{ ayahIndex: 1, wordIndex: 0 }],
    );
    expect(evidence[1]!.issues).toHaveLength(1);
    expect(evidence[1]!.issues[0]).toMatchObject({
      category: "omitted",
      wordSpan: { start: 0, end: 1 },
    });
    expect(mistakes).toEqual([{ ayahKey: a2.key, wordIndex: 0, expected: "أَمْ", kind: "missed" }]);
    expect(mapAlignedCorrections([a1, a2], evidence).ayahs[1]?.issues).toHaveLength(1);
  });

  it("merges with a fault already found on the word instead of overlapping it", () => {
    const withFault: AlignedAyahEvidence = {
      ...clean(a2),
      issues: [
        {
          id: "x",
          category: "pronunciation",
          wordSpan: { start: 1, end: 2 },
          explanation: "الصواب: «يَدُسُّهُ».",
          confidence: null,
          reviewNeeded: false,
        },
      ],
    };
    const { evidence } = applyHints(
      [a1, a2],
      [clean(a1), withFault],
      [],
      [{ ayahIndex: 1, wordIndex: 1 }],
    );
    expect(evidence[1]!.issues).toHaveLength(1);
    expect(evidence[1]!.issues[0]!.explanation).toContain("بزرّ المساعدة");
    expect(mapAlignedCorrections([a1, a2], evidence).ayahs[1]?.state).toBe("issues");
  });

  it("does not change the evidence it was given", () => {
    const original = [clean(a1), clean(a2)];
    applyHints([a1, a2], original, [], [{ ayahIndex: 0, wordIndex: 0 }]);
    expect(original[0]!.issues).toEqual([]);
  });
});
