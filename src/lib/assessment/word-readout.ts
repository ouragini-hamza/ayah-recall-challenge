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
/**
 * Separate likelihood-ratio thresholds for each phonetic edit.
 * Vowel deletions have a lower score scale than consonant edits.
 * Initial values are conservative and should be refined against real takes.
 */
export const EDIT_THRESHOLDS = {
  vowel_del: { review: 0.8, error: 1.5 },
  vowel_sub: { review: 1.0, error: 2.5 },
  vowel_ins: { review: 1.0, error: 2.5 },
  cons_del: { review: 2.0, error: 4.5 },
  cons_sub: { review: 2.0, error: 4.5 },
  cons_ins: { review: 1.8, error: 3.8 },
  decoded: { review: 2.0, error: 4.5 },
} as const;
export type EditThresholdKind = keyof typeof EDIT_THRESHOLDS;
export function thresholdForEdit(kind: EditThresholdKind, level: "review" | "error"): number {
  return EDIT_THRESHOLDS[kind][level];
}

/** Turn one model score into a stable UI decision using that edit's own scale. */
export function classifyEditScore(
  kind: EditThresholdKind,
  score: number,
  unsure = false,
): "error" | "review" | "match" {
  if (score >= thresholdForEdit(kind, "error") && !unsure) return "error";
  if (unsure || score >= thresholdForEdit(kind, "review")) return "review";
  return "match";
}
/** Compatibility for old call sites; decisions use the edit-specific thresholds above. */
export const WORD_ERROR_THRESHOLD = 4.5;
export const DEFAULT_TAU = { strict: WORD_ERROR_THRESHOLD, general: WORD_ERROR_THRESHOLD, beginner: WORD_ERROR_THRESHOLD } as const;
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

/** Use one threshold for every recitation; keep model-calibrated fusion weights. */
export function readCalibration(
  data: Readonly<Record<string, unknown>> | null | undefined,
  _preset: Preset,
): { tau: number; fusion: Fusion } {
  const fusionData = (data?.["fusion"] ?? null) as {
    a?: { cons_sub?: number; cons_del?: number; default?: number };
    clip?: [number, number];
  } | null;
  return {
    tau: WORD_ERROR_THRESHOLD,
    fusion: {
      consSub: fusionData?.a?.cons_sub ?? DEFAULT_FUSION.consSub,
      consDel: fusionData?.a?.cons_del ?? DEFAULT_FUSION.consDel,
      other: fusionData?.a?.default ?? DEFAULT_FUSION.other,
      clip: fusionData?.clip ?? DEFAULT_FUSION.clip,
    },
  };
}

type EditKind = "cons_sub" | "vowel_sub" | "cons_del" | "vowel_del" | "vowel_ins" | "cons_ins" | "decoded";
export interface Edit {
  kind: EditKind;
  tokens: number[];
  /** Fusion weight for this kind of edit. */
  a: number;
  /** Sound in the expected word that was edited (or the sound the insertion follows). */
  from: number;
  /** Sound the edit introduces, when it introduces one. */
  to: number | null;
  /** `decoded` only: the form differs from the expected word in a consonant, not only in vowels. */
  consonant?: boolean;
  /** Insertions only: the sound is inserted right after the sound at this position of the word. */
  at?: number;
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
          at: p,
        });
    // An extra consonant is also a phonetic error; test it after every expected consonant.
    if (!vowel)
      for (const consonant of al.consonants)
        out.push({
          kind: "cons_ins",
          tokens: [...word.slice(0, p + 1), consonant, ...word.slice(p + 1)],
          a: fusion.consSub,
          from: token,
          to: consonant,
          at: p,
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

/** Words the comparison found nothing for, lying between two words that were recited. */
export interface GapInput {
  /** Index (into the scored words) of the word right before the gap; the gap ends where the next word starts. */
  before: number;
  /** Expected sounds of the missing word(s), in order. */
  ids: readonly number[];
}

export interface GapScore {
  /**
   * How much better (in nats, fused over both heads) the audio explains the missing sounds than it explains nothing
   * there. Near 0: as plausible as silence-to-sound; very negative: the audio leaves no room for the word.
   */
  delta: number;
  sounds: number;
}

/**
 * A word the model decoded nothing for may still have been said: CTC output is peaky, so a quickly or softly read
 * word can be all blank in the argmax while its sounds still hold some of the probability. When the missing sounds
 * explain the audio between the two neighbours at least this well per sound, the word is "not heard well", not
 * "not said".
 *
 * Provisional. Measured offline on three recorded takes, from the per-frame top two sounds only (not the full
 * heads): words the learner confirmed saying but the model did not decode scored -0.38, -0.58 and -2.24 per sound;
 * 351 stretches of real silence of the same lengths scored -9.6 to -5.5, and noisy or faint ones -6.4 to -4.8. The
 * threshold sits in the middle of that gap. It must be measured again with the real heads: the live trace records
 * the evidence of every gap for that.
 */
export const GAP_HEARD_PER_SOUND = -3.5;

/** Arabic text for a word judged "not heard well": it is not counted as a mistake. */
function unheardMessage(expected: string): string {
  return `لم تُسمع بوضوح: «${expected}». لا تُحتسب خطأً، وراجع قراءتك لها إن لم تكن متأكدًا منها.`;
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
  return scoreWordsAndGaps(heads, al, words, [], fusion, known)?.scores ?? null;
}

/** `scoreWords`, and in the same alignment the evidence for words that were possibly said but not decoded. */
export function scoreWordsAndGaps(
  heads: HeadSet,
  al: Alphabet,
  words: readonly (readonly number[])[],
  gaps: readonly GapInput[],
  fusion: Fusion = DEFAULT_FUSION,
  known?: readonly (WordScore | null)[],
  /**
   * Per word: the form the model itself decoded for it, when that differs from the expected one. It is judged like
   * a single edit, by how much better than the expected word it explains the audio, but it may differ in several
   * places: a word read with two wrong vowels is not caught if each wrong vowel alone is too weak.
   */
  decoded?: readonly (readonly number[] | null)[],
): { scores: WordScore[]; gaps: (GapScore | null)[] } | null {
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
  const gapScores = gaps.map((gap): GapScore | null => {
    const prev = ranges[gap.before];
    const next = ranges[gap.before + 1];
    if (!prev || !next || gap.ids.length === 0) return null;
    const boundary = prev[1];
    const c0 = Math.max(0, boundary - CONTEXT_TOKENS);
    const c1 = Math.min(seq.length, boundary + CONTEXT_TOKENS);
    const f0 = Math.max(0, aligned.start[c0]! - MARGIN_FRAMES);
    const f1 = Math.min(T, aligned.end[c1 - 1]! + MARGIN_FRAMES);
    const left = seq.slice(c0, boundary);
    const right = seq.slice(boundary, c1);
    const without = [...left, ...right];
    const withWord = [...left, ...gap.ids, ...right];
    const delta = (head: Posteriors) =>
      Math.max(
        -1e4,
        ctcLogLik(head, al.blank, withWord, f0, f1) - ctcLogLik(head, al.blank, without, f0, f1),
      );
    // Not clipped like a word's score: a long missing stretch must stay clearly worse than a short faint one.
    const a = fusion.consDel;
    return { delta: a * delta(final) + (1 - a) * delta(inter), sounds: gap.ids.length };
  });
  const scores = words.map((word, w) => {
    const have = known?.[w];
    if (have) return have;
    if (word.length === 0) return { score: lo, best: null };
    const [i0, i1] = ranges[w]!;
    const c0 = Math.max(0, i0 - CONTEXT_TOKENS);
    const c1 = Math.min(seq.length, i1 + CONTEXT_TOKENS);
    // The last word of the path has no word after it yet (live: the next word has not been confirmed). What follows
    // it in the audio is that word's first sound arriving, so it must not be part of this word's window: it would
    // look like an extra sound at the end of the word.
    const lastOfPath = i1 === seq.length;
    const f0 = Math.max(0, aligned.start[c0]! - MARGIN_FRAMES);
    const f1 = Math.min(T, aligned.end[c1 - 1]! + (lastOfPath ? 0 : MARGIN_FRAMES));
    const left = seq.slice(c0, i0);
    const right = seq.slice(i1, c1);
    const base = (head: Posteriors) =>
      ctcLogLik(head, al.blank, [...left, ...word, ...right], f0, f1);
    const baseFinal = base(final);
    const baseInter = base(inter);
    let best: WordScore = { score: lo, best: null };
    const heardForm = decoded?.[w];
    const consonants = new Set(al.consonants);
    const consonantsOf = (ids: readonly number[]) => ids.filter((id) => consonants.has(id)).join(",");
    const candidates: Edit[] = editsOf(word, al, fusion);
    if (heardForm && heardForm.length > 0 && heardForm.join(",") !== word.join(",")) {
      const consonant = consonantsOf(heardForm) !== consonantsOf(word);
      candidates.push({
        kind: "decoded",
        tokens: [...heardForm],
        a: consonant ? fusion.consSub : fusion.other,
        from: -1,
        to: null,
        consonant,
      });
    }
    for (const edit of candidates) {
      // An extra sound at the very end of a word is, at the word boundary, most likely the next word's first sound
      // reaching into this word's window (a rolled ر, a nasal, an early onset), not something the learner added:
      // not considered when no word follows yet, or when it is that word's own first sound.
      if (
        (edit.kind === "cons_ins" || edit.kind === "vowel_ins") &&
        edit.at === word.length - 1 &&
        (right.length === 0 || edit.to === right[0])
      )
        continue;
      // The same consonant twice in a row is, in the posteriors, the second spike of a rolled or long sound (or of an
      // early onset next to this word), not a letter the learner added.
      if (edit.kind === "cons_ins" && (edit.to === edit.from || edit.to === word[edit.at! + 1])) continue;
      const tokens = [...left, ...edit.tokens, ...right];
      const dFinal = ctcLogLik(final, al.blank, tokens, f0, f1) - baseFinal;
      const dInter = ctcLogLik(inter, al.blank, tokens, f0, f1) - baseInter;
      const fused = Math.min(hi, Math.max(lo, edit.a * dFinal + (1 - edit.a) * dInter));
      if (fused > best.score) best = { score: fused, best: edit };
    }
    return best;
  });
  return { scores, gaps: gapScores };
}

/** What differs between the expected sounds of a word and the sounds heard for it, in Arabic. */
function describeDifference(expected: readonly string[], heard: readonly string[]): string {
  const n = expected.length;
  const m = heard.length;
  const cost = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 0; i <= n; i++) cost[i]![0] = i;
  for (let j = 0; j <= m; j++) cost[0]![j] = j;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      cost[i]![j] = Math.min(
        cost[i - 1]![j - 1]! + (expected[i - 1] === heard[j - 1] ? 0 : 1),
        cost[i - 1]![j]! + 1,
        cost[i]![j - 1]! + 1,
      );
  const parts: string[] = [];
  const missing: string[] = [];
  const extra: string[] = [];
  const flush = () => {
    if (missing.length) parts.push(missingMessage(missing.splice(0)));
    if (extra.length) parts.push(extraMessage(extra.splice(0)));
  };
  let i = n;
  let j = m;
  const ops: (() => void)[] = [];
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i]![j] === cost[i - 1]![j - 1]! + (expected[i - 1] === heard[j - 1] ? 0 : 1)) {
      const e = expected[i - 1]!;
      const h = heard[j - 1]!;
      if (e !== h) ops.push(() => (flush(), parts.push(swapMessage(e, h))));
      i--;
      j--;
    } else if (i > 0 && cost[i]![j] === cost[i - 1]![j]! + 1) {
      const e = expected[i - 1]!;
      ops.push(() => missing.push(e));
      i--;
    } else {
      const h = heard[j - 1]!;
      ops.push(() => extra.push(h));
      j--;
    }
  }
  for (const op of ops.reverse()) op();
  flush();
  return parts.join(" ");
}

/** What the learner did, in Arabic: the edit that explains the audio best is what was actually said. */
function describeEdit(edit: Edit, name: (id: number) => string, expected: readonly number[] = []) {
  switch (edit.kind) {
    case "decoded":
      return describeDifference(expected.map(name), edit.tokens.map(name));
    case "cons_sub":
    case "vowel_sub":
      return swapMessage(name(edit.from), name(edit.to!));
    case "cons_del":
    case "vowel_del":
      return missingMessage([name(edit.from)]);
    case "vowel_ins":
    case "cons_ins":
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
  options: {
    tau: number;
    fusion?: Fusion;
    cache?: Map<string, WordScore>;
    /** Per-sound evidence from which a word with nothing decoded still counts as said (see GAP_HEARD_PER_SOUND). */
    gapFloor?: number;
  },
): {
  evidence: AlignedAyahEvidence[];
  mistakes: WordMistake[];
  scores: Map<string, WordScore>;
  /**
   * Words judged wrong whose latest complete reading, after the first, is right by the same readout. They stay
   * wrong (the first reading decides); the live view lets the learner on instead of holding them back.
   */
  corrected: Set<string>;
  /**
   * Words the comparison found nothing for, between two recited words, whose audio still holds them: the model
   * did not hear them well. Not judged wrong. `${ayahIndex}:${refWord}` keys.
   */
  unheard: Set<string>;
  /** The evidence for every gap that was scored, by the key of its first word (for the take record). */
  gapEvidence: Map<string, GapScore & { perSound: number }>;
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
  // Words with nothing decoded, between two parts that were said one right after the other.
  const position = (ayahIndex: number, refWord: number) => ayahIndex * 100_000 + refWord;
  const gapWords = base.wordsMeta.filter((m) => m.status === "omitted" && m.ids.length > 0);
  const gapGroups = new Map<number, typeof gapWords>();
  for (const meta of gapWords) {
    const at = position(meta.ayahIndex, meta.refWord);
    for (let k = 0; k + 1 < parts.length; k++) {
      const before = position(parts[k]!.ayahIndex, parts[k]!.refWord);
      const after = position(parts[k + 1]!.ayahIndex, parts[k + 1]!.refWord);
      if (before < at && at < after) {
        gapGroups.set(k, [...(gapGroups.get(k) ?? []), meta]);
        break;
      }
    }
  }
  const gapList = [...gapGroups.entries()].map(([before, metas]) => ({
    before,
    metas,
    ids: metas.flatMap((m) => m.ids),
  }));
  // The form the model decoded for each word, as sound ids: only for the part of a word that decides its judgement.
  const idOfName = new Map<string, number>();
  run.vocab.forEach((n, id) => {
    if (n !== null && id !== run.blankId && id !== run.wordBarId && !idOfName.has(n)) idOfName.set(n, id);
  });
  const lastOf = new Map<string, number>();
  partKeys.forEach((key, k) => lastOf.set(key, k));
  const decodedForms = parts.map((_, k) => {
    const key = partKeys[k]!;
    const first = parts.findIndex((part, other) => partKeys[other] === key && part.complete);
    if (k !== (first >= 0 ? first : lastOf.get(key))) return null;
    const meta = base.wordsMeta.find((m) => `${m.ayahIndex}:${m.refWord}` === key);
    if (!meta || meta.status !== "recited" || meta.heardNames.length === 0) return null;
    const ids = meta.heardNames.map((n) => idOfName.get(n));
    return ids.every((id): id is number => id !== undefined) ? ids : null;
  });
  const both = scoreWordsAndGaps(
    heads,
    al,
    parts.map((part) => part.ids),
    gapList.map((g) => ({ before: g.before, ids: g.ids })),
    options.fusion,
    known,
    decodedForms,
  );
  if (!both) return null;
  // Keep a confirmed red judgement for the same complete attempt. Later chunks can
  // slightly lower its score; that must not silently turn an already-proven error green.
  const scored = both.scores.map((current, k) => {
    const sig = signatures[k]!;
    const previous = cache?.get(sig);
    if (previous?.best &&
        previous.score >= thresholdForEdit(previous.best.kind, "error")) return previous;
    // Only a word that is settled (enough words said after it) is kept red: a score that is still moving, such as one
    // a moment after the word ended, must be able to come back down.
    if (k < stable && current.best && current.score >= thresholdForEdit(current.best.kind, "error")) {
      const meta = base.wordsMeta.find((m) => `${m.ayahIndex}:${m.refWord}` === partKeys[k]);
      if (meta && !meta.unsure) cache?.set(sig, current);
    }
    return current;
  });
  const unheard = new Set<string>();
  const gapEvidence = new Map<string, GapScore & { perSound: number }>();
  const gapFloor = options.gapFloor ?? GAP_HEARD_PER_SOUND;
  gapList.forEach((g, i) => {
    const result = both.gaps[i];
    if (!result) return;
    const perSound = result.delta / Math.max(1, result.sounds);
    const first = g.metas[0]!;
    gapEvidence.set(`${first.ayahIndex}:${first.refWord}`, { ...result, perSound });
    if (perSound >= gapFloor)
      for (const meta of g.metas) unheard.add(`${meta.ayahIndex}:${meta.refWord}`);
  });
  if (cache) scored.forEach((result, k) => k < stable && cache.set(signatures[k]!, result));
  const lastPart = new Map<string, number>();
  partKeys.forEach((key, k) => lastPart.set(key, k));
  const name = (id: number) => run.vocab[id] ?? `#${id}`;
  const scores = new Map<string, WordScore>();
  const corrected = new Set<string>();
  const flagged = new Map<number, AlignedAyahEvidence["issues"]>();
  const uncertain = new Map<number, AlignedAyahEvidence["issues"]>();
  // Words not heard well are shown for review but never counted as mistakes.
  const unheardAt = new Set<string>();
  for (const meta of base.wordsMeta)
    if (unheard.has(`${meta.ayahIndex}:${meta.refWord}`))
      unheardAt.add(`${meta.ayahIndex}:${meta.wordIndex}`);
  const mistakes: WordMistake[] = base.mistakes.filter(
    (m) =>
      m.kind === "missed" &&
      !unheardAt.has(`${ayahs.findIndex((a) => a.key === m.ayahKey)}:${m.wordIndex}`),
  );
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
    const decision = result.best
      ? classifyEditScore(result.best.kind, result.score, meta.unsure)
      : "match";
    const flaggedBy = meta.status === "recited" && !!result.best && decision === "error";
    const uncertainBy = meta.status === "recited" && !!result.best && decision === "review";
    const heardNames = result.best ? heardForm(meta, result.best, name) : [];
    if (uncertainBy && result.best) {
      const list = uncertain.get(meta.ayahIndex) ?? [];
      list.push({
        id: `q${meta.ayahIndex}-${meta.refWord}`,
        category: result.best.kind === "cons_sub" || result.best.kind === "cons_ins" || (result.best.kind === "decoded" && result.best.consonant)
          ? "substituted" : "pronunciation",
        wordSpan: { start: meta.wordIndex, end: meta.wordIndex + 1 },
        explanation: wordFaultMessage(meta.text, heardNames, describeEdit(result.best, name, meta.ids)),
        detail: faultDetail(meta.text, meta.ids.map(name), heardNames),
        confidence: null,
        reviewNeeded: true,
      });
      uncertain.set(meta.ayahIndex, list);
    }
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
      !(again.best && again.score >= thresholdForEdit(again.best.kind, "error"))
    )
      corrected.add(key);
    const list = flagged.get(meta.ayahIndex) ?? [];
    if (greedy) list.push({ ...greedy, reviewNeeded: false });
    else if (result.best)
      list.push({
        id: `r${meta.ayahIndex}-${meta.refWord}`,
        category:
          result.best.kind === "cons_sub" || (result.best.kind === "decoded" && result.best.consonant)
            ? "substituted"
            : "pronunciation",
        wordSpan: { start: meta.wordIndex, end: meta.wordIndex + 1 },
        explanation: wordFaultMessage(
          meta.text,
          heardNames,
          describeEdit(result.best, name, meta.ids),
        ),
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
      ...ayah.issues
        .filter((issue) => issue.category === "omitted")
        .map((issue) => {
          const inside = base.wordsMeta.filter(
            (m) =>
              m.ayahIndex === ayahIndex &&
              m.wordIndex >= issue.wordSpan.start &&
              m.wordIndex < issue.wordSpan.end,
          );
          return inside.length > 0 && inside.every((m) => unheardAt.has(`${ayahIndex}:${m.wordIndex}`))
            ? {
                ...issue,
                reviewNeeded: true,
                explanation: unheardMessage(issue.detail?.expected ?? ""),
              }
            : issue;
        }),
      ...(flagged.get(ayahIndex) ?? []),
      ...(uncertain.get(ayahIndex) ?? []),
    ].sort((a, b) => a.wordSpan.start - b.wordSpan.start),
  }));
  return { evidence, mistakes, scores, corrected, unheard, gapEvidence };
}
