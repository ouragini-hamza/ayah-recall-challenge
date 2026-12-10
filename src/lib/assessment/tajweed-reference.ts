import type {
  TajweedModel,
  TajweedReferenceCrossAyah,
  TajweedReferenceForm,
  TajweedReferenceWord,
} from "@quran-lab/tajweedformer";
import type { Ayah } from "@/lib/quran/types";

/** Public Quran Lab 4.1 reference records, using the SDK's canonical types. */
export type { TajweedReferenceCrossAyah, TajweedReferenceForm, TajweedReferenceWord };

export interface TajweedReferenceSnapshot {
  ayahKey: string;
  referenceText: string;
  words: TajweedReferenceWord[];
  crossAyah: TajweedReferenceCrossAyah | null;
}

export async function loadTajweedReference(
  model: TajweedModel,
  ayahs: readonly Ayah[],
): Promise<{ records: TajweedReferenceSnapshot[] | null; names: string[]; error: string | null }> {
  const reference = model.reference;
  if (!reference || typeof reference.words !== "function") {
    return {
      records: null,
      names: [],
      error: "The installed SDK/runtime does not expose the 4.1 reference word records.",
    };
  }

  try {
    // SDK 4.1 stores the ~1 MB reference pack separately; fetch it before words()/crossAyah()/names().
    await reference.fetch();
    const names = await reference.names();
    const records: TajweedReferenceSnapshot[] = [];
    for (const ayah of ayahs) {
      const words = await reference.words(ayah.surahNumber, ayah.ayahNumber);
      const crossAyah = await reference.crossAyah(ayah.surahNumber, ayah.ayahNumber);
      records.push({
        ayahKey: ayah.key,
        referenceText: ayah.text,
        words: words.map((word) => ({
          index: word.index,
          offset: word.offset,
          units: [...word.units],
          flags: word.flags.map((flag) => ({ ...flag })),
          madd: word.madd.map((madd) => ({
            ...madd,
            allowed: [...madd.allowed],
            accepted: [...madd.accepted],
          })),
          forms: word.forms.map((form) => ({ ...form, units: [...form.units] })),
          stoppableAfter: word.stoppableAfter,
        })),
        crossAyah: crossAyah
          ? {
              previous: crossAyah.previous.map((form) => ({ ...form, units: [...form.units] })),
              next: crossAyah.next.map((form) => ({ ...form, units: [...form.units] })),
            }
          : null,
      });
    }
    return { records, names, error: null };
  } catch (error) {
    return {
      records: null,
      names: [],
      error:
        error instanceof Error
          ? `${error.name}: ${error.message}`.slice(0, 240)
          : String(error).slice(0, 240),
    };
  }
}
