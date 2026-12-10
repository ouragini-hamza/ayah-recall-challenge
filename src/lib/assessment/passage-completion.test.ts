import { describe, expect, it } from "vitest";
import { hasCompletedFinalWord } from "./passage-completion";
import type { AttemptPart, WordMeta } from "./unit-diff";

const word = (refWord: number): WordMeta => ({
  ayahIndex: 0,
  refWord,
  wordIndex: refWord,
  text: `word-${refWord}`,
  ids: [2, 3],
  heardNames: ["b", "t"],
  status: "recited",
  mismatch: 0,
  substituted: 0,
  unsure: false,
});
const part = (refWord: number, complete: boolean): AttemptPart => ({
  ayahIndex: 0,
  refWord,
  ids: [2, 3],
  heardUnits: complete ? 2 : 1,
  complete,
});

describe("hasCompletedFinalWord", () => {
  it("waits until the final target word has a complete attempt", () => {
    expect(hasCompletedFinalWord(0, [word(0), word(1)], [[part(0, true), part(1, false)]])).toBe(
      false,
    );
    expect(hasCompletedFinalWord(0, [word(0), word(1)], [[part(0, true), part(1, true)]])).toBe(
      true,
    );
  });

  it("does not finish when the final target word was omitted or is absent", () => {
    expect(hasCompletedFinalWord(0, [word(0), word(1)], [[part(0, true)]])).toBe(false);
    expect(hasCompletedFinalWord(0, [word(0)], [])).toBe(false);
    expect(hasCompletedFinalWord(1, [word(0)], [[part(0, true)]])).toBe(false);
  });
});
