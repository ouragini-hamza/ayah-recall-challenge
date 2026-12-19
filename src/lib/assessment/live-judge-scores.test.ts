import { describe, expect, it } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import type { Posteriors } from "./ctc";
import { HeadAccumulator, judgeLive } from "./live-judge";
import { LiveTrace } from "./live-trace";
import type { UnitRun } from "./unit-diff";

const vocab = [
  "<blk>", "|", "ء", "ب", "ت", "ث", "ج", "ح", "خ", "د", "ذ", "ر", "ز", "س", "ش", "ص", "ض", "ط", "ظ", "ع",
  "غ", "ف", "ق", "ك", "ل", "م", "ن", "ه", "و", "ي", "ں", "a", "i", "u", "aa", "ii", "uu", "<foreign>",
];
const units = [29, 31, 4, 31, 28, 34, 11, 34, 1, 25, 32, 26, 31, 1, 24, 22, 31, 28, 25, 32, 1, 25, 32, 30, 1, 13, 36, 2, 32];
const words = [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4];
const ayah: Ayah = {
  key: "16:59",
  globalNumber: 2000,
  surahNumber: 16,
  surahNameArabic: "النحل",
  surahNameEnglish: "An-Nahl",
  ayahNumber: 59,
  juz: 14,
  text: "يَتَوَٰرَىٰ مِنَ ٱلْقَوْمِ مِن سُوٓءِ",
};

function audio(tokens: readonly number[], classes: number): Posteriors {
  const rows: number[] = [];
  const push = (label: number) => {
    const row = new Array<number>(classes).fill(Math.log(0.001 / (classes - 1)));
    row[label] = Math.log(0.999);
    rows.push(...row);
  };
  push(0);
  for (const t of tokens) {
    for (let i = 0; i < 3; i++) push(t);
    push(0);
  }
  return { frames: rows.length / classes, classes, values: rows };
}

describe("live judge: the readout score of each word is kept for the take record", () => {
  const heard = units.filter((id) => id !== 1);
  const run: UnitRun = {
    vocab,
    blankId: 0,
    wordBarId: 1,
    reference: [{ ayahKey: "16:59", units, words, wordCount: 5 }],
    heard: heard.map((id) => ({ id, confidence: 0.99 })),
  };
  const post = audio(heard, vocab.length);
  const heads = new HeadAccumulator();
  const chunk = { frames: post.frames, classes: post.classes, frameMs: 40, values: post.values };
  heads.add(chunk, chunk, post.frames);
  const out = judgeLive([ayah], run, 0, heads, null, post.frames * 40);

  it("gives every scored word its score and the kind of edit behind it", () => {
    const scored = out.wordsMeta.filter((m) => m.readout);
    expect(scored.length).toBeGreaterThan(0);
    for (const m of scored) {
      expect(typeof m.readout!.score).toBe("number");
      expect(m.readout!.kind.length).toBeGreaterThan(0);
    }
  });

  it("writes the score into the trace", () => {
    const trace = new LiveTrace();
    trace.start({});
    trace.addVerdict({
      settled: 1,
      heardMs: 100,
      method: out.method,
      frontier: out.frontier,
      blocked: out.blocked,
      revealedUntil: out.revealedUntil,
      rereading: out.rereading,
      wordsMeta: out.wordsMeta,
      faulty: out.faulty,
    });
    const words = trace.toJSON().verdicts[0]!.words;
    expect(words.some((w) => w.readout !== undefined)).toBe(true);
  });
});
