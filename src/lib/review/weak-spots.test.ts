import { describe, expect, it } from "vitest";

import { HINT_NOTE } from "@/lib/assessment/messages-ar";
import { LEVELS } from "@/lib/exam/levels";
import { buildPromptExcerpt, selectSmartStarts } from "@/lib/exam/selection";
import type { Ayah } from "@/lib/quran/types";
import type { ExamSession } from "@/lib/session/types";
import { detectedMistakes, reviewedCorrections, toReview, type Verdict } from "./review";
import { MASTERY_GAP_MS, mistakePassages, reviewData, weakSpots } from "./weak-spots";

// Placeholder tokens, not Quran text: the logic only needs distinct words.
const ayah = (n: number): Ayah =>
  ({
    key: `2:${n}`,
    surahNumber: 2,
    ayahNumber: n,
    text: "ا ب ت ث ج ح خ د ذ ر",
  }) as Ayah;
const range = Array.from({ length: 30 }, (_, i) => ayah(i + 1));
const DAY = 24 * 60 * 60 * 1000;

interface Options {
  at: number;
  /** Red word indexes per ayah of the passage. */
  wrong?: number[][];
  verdict?: Verdict;
  confirmed?: boolean;
  level?: "medium" | "expert";
  hinted?: boolean;
}

function session(
  ayahs: Ayah[],
  {
    at,
    wrong = [],
    verdict = "mistake",
    confirmed = true,
    level = "medium",
    hinted = false,
  }: Options,
): ExamSession {
  const assessment = {
    status: "completed" as const,
    providerId: "test",
    transcript: "",
    mistakes: [],
    method: "readout" as const,
    wordScores: { "0:4": { score: 7.5, kind: "sub" } },
    corrections: {
      ayahs: ayahs.map((a, i) => ({
        ayahKey: a.key,
        referenceText: a.text,
        state: wrong[i]?.length ? ("issues" as const) : ("correct" as const),
        issues: (wrong[i] ?? []).map((w) => ({
          id: `${i}-${w}`,
          category: "substituted" as const,
          ayahKey: a.key,
          wordSpan: { start: w, end: w + 1 },
          sourceSpan: { start: 0, end: 1, text: "" },
          explanation: hinted ? HINT_NOTE : "x",
          confidence: null,
          reviewNeeded: false,
        })),
      })),
    },
  };
  const found = detectedMistakes(ayahs, assessment).map((m) => ({
    ...m,
    verdict,
    decided: confirmed,
  }));
  return {
    settings: { level },
    rounds: [{ ayahs, finishedAt: at, assessment, review: toReview(found, confirmed ? at : null) }],
  } as unknown as ExamSession;
}

const passage = [ayah(5), ayah(6)];

describe("mistake review", () => {
  it("keeps every mistake by default and drops a removed one from the passage", () => {
    const s = session(passage, { at: 1, wrong: [[4]] });
    const { assessment, ayahs } = s.rounds[0]!;
    const found = detectedMistakes(ayahs, assessment);
    expect(found).toMatchObject([{ ayahKey: "2:5", word: "ج", verdict: "mistake", score: 7.5 }]);
    if (assessment?.status !== "completed") throw new Error("unreachable");
    const report = reviewedCorrections(
      assessment.corrections!,
      toReview([{ ...found[0]!, verdict: "correct" }], 1),
    );
    expect(report.ayahs[0]).toMatchObject({ state: "correct", issues: [] });
  });

  it("does not let a revealed word be removed", () => {
    const s = session(passage, { at: 1, wrong: [[4]], hinted: true, verdict: "correct" });
    const { assessment, ayahs, review } = s.rounds[0]!;
    expect(detectedMistakes(ayahs, assessment, review)[0]).toMatchObject({
      source: "hint",
      verdict: "mistake",
    });
  });

  it("exports only the verdicts the learner chose, with the score", () => {
    expect(
      reviewData([session(passage, { at: 1, wrong: [[4]], verdict: "correct" })]),
    ).toMatchObject([
      { verdict: "correct", score: 7.5, kind: "sub", level: "medium", method: "readout" },
    ]);
    expect(reviewData([session(passage, { at: 1, wrong: [[4]], confirmed: false })])).toEqual([]);
  });
});

describe("weakSpots", () => {
  const mistake = session(passage, { at: 0, wrong: [[4]] });
  const clean = (at: number) => session(passage, { at });

  it("counts every red word the learner did not remove", () => {
    expect(weakSpots([mistake])).toMatchObject([{ ayah: { key: "2:5" }, count: 1 }]);
    expect(weakSpots([session(passage, { at: 0, wrong: [[4]], verdict: "correct" })])).toEqual([]);
    expect(weakSpots([session(passage, { at: 0, wrong: [[4]], confirmed: false })])).toHaveLength(
      1,
    );
  });

  it("is mastered after two clean reads a day apart, not two close together", () => {
    expect(weakSpots([mistake, clean(DAY), clean(DAY + 1000)])).toHaveLength(1);
    expect(weakSpots([clean(DAY + MASTERY_GAP_MS), mistake, clean(DAY)])).toHaveLength(0);
  });

  it("starts over after a new mistake", () => {
    const again = session(passage, { at: 2 * DAY, wrong: [[4]] });
    expect(weakSpots([mistake, clean(DAY), again, clean(3 * DAY)])).toMatchObject([{ count: 2 }]);
  });

  it("does not count a read where the weak word was shown in the prompt", () => {
    const early = session(passage, { at: 0, wrong: [[1]] });
    expect(weakSpots([early, clean(DAY), clean(3 * DAY)])).toHaveLength(1);
    const hidden = (at: number) => session(passage, { at, level: "expert" });
    expect(weakSpots([early, hidden(DAY), hidden(3 * DAY)])).toHaveLength(0);
  });
});

describe("mistakePassages", () => {
  const spots = weakSpots([
    session([ayah(10), ayah(11)], { at: 0, wrong: [[4], [4]] }),
    session([ayah(25)], { at: 0, wrong: [[4]] }),
  ]);

  it("covers each weak ayah once, with an ayah before it when possible", () => {
    const passages = mistakePassages(range, spots, { ayahsPerRound: 3, rounds: 10, now: DAY });
    expect(passages.map((p) => p[0]!.key).sort()).toEqual(["2:24", "2:9"]);
  });

  it("gives nothing when the range holds no weak ayah", () => {
    expect(mistakePassages(range.slice(0, 5), spots, { ayahsPerRound: 3, rounds: 3 })).toEqual([]);
  });
});

describe("levels", () => {
  it("shows five, three, one or no words", () => {
    expect(
      Object.values(LEVELS).map(
        (l) => buildPromptExcerpt(ayah(5), l.promptWords).words.split(" ").filter(Boolean).length,
      ),
    ).toEqual([5, 3, 1, 0]);
  });
});

describe("weak ayahs in normal selection", () => {
  it("are chosen more often, even when recited today", () => {
    const keys = range.map((a) => a.key);
    let seed = 1;
    const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const run = (weakKeys?: Set<string>) =>
      Array.from({ length: 2000 }, () =>
        selectSmartStarts(keys, {
          ayahsPerRound: 1,
          rounds: 1,
          history: [{ ayahKeys: ["2:8"], at: 0 }],
          now: 0,
          rng,
          ...(weakKeys ? { weakKeys } : {}),
        }),
      ).filter(([start]) => start === 7).length;
    expect(run(new Set(["2:8"]))).toBeGreaterThan(run() * 10);
  });
});
