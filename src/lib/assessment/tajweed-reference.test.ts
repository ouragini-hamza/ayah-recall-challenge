import { describe, expect, it, vi } from "vitest";
import type { TajweedModel } from "@quran-lab/tajweedformer";
import type { Ayah } from "@/lib/quran/types";
import { loadTajweedReference } from "./tajweed-reference";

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

describe("loadTajweedReference", () => {
  it("reports unavailable metadata without inventing Tajweed rules", async () => {
    const model = { reference: null } as unknown as TajweedModel;
    const result = await loadTajweedReference(model, [ayah]);
    expect(result.records).toBeNull();
    expect(result.error).toContain("does not expose");
  });

  it("copies the official unit flags, madd and reading forms", async () => {
    const reference = {
      fetch: vi.fn().mockResolvedValue(undefined),
      words: vi.fn().mockResolvedValue([
        {
          index: 0,
          offset: 0,
          units: [3, 4],
          flags: [
            { geminate: true, qalqalahSite: false, qalqalah: 0, ghunna: 2, tafkheem: 0 },
            { geminate: false, qalqalahSite: true, qalqalah: 1, ghunna: 0, tafkheem: 1 },
          ],
          madd: [
            {
              unit: 1,
              maddClass: "muttasil",
              kind: "fixed",
              allowed: [4, 5],
              accepted: [4],
              canonical: 4,
              maddLetter: true,
            },
          ],
          forms: [
            {
              start: "ibtida",
              end: "waqf",
              mode: "sukun",
              crossAyah: false,
              wajh: null,
              units: [3, 4],
            },
          ],
          stoppableAfter: true,
        },
      ]),
      crossAyah: vi.fn().mockResolvedValue({ previous: [], next: [] }),
      names: vi.fn().mockResolvedValue(["hafs"]),
    };
    const model = { reference } as unknown as TajweedModel;
    const result = await loadTajweedReference(model, [ayah]);
    expect(result.error).toBeNull();
    expect(result.names).toEqual(["hafs"]);
    expect(result.records?.[0]?.words[0]?.flags[0]?.ghunna).toBe(2);
    expect(result.records?.[0]?.words[0]?.madd[0]?.accepted).toEqual([4]);
    expect(result.records?.[0]?.words[0]?.forms[0]?.mode).toBe("sukun");
    expect(reference.fetch).toHaveBeenCalledOnce();
    expect(reference.words).toHaveBeenCalledWith(1, 1);
  });
});
