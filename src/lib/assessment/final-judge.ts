/** Final candidate analysis. This app does not yet implement Quran Lab's exact vector-verified engine. */
import type { Ayah } from "@/lib/quran/types";
import type { WordMistake } from "./adapter";
import type { AlignedAyahEvidence } from "./corrections";
import type { Posteriors } from "./ctc";
import { unitDiffToEvidence, type UnitRun } from "./unit-diff";
import { applyWordReadout, readCalibration, type HeadSet, type Preset } from "./word-readout";

/** Quran Lab's documented learner default is strict. */
export const WORD_PRESET: Preset = "strict";

export type JudgeMethod = "experimental" | "unavailable";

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
  const reviewOnly = () => ({
    evidence: ayahs.map((ayah) => ({
      ayahKey: ayah.key,
      referenceText: ayah.text,
      complete: false,
      reviewNeeded: true,
      issues: [],
    })),
    mistakes: [] as WordMistake[],
    method: "unavailable" as const,
  });
  const settings = readCalibration(calibration, preset);
  if (!heads || !settings) return reviewOnly();

  const base = unitDiffToEvidence(ayahs, run, promptWords);
  try {
    const readout = applyWordReadout(ayahs, base, run, heads, settings);
    if (!readout) return reviewOnly();
    // The current implementation is a local-window approximation, not the exact
    // whole-sequence engine the shipped thresholds were fitted for. Keep every
    // candidate explicitly review-only and never count it as a confirmed mistake.
    return {
      evidence: readout.evidence.map((ayah) => ({
        ...ayah,
        complete: false,
        reviewNeeded: true,
        issues: ayah.issues.map((issue) => ({ ...issue, reviewNeeded: true })),
      })),
      mistakes: [],
      method: "experimental" as const,
    };
  } catch (error) {
    console.error("[final-judge] experimental candidate analysis failed", error);
    return reviewOnly();
  }
}
