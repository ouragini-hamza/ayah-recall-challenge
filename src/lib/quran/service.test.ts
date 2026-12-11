import { describe, expect, it } from "vitest";

import { parseQuranEdition } from "./service";
import type { Riwayah } from "./types";

function editionFixture(riwayah: Riwayah) {
  const total = riwayah === "qalun" ? 6214 : 6236;
  const baseCount = Math.floor(total / 114);
  const remainder = total % 114;
  let global = 0;

  return {
    surahs: Array.from({ length: 114 }, (_, index) => {
      const number = index + 1;
      const count = baseCount + (index < remainder ? 1 : 0);
      const ayahs = Array.from({ length: count }, (_, ayahIndex) => {
        const ayah = ayahIndex + 1;
        global += 1;
        return {
          ayah,
          text: `نص ${number} ${ayah}`,
          juz: Math.min(30, Math.floor(((global - 1) * 30) / total) + 1),
        };
      });
      if (riwayah === "qalun" && number === 1) {
        ayahs.unshift({ ayah: 0, text: "بِسْمِ اللَّهِ", juz: 1 });
      }
      return {
        number,
        name_ar: `سُورَةُ ${number}`,
        name_en: `Surah ${number}`,
        ayahs,
      };
    }),
  };
}

describe("parseQuranEdition", () => {
  it("keeps Qalun's own ayah count and excludes its unnumbered basmalah from exam positions", () => {
    const parsed = parseQuranEdition("qalun", editionFixture("qalun"));

    expect(parsed.ayahs).toHaveLength(6214);
    expect(parsed.meta.surahs[0]?.ayahCount).toBe(55);
    expect(parsed.ayahs[0]).toMatchObject({
      key: "1:1",
      ayahNumber: 1,
      riwayah: "qalun",
      text: "نص 1 1",
      globalNumber: 1,
    });
    expect(parsed.meta.juzStarts).toHaveLength(30);
  });

  it("keeps Hafs as a separate edition with its own count", () => {
    const parsed = parseQuranEdition("hafs", editionFixture("hafs"));

    expect(parsed.ayahs).toHaveLength(6236);
    expect(parsed.meta.riwayah).toBe("hafs");
    expect(parsed.ayahs[0]?.key).toBe("1:1");
  });

  it("rejects a partial Quran index instead of silently using incomplete text", () => {
    expect(() => parseQuranEdition("qalun", { surahs: [] })).toThrow(
      "incomplete surah index",
    );
  });
});
