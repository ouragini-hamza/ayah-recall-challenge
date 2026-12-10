import { describe, expect, it } from "vitest";
import type { TajweedChunk } from "@quran-lab/tajweedformer";
import { LiveTrace } from "./live-trace";

const token = (name: string, ms: number) => ({
  id: 1,
  name,
  firstMs: ms,
  peakMs: ms + 10,
  lastMs: ms + 20,
  confidence: 0.91234,
});
const frame = (top1: number) => ({
  top1,
  top1LogProb: -0.12345,
  runnerUp: 0,
  runnerUpLogProb: -3,
  margin: 2.87654,
});

function chunk(index: number, frames: number, tokens: number, settled: number): TajweedChunk {
  return {
    index,
    startMs: index * 320,
    endMs: (index + 1) * 320,
    firstFrame: 0,
    backend: "cpu",
    speech: true,
    heads: {
      names: ["log_probs", "attr_ghunna"],
      get: (name: string) => ({
        frames: 8,
        frameMs: 40,
        classes: name === "log_probs" ? 37 : 4,
      }),
    },
    decoded: {
      text: "",
      tokens: Array.from({ length: tokens }, (_, i) => token(`t${i}`, i * 40)),
      words: [],
      frames: Array.from({ length: frames }, (_, i) => frame(i + 1)),
      settled,
      isFinal: false,
    },
  } as unknown as TajweedChunk;
}

describe("LiveTrace", () => {
  it("keeps only new frames and the tokens that can still change", () => {
    const trace = new LiveTrace();
    trace.start({ modelVersion: "x" });
    trace.addChunk(chunk(0, 8, 3, 1), (id) => `s${id}`);
    trace.addChunk(chunk(1, 16, 5, 3), (id) => `s${id}`);
    const out = trace.toJSON();
    expect(out.chunks[0]!.frames).toHaveLength(8);
    expect(out.chunks[0]!.heads.map((head) => head.name)).toEqual(["log_probs", "attr_ghunna"]);
    expect(out.chunks[1]!.framesFrom).toBe(8);
    expect(out.chunks[1]!.frames).toHaveLength(8);
    expect(out.chunks[1]!.frames[0]).toEqual(["s9", -0.123, 2.877, "s0"]);
    expect(out.chunks[1]!.tokensFrom).toBe(1);
    expect(out.chunks[1]!.tokens).toHaveLength(4);
    expect(out.chunks[1]!.tokens[0]!.confidence).toBe(0.912);
  });

  it("records events and the judge's timeline, and restarts cleanly", () => {
    const trace = new LiveTrace();
    trace.start({});
    trace.addEvent("speechStarted", { atMs: 1200 });
    trace.addVerdict({
      settled: 4,
      heardMs: 900,
      method: "unavailable",
      frontier: 12,
      blocked: [{ ayahIndex: 0, wordIndex: 2 }],
      revealedUntil: [2],
      rereading: [],
      wordsMeta: [
        {
          ayahIndex: 0,
          refWord: 2,
          wordIndex: 2,
          text: "w",
          ids: [],
          heardNames: ["b"],
          status: "recited",
          mismatch: 0.5,
          substituted: 0,
          unsure: false,
        },
        {
          ayahIndex: 0,
          refWord: 3,
          wordIndex: 3,
          text: "x",
          ids: [],
          heardNames: [],
          status: "pending",
          mismatch: 0,
          substituted: 0,
          unsure: false,
        },
      ],
      faulty: ["0:2"],
    });
    const out = trace.toJSON();
    expect(out.events[0]).toMatchObject({ type: "speechStarted", data: { atMs: 1200 } });
    expect(out.verdicts[0]!.words).toHaveLength(1);
    expect(out.verdicts[0]!.words[0]).toMatchObject({ wrong: true, heard: ["b"] });
    expect(JSON.parse(JSON.stringify(trace)).kind).toBe("live-take-trace");
    trace.start({});
    expect(trace.toJSON().events).toHaveLength(0);
  });
});
