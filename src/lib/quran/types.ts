/** Printed Quran edition selected for the examination. */
export type Riwayah = "hafs" | "qalun";

/** Stable ayah key in the selected edition's own numbering, e.g. "2:255". */
export type AyahKey = `${number}:${number}`;

export interface SurahMeta {
  number: number;
  nameArabic: string;
  nameEnglish: string;
  translation: string;
  ayahCount: number;
}

export interface JuzStart {
  juz: number;
  surah: number;
  ayah: number;
}

export interface QuranMeta {
  /** Missing only on older saved/test metadata; defaults to Hafs. */
  riwayah?: Riwayah;
  surahs: SurahMeta[];
  /** Start position of each juz in this edition's own numbering. */
  juzStarts: JuzStart[];
}

export interface Ayah {
  key: AyahKey;
  /** Position in the selected printed edition, starting at 1. */
  globalNumber: number;
  surahNumber: number;
  surahNameArabic: string;
  surahNameEnglish: string;
  ayahNumber: number;
  juz: number;
  /** Missing only on legacy saved passages; defaults to Hafs. */
  riwayah?: Riwayah;
  /** Exact printed Uthmani text for this riwayah. */
  text: string;
}

export interface VersePosition {
  surah: number;
  ayah: number;
}

export type RangeSelection =
  | { kind: "juz"; startJuz: number; endJuz: number }
  | { kind: "surah"; start: VersePosition; end: VersePosition };

export const TOTAL_JUZ = 30;

export function ayahKey(surah: number, ayah: number): AyahKey {
  return `${surah}:${ayah}` as AyahKey;
}
