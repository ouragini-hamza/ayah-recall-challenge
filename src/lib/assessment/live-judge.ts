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
export const LIVE_PRESET: Preset = "beginner";
/** Frames kept past the last settled sound, as context for the last word. */
const TAIL_FRAMES = 8;

export interface HeadChunk {
  frames: number;
  classes: number;
  frameMs: number;
  values: ArrayLike<number>;
}

/** Only settled sounds affect tracking; tentative words are not evidence of an omission. */
export function settledTokenKey(
  tokens: readonly { id: number; confidence: number | null; lastMs: number }[],
): string {
  return tokens.map((token) => `${token.id}:${token.confidence}:${token.lastMs};`).join("");
}

/** Refresh when relevant audio or settled evidence changes, even with the same token count. */
export function liveUpdateKey(
  tokens: readonly { id: number; confidence: number | null; lastMs: number }[],
  accumulated: HeadAccumulator,
): string {
  const last = tokens.at(-1);
  const limit = last ? Math.ceil(last.lastMs / accumulated.frameMs) + TAIL_FRAMES : 0;
  return `${settledTokenKey(tokens)}|${Math.min(accumulated.frameCount, limit)}:${accumulated.frameMs}:${accumulated.usable}`;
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
  add(
    log: HeadChunk | null,
    inter: HeadChunk | null,
    takeFrames: number | null,
    firstFrame?: number,
  ): void {
    if (!this.ok) return;
    if (
      !log ||
      !inter ||
      log.frames !== inter.frames ||
      log.classes !== inter.classes ||
      !Number.isInteger(log.frames) ||
      log.frames <= 0 ||
      !Number.isInteger(log.classes) ||
      log.classes <= 0 ||
      log.values.length !== log.frames * log.classes ||
      inter.values.length !== inter.frames * inter.classes ||
      !Number.isFinite(log.frameMs) ||
      log.frameMs <= 0 ||
      log.frameMs !== inter.frameMs ||
      (firstFrame !== undefined && firstFrame !== this.frames) ||
      (this.frames > 0 && this.frameLength !== log.frameMs) ||
      Array.from(log.values).some((v) => Number.isNaN(v) || v === Infinity) ||
      Array.from(inter.values).some((v) => Number.isNaN(v) || v === Infinity)
    ) {
      this.ok = false;
      return;
    }
    if (this.classes !== 0 && this.classes !== log.classes) {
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

  get frameCount(): number {
    return this.frames;
  }

  /** The take so far, cut to `limitFrames` when given. Null when the chunks could not be joined safely. */
  headSet(limitFrames?: number): HeadSet | null {
    if (!this.usable) return null;
    const frames = Math.min(this.frames, limitFrames ?? this.frames);
    if (!Number.isInteger(frames) || frames <= 0) return null;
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
    this.frameLength = 40;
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
  method: "readout" | "greedy";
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
  const plain: LiveJudgement = {
    evidence: base.evidence,
    revealedUntil: base.revealedUntil,
    blocked: base.blocked,
    rereading: base.rereading,
    frontier: base.frontier,
    method: "greedy",
    wordsMeta: base.wordsMeta,
    faulty: [],
  };
  if (!accumulated || heardMs === null) return plain;
  try {
    const limit = Math.ceil(heardMs / accumulated.frameMs) + TAIL_FRAMES;
    const heads = accumulated.headSet(limit);
    const out = applyWordReadout(ayahs, base, run, heads, {
      ...readCalibration(calibration, LIVE_PRESET),
      ...(cache ? { cache } : {}),
    });
    if (!out) return plain;
    const faulty = new Set<string>();
    for (const meta of base.wordsMeta) {
      if (meta.status !== "recited" && meta.status !== "omitted") continue;
      const covered = out.evidence[meta.ayahIndex]?.issues.some(
        (issue) => meta.wordIndex >= issue.wordSpan.start && meta.wordIndex < issue.wordSpan.end,
      );
      const key = `${meta.ayahIndex}:${meta.refWord}`;
      // A word read wrongly and then read again right stays wrong (it is shown red) but no longer holds the learner up.
      if (covered && !out.corrected.has(key)) faulty.add(key);
    }
    const held = holdBack(base.wordsMeta, faulty, base.reachedUntil);
    return {
      evidence: out.evidence,
      ...held,
      rereading: base.rereading,
      frontier: base.frontier,
      method: "readout",
      wordsMeta: base.wordsMeta,
      faulty: [...faulty],
    };
  } catch (error) {
    console.error("[live-judge] readout failed, using the plain comparison", error);
    return plain;
  }
}
