import { describe, expect, it } from "vitest";
import type { Ayah } from "@/lib/quran/types";
import { judgeFinal } from "./final-judge";
import type { UnitRun } from "./unit-diff";

const ayah: Ayah = {
  key: "1:1",
  globalNumber: 1,
  surahNumber: 1,
  surahNameArabic: "الفاتحة",
  surahNameEnglish: "Al-Fatihah",
  ayahNumber: 1,
  juz: 1,
  text: "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ",
};
const run: UnitRun = {
  vocab: ["<blk>", "|", "ب", "س", "م"],
  blankId: 0,
  wordBarId: 1,
  reference: [],
  heard: [],
};

describe("judgeFinal safety", () => {
  it("does not invent mistakes or accuracy when calibration or final heads are missing", () => {
    const result = judgeFinal([ayah], run, 0, null, null);
    expect(result.method).toBe("unavailable");
    expect(result.mistakes).toEqual([]);
    expect(result.evidence).toHaveLength(1);
    expect(result.evidence[0]).toMatchObject({
      ayahKey: "1:1",
      complete: false,
      reviewNeeded: true,
      issues: [],
    });
  });
});
