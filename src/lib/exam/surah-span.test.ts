import { describe, expect, it } from "vitest";

import type { QuranMeta } from "@/lib/quran/types";
import {
  endSurahChoices,
  lastAyahOf,
  moveEndSurah,
  moveStartSurah,
  normalizeSurahSpan,
  validateSettings,
} from "./range";

const names = ["Al-Faatiha", "Al-Baqara", "Aal-i-Imraan", "An-Nisaa", "Al-Maaida"];
const counts = [7, 286, 200, 176, 120];
const meta: QuranMeta = {
  surahs: names.map((nameEnglish, i) => ({
    number: i + 1,
    nameArabic: "",
    nameEnglish,
    translation: "",
    ayahCount: counts[i]!,
  })),
  juzStarts: [{ juz: 1, surah: 1, ayah: 1 }],
};
const at = (surah: number, ayah: number) => ({ surah, ayah });
const valid = (span: {
  start: { surah: number; ayah: number };
  end: { surah: number; ayah: number };
}) => validateSettings({ range: { kind: "surah", ...span }, rounds: 1, ayahsPerRound: 1 }, meta).ok;

describe("choosing the surahs of a range", () => {
  it("offers, as the end, only the start surah and the ones after it", () => {
    expect(endSurahChoices(3, meta).map((s) => s.number)).toEqual([3, 4, 5]);
    expect(endSurahChoices(1, meta)).toHaveLength(5);
    expect(endSurahChoices(5, meta).map((s) => s.number)).toEqual([5]);
  });

  it("gives the last ayah of a surah", () => {
    expect(lastAyahOf(2, meta)).toBe(286);
    expect(lastAyahOf(5, meta)).toBe(120);
  });

  it("puts the end at the last ayah of the surah chosen as the end", () => {
    const next = moveEndSurah({ start: at(3, 1), end: at(3, 5) }, 4, meta);
    expect(next).toEqual({ start: at(3, 1), end: at(4, 176) });
  });

  it("ending in the start surah gives that surah's last ayah", () => {
    const next = moveEndSurah({ start: at(3, 1), end: at(5, 120) }, 3, meta);
    expect(next.end).toEqual(at(3, 200));
  });

  it("never lets the end be chosen before the start surah", () => {
    const next = moveEndSurah({ start: at(4, 1), end: at(5, 120) }, 2, meta);
    expect(next.end).toEqual(at(4, 176));
    expect(valid(next)).toBe(true);
  });

  it("starting later than the end brings the end to the last ayah of the start surah", () => {
    // Start Al-Maaida while the end is still Al-Baqara: the end is Al-Maaida, to its last ayah.
    const next = moveStartSurah({ start: at(2, 1), end: at(2, 141) }, 5, meta);
    expect(next).toEqual({ start: at(5, 1), end: at(5, 120) });
    expect(valid(next)).toBe(true);
  });

  it("starting in a surah before the end leaves the end where it was", () => {
    const next = moveStartSurah({ start: at(2, 1), end: at(4, 50) }, 3, meta);
    expect(next).toEqual({ start: at(3, 1), end: at(4, 50) });
  });

  it("starting in the end surah keeps that end", () => {
    const next = moveStartSurah({ start: at(2, 1), end: at(4, 50) }, 4, meta);
    expect(next).toEqual({ start: at(4, 1), end: at(4, 50) });
    expect(valid(next)).toBe(true);
  });

  it("repairs saved settings that end before they start", () => {
    const saved = { start: at(5, 1), end: at(2, 141) };
    expect(valid(saved)).toBe(false);
    const fixed = normalizeSurahSpan(saved, meta);
    expect(fixed).toEqual({ start: at(5, 1), end: at(5, 120) });
    expect(valid(fixed)).toBe(true);
    const fine = { start: at(2, 1), end: at(3, 7) };
    expect(normalizeSurahSpan(fine, meta)).toBe(fine);
  });
});
