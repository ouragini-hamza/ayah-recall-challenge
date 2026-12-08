/** The final judgement of a recitation: Quran Lab's word readout, falling back to the sound comparison. */
import type { Ayah } from "@/lib/quran/types";
import type { WordMistake } from "./adapter";
import type { AlignedAyahEvidence } from "./corrections";
import type { Posteriors } from "./ctc";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";
import { applyWordReadout, readCalibration, type HeadSet, type Preset } from "./word-readout";

/** Balanced default: use the model calibration general preset; stricter presets require validation on real recitations. */
export const WORD_PRESET: Preset = "general";

export type JudgeMethod = "readout" | "greedy";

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
): { evidence: AlignedAyahEvidence[]; mistakes: WordMistake[]; method: JudgeMethod } {
  const base = unitDiffToEvidence(ayahs, run, promptWords);
  let readout: ReturnType<typeof applyWordReadout> = null;
  try {
    readout = applyWordReadout(ayahs, base, run, heads, readCalibration(calibration, preset));
  } catch (error) {
    console.error("[final-judge] word readout failed, using the sound comparison", error);
  }
  return readout
    ? { evidence: readout.evidence, mistakes: readout.mistakes, method: "readout" }
    : { evidence: base.evidence, mistakes: base.mistakes, method: "greedy" };
}
