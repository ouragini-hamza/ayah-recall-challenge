/** The learner can reveal the next word when they forget it; revealed words are recorded as forgotten. */
import type { Ayah } from "@/lib/quran/types";
import { normalizeWord } from "./arabic";
import type { WordMistake } from "./adapter";
import { sourceWords, type AlignedAyahEvidence } from "./corrections";
import { HINT_NOTE } from "./messages-ar";

export interface HintedWord {
  ayahIndex: number;
  /** Index into sourceWords(ayah.text), the contract's indexing. */
  wordIndex: number;
}

const BASMALAH = ["بسم", "الله", "الرحمن", "الرحيم"];

/** Source indices of the real words of an ayah (waqf signs and a leading Basmalah excluded). */
export function realWordIndexes(ayah: Ayah): number[] {
  const real = sourceWords(ayah.text)
    .map((token, index) => ({ index, norm: normalizeWord(token.text) }))
    .filter((token) => token.norm.length > 0);
  const hasBasmalah =
    ayah.ayahNumber === 1 &&
    ayah.surahNumber !== 1 &&
    real.length > BASMALAH.length &&
    BASMALAH.every((word, k) => real[k]?.norm === word);
  return (hasBasmalah ? real.slice(BASMALAH.length) : real).map((token) => token.index);
}

/** The first word that has not been recited or revealed yet, after the shown prompt words. */
export function nextHintWord(
  ayahs: readonly Ayah[],
  revealedUntil: readonly number[],
  promptWords: number,
  hinted: readonly HintedWord[],
): HintedWord | null {
  const taken = new Set(hinted.map((h) => `${h.ayahIndex}:${h.wordIndex}`));
  for (let a = 0; a < ayahs.length; a++) {
    const indexes = realWordIndexes(ayahs[a]!);
    for (let k = a === 0 ? promptWords : 0; k < indexes.length; k++) {
      const wordIndex = indexes[k]!;
      if (wordIndex < (revealedUntil[a] ?? 0) || taken.has(`${a}:${wordIndex}`)) continue;
      return { ayahIndex: a, wordIndex };
    }
  }
  return null;
}

/** Mark every revealed word as forgotten, merging with any fault already found on it. */
export function applyHints(
  ayahs: readonly Ayah[],
  evidence: readonly AlignedAyahEvidence[],
  mistakes: readonly WordMistake[],
  hinted: readonly HintedWord[],
): { evidence: AlignedAyahEvidence[]; mistakes: WordMistake[] } {
  const out = evidence.map((e) => ({ ...e, issues: e.issues.map((issue) => ({ ...issue })) }));
  const added: WordMistake[] = [];
  for (const { ayahIndex, wordIndex } of hinted) {
    const ayah = ayahs[ayahIndex];
    const target = out[ayahIndex];
    if (!ayah || !target) continue;
    const covering = target.issues.find(
      (issue) => wordIndex >= issue.wordSpan.start && wordIndex < issue.wordSpan.end,
    );
    if (covering) {
      if (!covering.explanation.includes(HINT_NOTE))
        covering.explanation = `${covering.explanation} ${HINT_NOTE}`;
      continue;
    }
    target.issues.push({
      id: `h${ayahIndex}-${wordIndex}`,
      category: "omitted",
      wordSpan: { start: wordIndex, end: wordIndex + 1 },
      explanation: HINT_NOTE,
      confidence: null,
      reviewNeeded: false,
    });
    target.issues.sort((a, b) => a.wordSpan.start - b.wordSpan.start);
    added.push({
      ayahKey: ayah.key,
      wordIndex,
      expected: sourceWords(ayah.text)[wordIndex]?.text ?? "",
      kind: "missed",
    });
  }
  return { evidence: out, mistakes: [...mistakes, ...added] };
}
