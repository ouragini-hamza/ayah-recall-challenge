/**
 * Live judging with the model's own calibrated word readout.
 *
 * The plain comparison of heard and expected sounds is too unreliable to judge a word (it marks words the
 * learner got right). While the learner recites, every chunk brings the model's raw output; joined together
 * they are the same heads the final judge uses, so a word is judged live by Quran Lab's likelihood-ratio
 * readout. The plain comparison still decides which words have been reached, and is the fallback.
 */
import type { Ayah } from "@/lib/quran/types";
import type { AlignedAyahEvidence } from "./corrections";
import {
  holdBack,
  unitDiffToEvidence,
  type UnitRun,
  type WordMeta,
  type WordRef,
} from "./unit-diff";
import {
  applyWordReadout,
  readCalibration,
  type HeadSet,
  type Preset,
  type WordScore,
} from "./word-readout";

/** Live and final judging use the same threshold, so a word is not wrong in one and right in the other. */
export const LIVE_PRESET: Preset = "general";
/** Frames kept past the last settled sound, as context for the last word. */
const TAIL_FRAMES = 8;

export interface HeadChunk {
  frames: number;
  classes: number;
  frameMs: number;
  values: ArrayLike<number>;
}

/** Joins the heads of the chunks of one take, in order, and refuses anything that does not add up. */
export class HeadAccumulator {
  private logProbs: Float32Array[] = [];
  private inter1: Float32Array[] = [];
  private frames = 0;
  private classes = 0;
  private frameLength = 40;
  private ok = true;

  /** `takeFrames`: how many frames the take has so far according to the decoded layer, to cross-check. */
  add(log: HeadChunk | null, inter: HeadChunk | null, takeFrames: number | null): void {
    if (!this.ok) return;
    // A model may emit a silent/empty update while the decoded take has not advanced.
    // Ignore it only when both heads are absent (or both have zero frames) AND the frame
    // counter confirms that no audio was added. A one-sided/misaligned update invalidates
    // the accumulator so we safely fall back to the non-readout judge.
    if (!log && !inter) {
      if (takeFrames !== null && takeFrames === this.frames) return;
      this.ok = false;
      return;
    }
    if (!log || !inter || log.frames !== inter.frames || log.classes !== inter.classes) {
      this.ok = false;
      return;
    }
    if (log.frames === 0 && inter.frames === 0) {
      if (takeFrames !== null && takeFrames === this.frames) return;
      this.ok = false;
      return;
    }
    if (
      log.frames < 0 || log.classes <= 0 ||
      log.values.length !== log.frames * log.classes ||
      inter.values.length !== inter.frames * inter.classes ||
      !Number.isFinite(log.frameMs) || log.frameMs <= 0 ||
      !Number.isFinite(inter.frameMs) || inter.frameMs !== log.frameMs ||
      (this.classes !== 0 && this.classes !== log.classes) ||
      (this.frames > 0 && this.frameLength !== log.frameMs)
    ) {
      this.ok = false;
      return;
    }
    this.classes = log.classes;
    this.frameLength = log.frameMs;
    this.logProbs.push(Float32Array.from(log.values));
    this.inter1.push(Float32Array.from(inter.values));
    this.frames += log.frames;
    if (takeFrames !== null && takeFrames !== this.frames) this.ok = false;
  }

  get usable(): boolean {
    return this.ok && this.frames > 0;
  }

  get frameMs(): number {
    return this.frameLength;
  }

  /** The take so far, cut to `limitFrames` when given. Null when the chunks could not be joined safely. */
  headSet(limitFrames?: number): HeadSet | null {
    if (!this.usable) return null;
    const frames = Math.min(this.frames, limitFrames ?? this.frames);
    const join = (parts: Float32Array[]) => {
      const out = new Float32Array(frames * this.classes);
      let at = 0;
      for (const part of parts) {
        if (at >= out.length) break;
        const take = Math.min(part.length, out.length - at);
        out.set(part.subarray(0, take), at);
        at += take;
      }
      return { frames, classes: this.classes, values: out };
    };
    return { logProbs: join(this.logProbs), inter1: join(this.inter1) };
  }

  reset(): void {
    this.logProbs = [];
    this.inter1 = [];
    this.frames = 0;
    this.classes = 0;
    this.ok = true;
  }
}

export interface LiveJudgement {
  evidence: AlignedAyahEvidence[];
  revealedUntil: number[];
  blocked: WordRef[];
  /** Words the learner is reading again: shown apart and not judged again. */
  rereading: WordRef[];
  /** How far the learner has got (expected sounds); pass it back as `minEnd` on the next update. */
  frontier: number;
  /** `readout`: judged by the calibrated readout. `greedy`: the plain comparison (letters only). */
  method: "unavailable";
  /** For the take record only: every word with what was heard for it, and the keys of the words judged wrong. */
  wordsMeta: WordMeta[];
  faulty: string[];
}

export function judgeLive(
  ayahs: readonly Ayah[],
  run: UnitRun,
  promptWords: number,
  accumulated: HeadAccumulator | null,
  calibration: Readonly<Record<string, unknown>> | null | undefined,
  /** End of the last settled sound, in ms; null when nothing is settled yet. */
  heardMs: number | null,
  /** Scores of the words said long enough ago, kept between updates so only the last words are scored again. */
  cache?: Map<string, WordScore>,
  /** Where the learner had already got to, so a re-read fragment is not matched to an earlier passage. */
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
    revealedUntil: base.revealedUntil,
    blocked: [],
    rereading: base.rereading,
    frontier: base.frontier,
    method: "unavailable",
    wordsMeta: base.wordsMeta,
    faulty: [],
  };
}
