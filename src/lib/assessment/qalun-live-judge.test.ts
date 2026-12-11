import { describe, expect, it } from "vitest";
import type { Ayah } from "@/lib/quran/types";
import { judgeQalunLiveText } from "./qalun-live-judge";

const texts = [
  "قُلْ هُوَ ٱللَّهُ أَحَدٌ",
  "ٱللَّهُ ٱلصَّمَدُ",
  "لَمْ يَلِدْ وَلَمْ يُولَدْ",
];
const ayahs: Ayah[] = texts.map((text, i) => ({
  key: `112:${i + 1}` as Ayah["key"],
  globalNumber: 6222 + i,
  surahNumber: 112,
  surahNameArabic: "الإخلاص",
  surahNameEnglish: "Al-Ikhlas",
  ayahNumber: i + 1,
  juz: 30,
  riwayah: "qalun",
  text,
}));
const PROMPT = 2;

describe("judgeQalunLiveText", () => {
  it("does not call the not-yet-reached suffix omitted", () => {
    expect(judgeQalunLiveText(ayahs, "الله احد الله", PROMPT)).toEqual([]);
  });

  it("holds back the newest word while it may still be changing", () => {
    const candidates = judgeQalunLiveText(ayahs, "الله احد الله النور", PROMPT);
    expect(candidates).toEqual([]);
  });

  it("finds a stable interior substitution as a candidate", () => {
    const candidates = judgeQalunLiveText(ayahs, "الله احد الله النور لم يلد", PROMPT);
    expect(candidates.some((item) => item.kind === "substituted" && item.expected === "ٱلصَّمَدُ" && item.heard === "النور")).toBe(true);
  });

  it("finds an omission only after later words establish progress", () => {
    const candidates = judgeQalunLiveText(ayahs, "الله احد الله لم يلد", PROMPT);
    expect(candidates.some((item) => item.kind === "missed" && item.expected === "ٱلصَّمَدُ")).toBe(true);
  });

  it("checks the full ending only after the take is complete", () => {
    const live = judgeQalunLiveText(ayahs, "الله احد الله الصمد لم يلد", PROMPT);
    const final = judgeQalunLiveText(ayahs, "الله احد الله الصمد لم يلد", PROMPT, true);
    expect(live.some((item) => item.kind === "missed")).toBe(false);
    expect(final.some((item) => item.kind === "missed")).toBe(true);
  });
});
