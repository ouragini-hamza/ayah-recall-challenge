import { describe, expect, it } from "vitest";
import { HeadAccumulator, liveUpdateKey, settledTokenKey, type HeadChunk } from "./live-judge";

// Control-path tests only: these inputs do not simulate recitation or measure model accuracy.
const head = (frames: number, frameMs = 40): HeadChunk => ({
  frames,
  frameMs,
  classes: 2,
  values: new Float32Array(frames * 2).fill(-1),
});
const token = { id: 3, confidence: 0.9, lastMs: 40 };

describe("Live evidence refresh", () => {
  it("refreshes revised settled sounds without relying on their count", () => {
    const acc = new HeadAccumulator();
    acc.add(head(2), head(2), 2, 0);
    expect(liveUpdateKey([token], acc)).not.toBe(liveUpdateKey([{ ...token, id: 4 }], acc));
  });
  it("refreshes changed confidence and timing at the same settled count", () => {
    const acc = new HeadAccumulator();
    acc.add(head(2), head(2), 2, 0);
    expect(liveUpdateKey([token], acc)).not.toBe(
      liveUpdateKey([{ ...token, confidence: null }], acc),
    );
    expect(liveUpdateKey([token], acc)).not.toBe(liveUpdateKey([{ ...token, lastMs: 80 }], acc));
  });
  it("refreshes when delayed tail audio arrives without another settled sound", () => {
    const acc = new HeadAccumulator();
    acc.add(head(2), head(2), 2, 0);
    const before = liveUpdateKey([token], acc);
    acc.add(head(2), head(2), 4, 2);
    expect(liveUpdateKey([token], acc)).not.toBe(before);
  });
  it("does not rescore audio beyond the existing judge's window", () => {
    const acc = new HeadAccumulator();
    acc.add(head(9), head(9), 9, 0);
    const before = liveUpdateKey([token], acc);
    acc.add(head(2), head(2), 11, 9);
    expect(liveUpdateKey([token], acc)).toBe(before);
  });
  it("distinguishes a revised prefix from a newly appended settled sound", () => {
    const prefix = settledTokenKey([token]);
    expect(settledTokenKey([token, { ...token, id: 4 }]).startsWith(prefix)).toBe(true);
    expect(settledTokenKey([{ ...token, confidence: 0.8 }, token]).startsWith(prefix)).toBe(false);
  });
});

describe("Chunk shape and continuity", () => {
  it("rejects truncated head matrices instead of padding them with invented values", () => {
    const acc = new HeadAccumulator();
    acc.add({ ...head(2), values: [-1] }, head(2), 2, 0);
    expect(acc.headSet()).toBeNull();
  });
  it("rejects skipped and duplicate chunks", () => {
    for (const firstFrame of [0, 3]) {
      const acc = new HeadAccumulator();
      acc.add(head(2), head(2), 2, 0);
      acc.add(head(2), head(2), 4, firstFrame);
      expect(acc.usable).toBe(false);
    }
  });
  it("rejects changed frame duration within a take", () => {
    const acc = new HeadAccumulator();
    acc.add(head(2), head(2), 2, 0);
    acc.add(head(2, 20), head(2, 20), 4, 2);
    expect(acc.usable).toBe(false);
  });
  it("rejects non-finite values but accepts valid negative infinity", () => {
    for (const value of [NaN, Infinity]) {
      const acc = new HeadAccumulator();
      acc.add({ ...head(1), values: [value, -1] }, head(1), 1, 0);
      expect(acc.usable).toBe(false);
    }
    const acc = new HeadAccumulator();
    acc.add({ ...head(1), values: [-Infinity, -1] }, head(1), 1, 0);
    expect(acc.usable).toBe(true);
  });
  it("a new take clears an invalid previous take and restores its frame clock", () => {
    const acc = new HeadAccumulator();
    acc.add(head(2, 20), head(2, 20), 2, 1);
    acc.reset();
    expect(acc.frameMs).toBe(40);
    acc.add(head(2), head(2), 2, 0);
    expect(acc.headSet()?.logProbs.frames).toBe(2);
  });
});
