/**
 * Live progress alignment.
 *
 * It deliberately does not issue error verdicts: the current local word scorer is not the exact
 * vector-verified Quran Lab engine. Use the aligned reference only to reveal how far the reader got.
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
  /** No live error verdict is issued until the exact feedback engine is validated. */
  method: "unavailable";
  /** Word-level alignment details retained for the local diagnostic trace. */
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
  // Live alignment is used only to reveal progress. Until the exact calibrated
  // engine is integrated and vector-verified, it must not mark words wrong or
  // block the learner based on a greedy/approximate sound comparison.
  const reviewEvidence = base.evidence.map((ayah) => ({
    ...ayah,
    complete: false,
    reviewNeeded: true,
    issues: [],
  }));
  return {
    evidence: reviewEvidence,
    revealedUntil: base.reachedUntil,
    blocked: [],
    rereading: base.rereading,
    frontier: base.frontier,
    method: "unavailable",
    wordsMeta: base.wordsMeta,
    attempts: base.attempts,
    faulty: [],
  };
}
