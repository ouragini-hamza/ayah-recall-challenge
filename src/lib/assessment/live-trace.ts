/**
 * A record of one live take, for tuning the judge: what the model heard and when, the events it raised, and a
 * timeline of what the judge decided. No audio. Only the part of the take that can still change is stored per
 * chunk, so the record stays small.
 */
import type { TajweedChunk } from "@quran-lab/tajweedformer";
import type { WordMeta } from "./unit-diff";

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export interface TraceToken {
  name: string;
  firstMs: number;
  peakMs: number;
  lastMs: number;
  confidence: number | null;
}

export interface TraceChunk {
  index: number;
  /** Milliseconds since the take started, on the device clock: when the chunk reached the app. */
  wallMs: number;
  startMs: number;
  endMs: number;
  speech: boolean;
  /** Every official head emitted in this chunk (metadata only, no large probability arrays). */
  heads: { name: string; frameMs: number; frames: number; classes: number }[];
  /** Backward-compatible summary of the primary log-probability head. */
  headFrames: number | null;
  frameMs: number | null;
  /** Leading tokens that will not change (whole take). */
  settled: number;
  /** Tokens of the take from this index on; the ones before it did not change since the last chunk. */
  tokensFrom: number;
  tokens: TraceToken[];
  /** Index (in the take) of the first frame in `frames`. */
  framesFrom: number;
  /** Per new frame: [best sound, its log-prob, margin over the runner-up, runner-up sound]. */
  frames: [string, number, number, string][];
}

export interface TraceEvent {
  wallMs: number;
  type: string;
  data: Record<string, unknown>;
}

export interface TraceVerdict {
  wallMs: number;
  settled: number;
  /** End of the last settled sound, in the take's own time. */
  heardMs: number | null;
  method: string;
  /** How far the learner had got when this was judged (the `minEnd` the judge was given). */
  frontier: number;
  blocked: { a: number; w: number }[];
  revealedUntil: number[];
  rereading: { a: number; w: number }[];
  /** The last words reached, with what was heard for each and whether the judge counted it wrong. */
  words: {
    a: number;
    w: number;
    text: string;
    status: string;
    mismatch: number;
    unsure: boolean;
    heard: string[];
    wrong: boolean;
  }[];
}

export class LiveTrace {
  private t0 = clock();
  private meta: Record<string, unknown> = {};
  private frames = 0;
  private prevSettled = 0;
  private chunks: TraceChunk[] = [];
  private events: TraceEvent[] = [];
  private verdicts: TraceVerdict[] = [];

  start(meta: Record<string, unknown>): void {
    this.t0 = clock();
    this.meta = meta;
    this.frames = 0;
    this.prevSettled = 0;
    this.chunks = [];
    this.events = [];
    this.verdicts = [];
  }

  private wall(): number {
    return Math.round(clock() - this.t0);
  }

  get size(): number {
    return this.chunks.length;
  }

  addChunk(chunk: TajweedChunk, nameOf: (id: number) => string): void {
    const decoded = chunk.decoded;
    const framesFrom = this.frames;
    const fresh = decoded.frames.slice(framesFrom);
    this.frames = decoded.frames.length;
    const tokensFrom = Math.min(this.prevSettled, decoded.tokens.length);
    this.prevSettled = decoded.settled;
    const head = chunk.heads.get("log_probs");
    const heads = chunk.heads.names.flatMap((name) => {
      const value = chunk.heads.get(name);
      return value
        ? [{ name, frameMs: value.frameMs, frames: value.frames, classes: value.classes }]
        : [];
    });
    this.chunks.push({
      index: chunk.index,
      wallMs: this.wall(),
      startMs: chunk.startMs,
      endMs: chunk.endMs,
      speech: chunk.speech,
      heads,
      headFrames: head ? head.frames : null,
      frameMs: head ? head.frameMs : null,
      settled: decoded.settled,
      tokensFrom,
      tokens: decoded.tokens.slice(tokensFrom).map((t) => ({
        name: t.name,
        firstMs: t.firstMs,
        peakMs: t.peakMs,
        lastMs: t.lastMs,
        confidence: t.confidence === null ? null : r3(t.confidence),
      })),
      framesFrom,
      frames: fresh.map((f) => [
        nameOf(f.top1),
        r3(f.top1LogProb),
        r3(f.margin),
        nameOf(f.runnerUp),
      ]),
    });
  }

  addEvent(type: string, data: Record<string, unknown> = {}): void {
    this.events.push({ wallMs: this.wall(), type, data });
  }

  addVerdict(input: {
    settled: number;
    heardMs: number | null;
    method: string;
    frontier: number;
    blocked: readonly { ayahIndex: number; wordIndex: number }[];
    revealedUntil: readonly number[];
    rereading: readonly { ayahIndex: number; wordIndex: number }[];
    wordsMeta: readonly WordMeta[];
    faulty: readonly string[];
  }): void {
    const wrong = new Set(input.faulty);
    const reached = input.wordsMeta.filter((m) => m.status !== "pending" && m.status !== "unknown");
    const ref = (r: { ayahIndex: number; wordIndex: number }) => ({
      a: r.ayahIndex,
      w: r.wordIndex,
    });
    this.verdicts.push({
      wallMs: this.wall(),
      settled: input.settled,
      heardMs: input.heardMs,
      method: input.method,
      frontier: input.frontier,
      blocked: input.blocked.map(ref),
      revealedUntil: [...input.revealedUntil],
      rereading: input.rereading.map(ref),
      words: reached.slice(-6).map((m) => ({
        a: m.ayahIndex,
        w: m.wordIndex,
        text: m.text,
        status: m.status,
        mismatch: r3(m.mismatch),
        unsure: m.unsure,
        heard: m.heardNames,
        wrong: wrong.has(`${m.ayahIndex}:${m.refWord}`),
      })),
    });
  }

  toJSON() {
    return {
      kind: "live-take-trace",
      version: 1,
      note: "No audio. Times in ms; wallMs is the device clock since the take started.",
      meta: this.meta,
      events: this.events,
      chunks: this.chunks,
      verdicts: this.verdicts,
    };
  }
}

export function downloadJson(fileName: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
