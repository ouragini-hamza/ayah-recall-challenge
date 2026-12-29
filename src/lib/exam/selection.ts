/** Random passage selection and prompt excerpts. Pure and RNG-injectable for tests. */
import type { Ayah } from "@/lib/quran/types";
import { ayahFreshness, type RecitedPassage } from "./coverage";

export type Rng = () => number;

export interface StartSelectionOptions {
  rangeLength: number;
  ayahsPerRound: number;
  rounds: number;
  avoidRepeats: boolean;
  rng?: Rng;
}

export interface AlternativeStartOptions {
  rangeLength: number;
  ayahsPerRound: number;
  currentStartIndex: number;
  otherStartIndices: readonly number[];
  avoidRepeats: boolean;
  rng?: Rng;
}

/** Chooses a different valid start, preferring starts unused by other rounds when requested. */
export function selectAlternativeStartIndex({
  rangeLength,
  ayahsPerRound,
  currentStartIndex,
  otherStartIndices,
  avoidRepeats,
  rng = Math.random,
}: AlternativeStartOptions): number | null {
  const validCount = rangeLength - ayahsPerRound + 1;
  if (
    validCount < 2 ||
    !Number.isInteger(currentStartIndex) ||
    currentStartIndex < 0 ||
    currentStartIndex >= validCount
  )
    return null;

  let candidates = Array.from({ length: validCount }, (_, index) => index).filter(
    (index) => index !== currentStartIndex,
  );
  if (avoidRepeats) {
    const used = new Set(otherStartIndices);
    const unused = candidates.filter((index) => !used.has(index));
    if (unused.length > 0) candidates = unused;
  }

  return candidates[Math.min(candidates.length - 1, Math.floor(rng() * candidates.length))] ?? null;
}

/**
 * Returns `rounds` start indices into the range such that every passage of
 * `ayahsPerRound` consecutive ayahs fits entirely inside the range.
 * With `avoidRepeats`, starts are unique until every valid start has been used.
 */
export function selectStartIndices({
  rangeLength,
  ayahsPerRound,
  rounds,
  avoidRepeats,
  rng = Math.random,
}: StartSelectionOptions): number[] {
  const validCount = rangeLength - ayahsPerRound + 1;
  if (validCount < 1 || rounds < 1) return [];
  const pick = (n: number) => Math.min(n - 1, Math.floor(rng() * n));

  if (!avoidRepeats) {
    return Array.from({ length: rounds }, () => pick(validCount));
  }

  const result: number[] = [];
  let pool: number[] = [];
  while (result.length < rounds) {
    if (pool.length === 0) pool = Array.from({ length: validCount }, (_, i) => i);
    const idx = pick(pool.length);
    result.push(pool[idx] ?? 0);
    pool.splice(idx, 1);
  }
  return result;
}

export interface SmartSelectionOptions {
  ayahsPerRound: number;
  rounds: number;
  /** What the learner recited before (see `recitedPassages`). */
  history: readonly RecitedPassage[];
  /** Ayahs with confirmed mistakes that are due for practice: passages holding them are chosen more often. */
  weakKeys?: ReadonlySet<string>;
  now?: number;
  rng?: Rng;
}

/** How much each weak ayah in a passage raises its chance of being chosen. */
export const WEAK_BOOST = 8;

/**
 * Chooses `rounds` passages of `ayahsPerRound` consecutive ayahs, preferring the ones the learner has not recited:
 *  - a passage is weighted by how fresh its ayahs are (never recited: 1, recited today: low), so a place whose ayahs
 *    were mostly recited before is rarely chosen again;
 *  - passages of one test do not overlap, and those close to one already chosen are less likely, so the rounds are
 *    spread over the range and not neighbours (22 and then 23);
 *  - when the range is too small for that, the rules relax step by step and, in the end, repeats are allowed.
 */
export function selectSmartStarts(
  rangeKeys: readonly string[],
  { ayahsPerRound, rounds, history, weakKeys, now = Date.now(), rng = Math.random }: SmartSelectionOptions,
): number[] {
  const validCount = rangeKeys.length - ayahsPerRound + 1;
  if (validCount < 1 || rounds < 1) return [];
  const fresh = ayahFreshness(history, rangeKeys, now);
  // A passage is as fresh as the product of its ayahs' freshness, so even one ayah recited today makes it unlikely;
  // squared, a mostly used-up passage is far less likely than a mostly fresh one, but never impossible.
  const base = Array.from({ length: validCount }, (_, start) => {
    let product = 1;
    let weak = 0;
    for (let i = start; i < start + ayahsPerRound; i++) {
      // A weak ayah is wanted back, so having recited it recently does not count against it.
      if (weakKeys?.has(rangeKeys[i]!)) weak++;
      else product *= fresh.get(rangeKeys[i]!) ?? 1;
    }
    return (Math.pow(product, 2) + 1e-12) * (1 + WEAK_BOOST * weak);
  });
  const chosen: number[] = [];
  const pickWeighted = (weights: readonly number[]): number | null => {
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (!(total > 0)) return null;
    let point = rng() * total;
    for (let i = 0; i < weights.length; i++) {
      point -= weights[i]!;
      if (point < 0) return i;
    }
    return weights.length - 1;
  };
  while (chosen.length < rounds) {
    const weights = base.map((weight, start) => {
      let w = weight;
      for (const other of chosen) {
        const distance = Math.abs(start - other);
        if (distance < ayahsPerRound) return 0; // overlaps a passage already chosen
        if (distance < 3 * ayahsPerRound) w *= 0.3; // a neighbour: spread the rounds out
      }
      return w;
    });
    let pick = pickWeighted(weights);
    if (pick === null) {
      // No room left without overlap: take the passage that overlaps the others least.
      const overlaps = base.map((_, start) =>
        chosen.reduce((sum, other) => sum + Math.max(0, ayahsPerRound - Math.abs(start - other)), 0),
      );
      const least = Math.min(...overlaps);
      pick = pickWeighted(base.map((weight, start) => (overlaps[start] === least ? weight : 0))) ?? 0;
    }
    chosen.push(pick);
  }
  return chosen;
}

export function selectSmartPassages(rangeAyahs: Ayah[], options: SmartSelectionOptions): Ayah[][] {
  return selectSmartStarts(
    rangeAyahs.map((ayah) => ayah.key),
    options,
  ).map((start) => rangeAyahs.slice(start, start + options.ayahsPerRound));
}

export function selectPassages(
  rangeAyahs: Ayah[],
  options: Omit<StartSelectionOptions, "rangeLength">,
): Ayah[][] {
  return selectStartIndices({ ...options, rangeLength: rangeAyahs.length }).map((start) =>
    rangeAyahs.slice(start, start + options.ayahsPerRound),
  );
}

const BASMALAH = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";
// Standalone Quranic annotation marks (waqf signs, etc.) are not counted as words.
const MARK_ONLY = /^[\u06D6-\u06ED\u08D3-\u08FF\u0610-\u061A]+$/;

export interface PromptExcerpt {
  words: string;
  truncated: boolean;
  /** The source prefixes ayah 1 of most surahs with the Basmalah; it is skipped in the prompt only. */
  basmalahOmitted: boolean;
}

export function buildPromptExcerpt(
  ayah: Pick<Ayah, "text" | "surahNumber" | "ayahNumber">,
  maxWords = 3,
): PromptExcerpt {
  let text = ayah.text.replace(/^\uFEFF/, "").trim();
  let basmalahOmitted = false;
  if (ayah.ayahNumber === 1 && ayah.surahNumber !== 1 && text.startsWith(BASMALAH)) {
    const rest = text.slice(BASMALAH.length).trim();
    if (rest.length > 0) {
      text = rest;
      basmalahOmitted = true;
    }
  }
  const tokens = text.split(/\s+/).filter((t) => t.length > 0 && !MARK_ONLY.test(t));
  // Never reveal a whole multi-word ayah: show at most half of it.
  const count = maxWords <= 0 ? 0 : Math.max(1, Math.min(maxWords, Math.floor(tokens.length / 2) || 1));
  return {
    words: tokens.slice(0, count).join(" "),
    truncated: count < tokens.length,
    basmalahOmitted,
  };
}
