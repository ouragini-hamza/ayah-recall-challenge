/**
 * Quran Lab's documented word readout, implemented from the calibration description:
 * for every word, try each single edit of its expected sounds (another consonant, another vowel,
 * a deleted sound, an inserted vowel); the word's score is the largest log-likelihood ratio, in nats,
 * by which an edited word explains the audio better than the expected word, fused over the model's
 * final and intermediate heads. A word is flagged when its score reaches the preset's threshold.
 *
 * Differences from the description, because the SDK ships data but no scorer:
 *  - the likelihoods are computed on a window of frames around the word (with two neighbouring sounds
 *    on each side as context) instead of the whole recitation, which makes the score a close
 *    approximation of the full-sequence ratio;
 *  - the scored path is the expected recitation of the words the learner actually recited
 *    (omitted words dropped), not a lattice of reading variants.
 * Both heads have the word bar merged into blank, so the check works whether or not the model
 * emits word bars.
 */
import type { Ayah } from "@/lib/quran/types";
import type { AlignedAyahEvidence } from "./corrections";
import type { WordMistake } from "./adapter";
import { ctcAlign, ctcLogLik, logAddExp, NEG, type Posteriors } from "./ctc";
import {
  extraMessage,
  faultDetail,
  missingMessage,
  swapMessage,
  wordFaultMessage,
} from "./messages-ar";
import { WRONG_WORD_SHARE, type UnitDiffResult, type UnitRun } from "./unit-diff";

export interface Fusion {
  consSub: number;
  consDel: number;
  other: number;
  clip: readonly [number, number];
}

export const DEFAULT_FUSION: Fusion = { consSub: 0.5, consDel: 0.5, other: 0.8, clip: [-30, 30] };
/** Quran Lab's published thresholds for the word readout; the model's own calibration overrides them. */
export const DEFAULT_TAU = { strict: 7.0224, general: 5.5368, beginner: 3.9759 } as const;
export type Preset = keyof typeof DEFAULT_TAU;

const VOWEL_NAMES = new Set(["a", "i", "u", "aa", "ii", "uu"]);
/** Frames of extra audio on each side of the local window. */
const MARGIN_FRAMES = 4;
/** Neighbouring sounds kept on each side of a word as context. */
const CONTEXT_TOKENS = 2;

export interface HeadSet {
  logProbs: Posteriors;
  inter1: Posteriors;
}

export interface Alphabet {
  blank: number;
  bar: number;
  consonants: number[];
  vowels: number[];
}

export function alphabetFrom(
  vocab: readonly (string | null)[],
  blank: number,
  bar: number,
): Alphabet {
  const consonants: number[] = [];
  const vowels: number[] = [];
  vocab.forEach((name, id) => {
    if (name === null || id === blank || id === bar || name.startsWith("<")) return;
    (VOWEL_NAMES.has(name) ? vowels : consonants).push(id);
  });
  return { blank, bar, consonants, vowels };
}

/** Fusion weights and the word thresholds from the model's own calibration, when present. */
export function readCalibration(
  data: Readonly<Record<string, unknown>> | null | undefined,
  preset: Preset,
): { tau: number; fusion: Fusion } {
  const fusionData = (data?.["fusion"] ?? null) as {
    a?: { cons_sub?: number; cons_del?: number; default?: number };
    clip?: [number, number];
  } | null;
  const word = (data?.["word"] ?? null) as {
    presets?: Record<string, { tau?: number }>;
  } | null;
  const validWeight = (value: unknown, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
      ? value
      : fallback;
  const candidateTau = word?.presets?.[preset]?.tau;
  const tau =
    typeof candidateTau === "number" && Number.isFinite(candidateTau) && candidateTau > 0
      ? candidateTau
      : DEFAULT_TAU[preset];
  const candidateClip = fusionData?.clip;
  const clip =
    Array.isArray(candidateClip) &&
    candidateClip.length === 2 &&
    typeof candidateClip[0] === "number" &&
    typeof candidateClip[1] === "number" &&
    Number.isFinite(candidateClip[0]) &&
    Number.isFinite(candidateClip[1]) &&
    candidateClip[0] < candidateClip[1]
      ? [candidateClip[0], candidateClip[1]] as const
      : DEFAULT_FUSION.clip;
  return {
    tau,
    fusion: {
      consSub: validWeight(fusionData?.a?.cons_sub, DEFAULT_FUSION.consSub),
      consDel: validWeight(fusionData?.a?.cons_del, DEFAULT_FUSION.consDel),
      other: validWeight(fusionData?.a?.default, DEFAULT_FUSION.other),
      clip,
    },
  };
}

type EditKind = "cons_sub" | "vowel_sub" | "cons_del" | "vowel_del" | "vowel_ins";
export interface Edit {
  kind: EditKind;
  tokens: number[];
  /** Fusion weight for this kind of edit. */
  a: number;
  /** Sound in the expected word that was edited (or the sound the insertion follows). */
  from: number;
  /** Sound the edit introduces, when it introduces one. */
  to: number | null;
}

/** Every single edit inside a word's window, as the calibration describes. */
export function editsOf(word: readonly number[], al: Alphabet, fusion: Fusion): Edit[] {
  const isVowel = new Set(al.vowels);
  const out: Edit[] = [];
  const n = word.length;
  for (let p = 0; p < n; p++) {
    const token = word[p]!;
    const vowel = isVowel.has(token);
    for (const other of vowel ? al.vowels : al.consonants) {
      if (other === token) continue;
      const tokens = [...word];
      tokens[p] = other;
      out.push({
        kind: vowel ? "vowel_sub" : "cons_sub",
        tokens,
        a: vowel ? fusion.other : fusion.consSub,
        from: token,
        to: other,
      });
    }
    if (n > 1)
      out.push({
        kind: vowel ? "vowel_del" : "cons_del",
        tokens: [...word.slice(0, p), ...word.slice(p + 1)],
        a: vowel ? fusion.other : fusion.consDel,
        from: token,
        to: null,
      });
    if (!vowel && !(p + 1 < n && isVowel.has(word[p + 1]!)))
      for (const v of al.vowels)
        out.push({
          kind: "vowel_ins",
          tokens: [...word.slice(0, p + 1), v, ...word.slice(p + 1)],
          a: fusion.other,
          from: token,
          to: v,
        });
  }
  return out;
}

/** The head with the word bar merged into blank, as a flat Float64Array of the same shape. */
function mergeBar(post: Posteriors, blank: number, bar: number): Posteriors {
  const { frames, classes, values } = post;
  const out = new Float64Array(frames * classes);
  for (let t = 0; t < frames; t++) {
    const row = t * classes;
    for (let c = 0; c < classes; c++) out[row + c] = values[row + c]!;
    out[row + blank] = logAddExp(values[row + blank]!, values[row + bar]!);
    out[row + bar] = NEG;
  }
  return { frames, classes, values: out };
}

export interface WordScore {
  score: number;
  best: Edit | null;
}

/** Score each word (given as its expected sounds, word bars excluded). Null when the audio cannot be aligned. */
export function scoreWords(
  heads: HeadSet,
  al: Alphabet,
  words: readonly (readonly number[])[],
  fusion: Fusion = DEFAULT_FUSION,
  /** Scores already known for some words (same positions): those words are not scored again. */
  known?: readonly (WordScore | null)[],
): WordScore[] | null {
  if (
    heads.logProbs.frames !== heads.inter1.frames ||
    heads.logProbs.classes !== heads.inter1.classes
  )
    return null;
  const final = mergeBar(heads.logProbs, al.blank, al.bar);
  const inter = mergeBar(heads.inter1, al.blank, al.bar);
  const seq: number[] = [];
  const ranges = words.map((word) => {
    const start = seq.length;
    seq.push(...word);
    return [start, seq.length] as const;
  });
  const aligned = ctcAlign(final, al.blank, seq);
  if (!aligned) return null;
  const T = final.frames;
  const [lo, hi] = fusion.clip;
  return words.map((word, w) => {
    const have = known?.[w];
    if (have) return have;
    if (word.length === 0) return { score: lo, best: null };
    const [i0, i1] = ranges[w]!;
    const c0 = Math.max(0, i0 - CONTEXT_TOKENS);
    const c1 = Math.min(seq.length, i1 + CONTEXT_TOKENS);
    const f0 = Math.max(0, aligned.start[c0]! - MARGIN_FRAMES);
    const f1 = Math.min(T, aligned.end[c1 - 1]! + MARGIN_FRAMES);
    const left = seq.slice(c0, i0);
    const right = seq.slice(i1, c1);
    const base = (head: Posteriors) =>
      ctcLogLik(head, al.blank, [...left, ...word, ...right], f0, f1);
    const baseFinal = base(final);
    const baseInter = base(inter);
    let best: WordScore = { score: lo, best: null };
    for (const edit of editsOf(word, al, fusion)) {
      const tokens = [...left, ...edit.tokens, ...right];
      const dFinal = ctcLogLik(final, al.blank, tokens, f0, f1) - baseFinal;
      const dInter = ctcLogLik(inter, al.blank, tokens, f0, f1) - baseInter;
      const fused = Math.min(hi, Math.max(lo, edit.a * dFinal + (1 - edit.a) * dInter));
      if (fused > best.score) best = { score: fused, best: edit };
    }
    return best;
  });
}

/** What the learner did, in Arabic: the edit that explains the audio best is what was actually said. */
function describeEdit(edit: Edit, name: (id: number) => string) {
  switch (edit.kind) {
    case "cons_sub":
    case "vowel_sub":
      return swapMessage(name(edit.from), name(edit.to!));
    case "cons_del":
    case "vowel_del":
      return missingMessage([name(edit.from)]);
    case "vowel_ins":
      return extraMessage([name(edit.to!)], name(edit.from));
  }
}

/** What was heard for a word: the sounds the model decoded, or else the edit that explains the audio best. */
function heardForm(
  meta: { ids: number[]; heardNames: string[] },
  edit: Edit,
  name: (id: number) => string,
): string[] {
  const expected = meta.ids.map(name);
  const same =
    meta.heardNames.length === expected.length &&
    meta.heardNames.every((n, i) => n === expected[i]);
  return !same && meta.heardNames.length > 0 ? meta.heardNames : edit.tokens.map(name);
}

/**
 * A word's score no longer changes once this many words have been said after it: its audio window and its
 * neighbouring sounds are complete. Live judging keeps such scores, so each update scores only the last words.
 */
export const STABLE_AFTER = 3;

/**
 * Replace the greedy faults of a comparison with Quran Lab's calibrated word readout.
 * Omitted words keep coming from the comparison (the readout cannot see a missing word).
 * Returns null when the heads are unusable, so callers can fall back to the comparison.
 */
export function applyWordReadout(
  ayahs: readonly Ayah[],
  base: UnitDiffResult,
  run: UnitRun,
  heads: HeadSet | null,
  options: { tau: number; fusion?: Fusion; cache?: Map<string, WordScore> },
): {
  evidence: AlignedAyahEvidence[];
  mistakes: WordMistake[];
  scores: Map<string, WordScore>;
  /**
   * Words judged wrong whose latest complete reading, after the first, is right by the same readout. They stay
   * wrong (the first reading decides); the live view lets the learner on instead of holding them back.
   */
  corrected: Set<string>;
} | null {
  if (!heads) return null;
  // Everything the learner said is in the audio, including attempts they later re-read, so every
  // attempt is part of the scored path, so the audio lines up with it. A word is judged by its first complete
  // attempt: read wrongly and then re-read correctly it stays wrong, read right and then re-read it stays right.
  const parts = base.attempts.flat().filter((part) => part.ids.length > 0);
  if (parts.length === 0) return null;
  const al = alphabetFrom(run.vocab, run.blankId, run.wordBarId);
  const partKeys = parts.map((part) => `${part.ayahIndex}:${part.refWord}`);
  // Live: the words said long enough ago keep the score they already got (see STABLE_AFTER).
  const cache = options.cache;
  const stable = parts.length - STABLE_AFTER;
  const seen = new Map<string, number>();
  const signatures = parts.map((part, k) => {
    const base = `${partKeys[k]}:${part.ids.join(",")}`;
    const times = seen.get(base) ?? 0;
    seen.set(base, times + 1);
    return `${base}#${times}`;
  });
  const known = signatures.map((sig, k) => (cache && k < stable ? (cache.get(sig) ?? null) : null));
  const scored = scoreWords(
    heads,
    al,
    parts.map((part) => part.ids),
    options.fusion,
    known,
  );
  if (!scored) return null;
  if (cache) scored.forEach((result, k) => k < stable && cache.set(signatures[k]!, result));
  const lastPart = new Map<string, number>();
  partKeys.forEach((key, k) => lastPart.set(key, k));
  const name = (id: number) => run.vocab[id] ?? `#${id}`;
  const scores = new Map<string, WordScore>();
  const corrected = new Set<string>();
  const flagged = new Map<number, AlignedAyahEvidence["issues"]>();
  const mistakes: WordMistake[] = base.mistakes.filter((m) => m.kind === "missed");
  for (const meta of base.wordsMeta) {
    const key = `${meta.ayahIndex}:${meta.refWord}`;
    const k = lastPart.get(key);
    if (k === undefined) continue;
    scores.set(key, scored[k]!);
    // A word is judged by its first complete attempt; later readings of it never change that.
    const firstComplete = parts.findIndex(
      (part, other) => partKeys[other] === key && part.complete,
    );
    const result = scored[firstComplete >= 0 ? firstComplete : k]!;
    const flaggedBy = meta.status === "recited" && result.best && result.score >= options.tau;
    const heardNames = result.best ? heardForm(meta, result.best, name) : [];
    // The readout looks for one wrong sound. A word said wrongly in full (its sounds heard as other sounds) is
    // still a wrong word. A word with sounds merely not decoded is not: the readout judges it by the audio.
    const greedy =
      !flaggedBy &&
      meta.status === "recited" &&
      meta.substituted >= WRONG_WORD_SHARE &&
      !meta.unsure
        ? base.evidence[meta.ayahIndex]?.issues.find(
            (issue) =>
              issue.category !== "omitted" &&
              meta.wordIndex >= issue.wordSpan.start &&
              meta.wordIndex < issue.wordSpan.end,
          )
        : undefined;
    if (!flaggedBy && !greedy) continue;
    const again = scored[k]!;
    if (
      firstComplete >= 0 &&
      k > firstComplete &&
      parts[k]!.complete &&
      !(again.best && again.score >= options.tau)
    )
      corrected.add(key);
    const list = flagged.get(meta.ayahIndex) ?? [];
    if (greedy) list.push({ ...greedy, reviewNeeded: false });
    else if (result.best)
      list.push({
        id: `r${meta.ayahIndex}-${meta.refWord}`,
        category: result.best.kind === "cons_sub" ? "substituted" : "pronunciation",
        wordSpan: { start: meta.wordIndex, end: meta.wordIndex + 1 },
        explanation: wordFaultMessage(meta.text, heardNames, describeEdit(result.best, name)),
        detail: faultDetail(meta.text, meta.ids.map(name), heardNames),
        confidence: null,
        reviewNeeded: false,
      });
    flagged.set(meta.ayahIndex, list);
    mistakes.push({
      ayahKey: ayahs[meta.ayahIndex]!.key,
      wordIndex: meta.wordIndex,
      expected: meta.text,
      kind: "substituted",
    });
  }
  const evidence = base.evidence.map((ayah, ayahIndex) => ({
    ...ayah,
    issues: [
      ...ayah.issues.filter((issue) => issue.category === "omitted"),
      ...(flagged.get(ayahIndex) ?? []),
    ].sort((a, b) => a.wordSpan.start - b.wordSpan.start),
  }));
  return { evidence, mistakes, scores, corrected };
}
