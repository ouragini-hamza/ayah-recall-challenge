import type { AttemptPart, WordMeta } from "./unit-diff";

/**
 * A passage is complete only when the final reference word has a complete
 * attempted alignment. A partial decode or a merely touched word is not enough.
 * If the final word is entirely omitted, the app cannot infer that the reader
 * intended to stop there; the manual finish control remains available.
 */
export function hasCompletedFinalWord(
  finalAyahIndex: number,
  words: readonly WordMeta[],
  attempts: readonly AttemptPart[][],
): boolean {
  const finalWord = [...words].reverse().find((word) => word.ayahIndex === finalAyahIndex);
  if (!finalWord) return false;
  return attempts.some((attempt) =>
    attempt.some(
      (part) =>
        part.ayahIndex === finalAyahIndex &&
        part.refWord === finalWord.refWord &&
        part.complete,
    ),
  );
}
