import type { TajweedReference } from "@quran-lab/tajweedformer";
import type { ExpectedAyahUnits } from "./unit-diff";

/**
 * The expected sounds of an ayah, and, where the reference pack is on the device, the other legal readings of each
 * word (a stop, a joined reading across the ayah's end, another wajh). The pack is optional: without it, or when it
 * cannot be read, the ayah is judged by its canonical sounds alone, as before.
 */
export async function loadExpectedAyah(
  reference: TajweedReference,
  ayah: { key: string; surahNumber: number; ayahNumber: number },
): Promise<ExpectedAyahUnits> {
  const u = await reference.units(ayah.surahNumber, ayah.ayahNumber);
  const expected: ExpectedAyahUnits = {
    ayahKey: ayah.key,
    units: [...u.units],
    words: [...u.words],
    wordCount: u.wordCount,
  };
  try {
    const words = await reference.words(ayah.surahNumber, ayah.ayahNumber);
    const forms: number[][][] = Array.from({ length: u.wordCount }, () => []);
    for (const word of words) {
      if (word.index < 0 || word.index >= forms.length) continue;
      const canonical = word.units.join(",");
      const seen = new Set<string>([canonical]);
      for (const form of word.forms) {
        const key = form.units.join(",");
        if (seen.has(key) || form.units.length === 0) continue;
        seen.add(key);
        forms[word.index]!.push([...form.units]);
      }
    }
    if (forms.some((list) => list.length > 0)) expected.forms = forms;
  } catch {
    // reference_missing or a pack that could not be read: canonical sounds only.
  }
  return expected;
}
