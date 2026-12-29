/** The final judgement of a recitation: Quran Lab's word readout, falling back to the sound comparison. */
import type { Ayah } from "@/lib/quran/types";
import type { WordMistake } from "./adapter";
import type { AlignedAyahEvidence } from "./corrections";
import type { Posteriors } from "./ctc";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";
import { applyWordReadout, readCalibration, type HeadSet, type Preset } from "./word-readout";

/** "general" is the default preset; "beginner" is more sensitive but raises false alarms on words said correctly. */
export const WORD_PRESET: Preset = "general";

export type JudgeMethod = "readout" | "greedy";

/** The readout's score of each recited word, keyed `ayahIndex:wordIndex` (source word indexing). */
export type WordScores = Record<string, { score: number; kind: string }>;

export function headSetFrom(get: (name: string) => Posteriors | null | undefined): HeadSet | null {
  const logProbs = get("log_probs");
  const inter1 = get("inter1_log_probs");
  return logProbs && inter1 ? { logProbs, inter1 } : null;
}

export function judgeFinal(
  ayahs: readonly Ayah[],
  run: UnitRun,
  promptWords: number,
  heads: HeadSet | null,
  calibration: Readonly<Record<string, unknown>> | null | undefined,
  preset: Preset = WORD_PRESET,
): {
  evidence: AlignedAyahEvidence[];
  mistakes: WordMistake[];
  method: JudgeMethod;
  wordScores?: WordScores;
} {
  const base = unitDiffToEvidence(ayahs, run, promptWords);
  let readout: ReturnType<typeof applyWordReadout> = null;
  try {
    readout = applyWordReadout(ayahs, base, run, heads, readCalibration(calibration, preset));
  } catch (error) {
    console.error("[final-judge] word readout failed, using the sound comparison", error);
  }
  if (!readout) return { evidence: base.evidence, mistakes: base.mistakes, method: "greedy" };
  // Kept beside the learner's verdict on a mistake, for choosing thresholds later. Changes no judgement.
  const wordScores: WordScores = {};
  for (const meta of base.wordsMeta) {
    const scored = readout.scores.get(`${meta.ayahIndex}:${meta.refWord}`);
    if (scored?.best)
      wordScores[`${meta.ayahIndex}:${meta.wordIndex}`] = {
        score: scored.score,
        kind: scored.best.kind,
      };
  }
  return { evidence: readout.evidence, mistakes: readout.mistakes, method: "readout", wordScores };
}
