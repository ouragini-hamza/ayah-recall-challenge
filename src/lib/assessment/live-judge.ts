/**
 * Provisional live correction from settled TajweedFormer phoneme tokens.
 *
 * Only high-confidence consonant substitutions/omissions from a complete word attempt
 * are surfaced. The alignment is recomputed as the settled prefix grows; it never blocks
 * the learner and every live mark remains review-needed until the whole-take engine is
 * vector-verified against Quran Lab's reference suite.
 */
import type { Ayah } from "@/lib/quran/types";
import type { AlignedAyahEvidence } from "./corrections";
import {
  unitDiffToEvidence,
  type UnitRun,
  type WordMeta,
  type WordRef,
  type AttemptPart,
} from "./unit-diff";

export interface LiveJudgement {
  evidence: AlignedAyahEvidence[];
  revealedUntil: number[];
  blocked: WordRef[];
  /** Words the learner is reading again: shown apart and not judged again. */
  rereading: WordRef[];
  /** How far the learner has got (expected sounds); pass it back as `minEnd` on the next update. */
  frontier: number;
  /** Live marks are provisional, never a calibrated final verdict. */
  method: "provisional";
  wordsMeta: WordMeta[];
  attempts: AttemptPart[][];
  faulty: string[];
}

export function judgeLive(
  ayahs: readonly Ayah[],
  run: UnitRun,
  promptWords: number,
  minEnd = 0,
): LiveJudgement {
  const base = unitDiffToEvidence(ayahs, run, promptWords, { openEnd: true, minEnd });

  // A partial word is not enough to accuse the learner: wait until all expected units
  // in that word have been covered in one attempt. Then show only clear, high-confidence
  // consonant faults; vowel-length/Tajweed judgements remain for a separately calibrated engine.
  const completeKeys = new Set(
    base.attempts
      .flat()
      .filter((part) => part.complete)
      .map((part) => `${part.ayahIndex}:${part.refWord}`),
  );
  const completeSourceWords = new Set(
    base.wordsMeta
      .filter((word) => completeKeys.has(`${word.ayahIndex}:${word.refWord}`))
      .map((word) => `${word.ayahIndex}:${word.wordIndex}`),
  );

  const evidence = base.evidence.map((ayahEvidence, ayahIndex) => ({
    ...ayahEvidence,
    complete: false,
    reviewNeeded: true,
    issues: ayahEvidence.issues
      // Low-confidence findings are deliberately not painted as errors.
      .filter((issue) => !issue.reviewNeeded)
      // A finding can cover a word span; require at least one fully attempted word in it.
      .filter((issue) =>
        Array.from(
          { length: issue.wordSpan.end - issue.wordSpan.start },
          (_, offset) => issue.wordSpan.start + offset,
        ).some((wordIndex) => completeSourceWords.has(`${ayahIndex}:${wordIndex}`)),
      )
      // The red mark is useful live feedback, but it is not yet a validated final judgement.
      .map((issue) => ({ ...issue, reviewNeeded: true })),
  }));

  return {
    evidence,
    revealedUntil: base.reachedUntil,
    blocked: [],
    rereading: base.rereading,
    frontier: base.frontier,
    method: "provisional",
    wordsMeta: base.wordsMeta,
    attempts: base.attempts,
    faulty: [],
  };
}
