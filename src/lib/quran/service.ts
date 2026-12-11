/**
 * Source-verified Quran text for the selected printed riwayah.
 *
 * Source: Quran.ws / quran-text, built from King Fahd Complex releases.
 * The edition's own ayah numbering, juz boundaries and printed spelling are
 * kept together; Hafs coordinates are never reused for Qalun.
 */
import { rangeBounds } from "@/lib/exam/range";
import type { Ayah, QuranMeta, RangeSelection, Riwayah, SurahMeta } from "./types";
import { ayahKey } from "./types";

export const QURAN_SOURCE = {
  name: "Quran.ws / quran-text",
  url: "https://text.quran.ws",
  editionLabel: "source-verified King Fahd Complex text (Hafs or Qalun)",
  tanzilUrl: "https://github.com/quran-ws/quran-text",
} as const;

const BASE_URL = QURAN_SOURCE.url;

export class QuranSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuranSourceError";
  }
}

interface RawAyah {
  ayah: number;
  text: string;
  juz: number;
}

interface RawSurah {
  number: number;
  name_ar: string;
  name_en: string;
  ayahs: RawAyah[];
}

interface RawEdition {
  surahs: RawSurah[];
}

interface EditionData {
  meta: QuranMeta;
  ayahs: Ayah[];
}

/** Parse the public quran-text nested JSON into the app's edition-specific model. */
export function parseQuranEdition(riwayah: Riwayah, raw: RawEdition): EditionData {
  if (!Array.isArray(raw.surahs) || raw.surahs.length !== 114) {
    throw new QuranSourceError("The Quran source returned an incomplete surah index.");
  }

  const surahs: SurahMeta[] = [];
  const ayahs: Ayah[] = [];
  const juzStarts: QuranMeta["juzStarts"] = [];
  const seenJuz = new Set<number>();

  for (const sourceSurah of raw.surahs) {
    if (!Array.isArray(sourceSurah.ayahs)) {
      throw new QuranSourceError("The Quran source returned an invalid surah.");
    }
    const numbered = sourceSurah.ayahs.filter((ayah) => ayah.ayah > 0);
    if (numbered.length === 0) {
      throw new QuranSourceError(`Surah ${sourceSurah.number} has no numbered ayahs.`);
    }

    surahs.push({
      number: sourceSurah.number,
      nameArabic: sourceSurah.name_ar,
      nameEnglish: sourceSurah.name_en,
      translation: sourceSurah.name_en,
      ayahCount: numbered.length,
    });

    for (const sourceAyah of numbered) {
      if (!Number.isInteger(sourceAyah.juz) || sourceAyah.juz < 1 || sourceAyah.juz > 30) {
        throw new QuranSourceError(
          `Missing or invalid juz metadata at ${sourceSurah.number}:${sourceAyah.ayah}.`,
        );
      }
      if (!seenJuz.has(sourceAyah.juz)) {
        seenJuz.add(sourceAyah.juz);
        juzStarts.push({
          juz: sourceAyah.juz,
          surah: sourceSurah.number,
          ayah: sourceAyah.ayah,
        });
      }
      const globalNumber = ayahs.length + 1;
      ayahs.push({
        key: ayahKey(sourceSurah.number, sourceAyah.ayah),
        globalNumber,
        surahNumber: sourceSurah.number,
        surahNameArabic: sourceSurah.name_ar,
        surahNameEnglish: sourceSurah.name_en,
        ayahNumber: sourceAyah.ayah,
        juz: sourceAyah.juz,
        riwayah,
        text: sourceAyah.text,
      });
    }
  }

  if (ayahs.length < 6000 || seenJuz.size !== 30) {
    throw new QuranSourceError("The Quran source returned incomplete ayah or juz data.");
  }

  return {
    meta: { riwayah, surahs, juzStarts: juzStarts.sort((a, b) => a.juz - b.juz) },
    ayahs,
  };
}

const editionCache = new Map<Riwayah, Promise<EditionData>>();

async function fetchEdition(riwayah: Riwayah): Promise<EditionData> {
  const cached = editionCache.get(riwayah);
  if (cached) return cached;

  const promise = (async () => {
    const params = new URLSearchParams({
      edition: riwayah,
      format: "json",
      fields: "surah,ayah,juz",
      markers: "none",
      nested: "true",
      header: "false",
    });
    let response: Response;
    try {
      response = await fetch(`${BASE_URL}/download?${params.toString()}`);
    } catch {
      throw new QuranSourceError("Could not reach Quran.ws. Check your connection and try again.");
    }
    if (!response.ok) {
      throw new QuranSourceError(`Quran.ws returned HTTP ${response.status}.`);
    }
    let raw: RawEdition;
    try {
      raw = (await response.json()) as RawEdition;
    } catch {
      throw new QuranSourceError("Quran.ws returned invalid JSON.");
    }
    return parseQuranEdition(riwayah, raw);
  })().catch((error: unknown) => {
    editionCache.delete(riwayah);
    if (error instanceof QuranSourceError) throw error;
    throw new QuranSourceError("Could not load the selected Quran edition.");
  });

  editionCache.set(riwayah, promise);
  return promise;
}

export async function fetchQuranMeta(riwayah: Riwayah = "hafs"): Promise<QuranMeta> {
  return (await fetchEdition(riwayah)).meta;
}

/** Load a range using the selected edition's own numbering and juz boundaries. */
export async function loadRangeAyahs(range: RangeSelection, meta: QuranMeta): Promise<Ayah[]> {
  const riwayah = meta.riwayah ?? "hafs";
  const edition = await fetchEdition(riwayah);
  const { startGlobal, endGlobal } = rangeBounds(range, meta);
  const ayahs = edition.ayahs.filter(
    (ayah) => ayah.globalNumber >= startGlobal && ayah.globalNumber <= endGlobal,
  );
  const expected = endGlobal - startGlobal + 1;
  if (ayahs.length !== expected) {
    throw new QuranSourceError(
      `Expected ${expected} ayahs for this ${riwayah} range but received ${ayahs.length}. Please try again.`,
    );
  }
  return ayahs;
}
