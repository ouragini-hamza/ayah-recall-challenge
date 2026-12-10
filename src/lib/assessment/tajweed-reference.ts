import type { TajweedModel } from "@quran-lab/tajweedformer";
import type { Ayah } from "@/lib/quran/types";

/** Public Quran Lab 4.1 reference records. Kept as data; no rule is inferred from a head alone. */
export interface TajweedReferenceForm {
  start: "ibtida" | "wasl";
  end: "waqf" | "wasl";
  mode: "plain" | "sukun" | "rawm" | "ishmam";
  crossAyah: boolean;
  wajh: string | null;
  units: number[];
}

export interface TajweedReferenceWord {
  index: number;
  offset: number;
  units: number[];
  flags: {
    geminate: boolean;
    qalqalahSite: boolean;
    qalqalah: number;
    ghunna: number;
    tafkheem: number;
  }[];
  madd: {
    unit: number;
    maddClass: "fixed2" | "muttasil" | "free" | "lazim" | "consonant_length";
    kind: "fixed" | "free";
    allowed: number[];
    accepted: number[];
    canonical: number;
    maddLetter: boolean;
  }[];
  forms: TajweedReferenceForm[];
  stoppableAfter: boolean;
}

export interface TajweedReferenceSnapshot {
  ayahKey: string;
  referenceText: string;
  words: TajweedReferenceWord[];
  crossAyah: { previous: TajweedReferenceForm[]; next: TajweedReferenceForm[] } | null;
}

interface ExtendedReference {
  words?: (surah: number, ayah: number) => Promise<TajweedReferenceWord[]>;
  crossAyah?: (surah: number, ayah: number) => Promise<{
    previous: TajweedReferenceForm[];
    next: TajweedReferenceForm[];
  }>;
  names?: () => Promise<string[]>;
}

export async function loadTajweedReference(
  model: TajweedModel,
  ayahs: readonly Ayah[],
): Promise<{ records: TajweedReferenceSnapshot[] | null; names: string[]; error: string | null }> {
  const reference = model.reference as (typeof model.reference & ExtendedReference) | null;
  if (!reference || typeof reference.words !== "function") {
    return {
      records: null,
      names: [],
      error: "The installed SDK/runtime does not expose the 4.1 reference word records.",
    };
  }

  try {
    const names = typeof reference.names === "function" ? await reference.names() : [];
    const records: TajweedReferenceSnapshot[] = [];
    for (const ayah of ayahs) {
      const words = await reference.words(ayah.surahNumber, ayah.ayahNumber);
      const crossAyah =
        typeof reference.crossAyah === "function"
          ? await reference.crossAyah(ayah.surahNumber, ayah.ayahNumber)
          : null;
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
      error: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 240) : String(error).slice(0, 240),
    };
  }
}
