/**
 * Sound-level comparison of what TajweedFormer heard with the expected sounds ("units") of each ayah.
 * Differences are projected onto the Uthmani words through the existing, fail-closed correction contract.
 */
import type { Ayah } from "@/lib/quran/types";
import { normalizeWord } from "./arabic";
import { sourceWords, type AlignedAyahEvidence } from "./corrections";
import type { WordMistake } from "./adapter";
import {
  extraMessage,
  faultDetail,
  missingMessage,
  notRecitedMessage,
  swapMessage,
  wordFaultMessage,
} from "./messages-ar";

/** A differing sound heard with less confidence than this is flagged for review, not as a certain fault. */
export const LOW_CONFIDENCE = 0.85;
const BASMALAH = ["بسم", "الله", "الرحمن", "الرحيم"];
const VOWELS = new Set(["a", "i", "u", "aa", "ii", "uu"]);

export interface ExpectedAyahUnits {
  ayahKey: string;
  units: readonly number[];
  /** Word index (0-based, real words only) of each unit. */
  words: readonly number[];
  wordCount: number;
  /**
   * Legal readings of each word other than the canonical one (waqf, wasl, cross-ayah, other wajh), by word index,
   * as unit ids without word bars. Optional: older takes and builds without the reference pack have none.
   */
  forms?: readonly (readonly (readonly number[])[])[];
}

export interface UnitRun {
  vocab: readonly (string | null)[];
  blankId: number;
  wordBarId: number;
  reference: readonly ExpectedAyahUnits[];
  heard: readonly { id: number; confidence: number | null }[];
}

interface ExpectedUnit {
  ayahIndex: number;
  refWord: number;
  id: number;
  prompt: boolean;
}

type Op =
  | { type: "match" | "sub"; e: number; h: number }
  | { type: "del"; e: number }
  | { type: "ins"; h: number }
  /** The learner went back and started again from an earlier word. */
  | { type: "jump"; from: number; to: number };

/** Cost of going back to re-read from an earlier word: cheaper than reading several sounds wrongly. */
export const RESTART_PENALTY = 1.5;

/**
 * Cost of a heard sound that belongs to no expected sound. A little above that of reading it as another sound in
 * its place, so a different word said where a word is expected is a wrong word, not a string of extra sounds
 * stuck to the word before it.
 */
export const EXTRA_SOUND_COST = 1.05;

/**
 * A word counts as recited only if at least this share of its sounds matched. Sounds heard after the
 * learner has stopped (breath, noise, a remark) would otherwise be paired with the next words at a
 * lower cost than leaving those words unsaid.
 */
export const MIN_MATCH_RATIO = 0.5;

/**
 * A word said wrongly in full: at least this many of its sounds were heard as other sounds, with confidence.
 * A breath or a remark gives one or two doubtful sounds; a different word gives its own run of clear ones.
 */
export const MIN_WRONG_WORD_SOUNDS = 3;
/**
 * A word with this share of its sounds heard as other sounds is a wrong word, whatever the calibrated readout says.
 * Sounds that were only not decoded are left to the readout: it sees the faint ones in the audio.
 */
export const WRONG_WORD_SHARE = 0.5;

/**
 * A heard sound is evidence in proportion to its confidence: a doubtful sound is cheaper to leave unmatched or to
 * pair with a different one than a clear sound is. The weight runs from this floor (confidence 0) to 1.
 */
export const CONFIDENCE_FLOOR_WEIGHT = 0.6;
/** Cost of reading one consonant as a near one (ث/س/ص, ذ/ز/ظ, ت/ط, د/ض, ح/ه, ء/ع, خ/غ, ق/ك): still a fault, but the same word. */
export const CONFUSABLE_COST = 0.75;
/** Cost of ن heard as ں and the other way round (the same letter with and without the nasal colour). */
export const NASAL_VARIANT_COST = 0.5;
/** A word bar was heard before a sound that is in the middle of an expected word: the pairing is doubtful. */
export const BAR_UNEXPECTED_COST = 0.3;
/** A word starts here but no word bar was heard: weak evidence, since the model often leaves the bar out. */
export const BAR_MISSING_COST = 0.1;
/**
 * Sounds heard before the learner reaches the passage (the isti'adha, the basmalah, the prompt said again, a remark)
 * are a lead-in, not extra sounds of the first word: they cost this much per sound instead of `EXTRA_SOUND_COST`.
 * Low enough that the lead-in is never paired with the passage's own words, high enough that a first word said
 * wrongly is still read as that word said wrongly, and not as a lead-in followed by a word left out.
 */
export const LEAD_IN_COST = 0.35;
/** A vowel heard twice in a row is one lengthened vowel (a longer madd), not an extra sound. */
export const REPEATED_VOWEL_COST = 0.3;
/** Leaving out a whole word costs this plus a little per sound, so it is cheaper than a word's worth of scattered deletions. */
export const WORD_SKIP_BASE = 0.5;
export const WORD_SKIP_PER_SOUND = 0.6;
/** Live: only look this far past the sounds heard (per heard sound, plus a fixed slack). */
export const OPEN_WINDOW_FACTOR = 1.4;
export const OPEN_WINDOW_SLACK = 40;

const CONFUSABLE_GROUPS = [
  ["ث", "س", "ص"],
  ["ذ", "ز", "ظ"],
  ["ت", "ط"],
  ["د", "ض"],
  ["ح", "ه"],
  ["ء", "ع"],
  ["خ", "غ"],
  ["ق", "ك"],
];
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const CONSONANT_COST = new Map<string, number>();
for (const group of CONFUSABLE_GROUPS)
  for (const a of group)
    for (const b of group) if (a !== b) CONSONANT_COST.set(pairKey(a, b), CONFUSABLE_COST);
CONSONANT_COST.set(pairKey("ن", "ں"), NASAL_VARIANT_COST);

export function confidenceWeight(confidence: number | null | undefined): number {
  if (confidence === null || confidence === undefined || Number.isNaN(confidence)) return 1;
  const c = Math.min(1, Math.max(0, confidence));
  return CONFIDENCE_FLOOR_WEIGHT + (1 - CONFIDENCE_FLOOR_WEIGHT) * c;
}

const isVowel = (name: string) => VOWELS.has(name);
const vowelBase = (name: string) => name.charAt(0);

/** Real words of an ayah in the contract's indexing (mark-only tokens such as waqf signs are skipped). */
function alignableWords(ayah: Ayah, wordCount: number) {
  let words = sourceWords(ayah.text)
    .map((w, wordIndex) => ({ wordIndex, text: w.text, norm: normalizeWord(w.text) }))
    .filter((w) => w.norm.length > 0);
  if (
    ayah.ayahNumber === 1 &&
    words.length === wordCount + BASMALAH.length &&
    BASMALAH.every((token, i) => words[i]?.norm === token)
  )
    words = words.slice(BASMALAH.length);
  return words.length === wordCount ? words : null;
}

/** The costs of pairing an expected sound with a heard one: 0 for the same sound, more the further apart they are. */
function pair(e: string, h: string): number {
  if (e === h) return 0;
  if (isVowel(e) && isVowel(h)) return vowelBase(e) === vowelBase(h) ? 0.6 : 1;
  if (!isVowel(e) && !isVowel(h)) return CONSONANT_COST.get(pairKey(e, h)) ?? 1;
  return 1.8;
}

export { pair as pairCost };

/** One column of the alignment table: the cells for the first `j` heard sounds, for the expected positions in reach. */
interface Column {
  /** How the plain (pre-restart) value of a cell was reached: 0 match/sub, 1 delete, 2 insert, 3 skip a whole word. */
  bp: Uint8Array;
  /** Set when going back to this word start (after the heard sounds so far) is cheaper. */
  jump: Int32Array;
  /** The values of the column once restarts are allowed. */
  post: Float64Array;
}

/**
 * Kept between live updates: the heard sounds only grow, so the columns already computed for them stay valid and
 * only the new sounds cost work. Pass the same object on every update of one take; it resets itself when the
 * expected passage or an earlier heard sound changes.
 */
export interface AlignCache {
  expected: string;
  keys: string[];
  cols: Column[];
}
export const createAlignCache = (): AlignCache => ({ expected: "", keys: [], cols: [] });

interface AlignInput {
  expected: readonly ExpectedUnit[];
  expectedNames: readonly string[];
  /** Per expected sound: it begins a word. */
  wordStart: readonly boolean[];
  /** Per expected sound: the index of the first sound of its word. */
  wordFirst: readonly number[];
  heardNames: readonly string[];
  /** Per heard sound: how much its confidence counts (see `confidenceWeight`). */
  heardWeight: readonly number[];
  /** Per heard sound: a word bar was heard just before it. */
  heardBar: readonly boolean[];
  /** Per heard sound: a vowel that repeats the heard sound before it. */
  heardRepeat: readonly boolean[];
}

const INF = Number.POSITIVE_INFINITY;

function align(
  input: AlignInput,
  openEnd: boolean,
  /** Live: where the learner had already got to. Of equally good readings, the one that ends there or further wins. */
  minEnd: number,
  cache?: AlignCache,
): { ops: Op[]; end: number } {
  const {
    expected,
    expectedNames,
    wordStart,
    wordFirst,
    heardNames,
    heardWeight,
    heardBar,
    heardRepeat,
  } = input;
  const N = expected.length;
  const m = heardNames.length;
  const EPS = 1e-9;
  // Live: the learner has only reached part of the passage, so only look a little past the sounds heard.
  const windowOf = (j: number) =>
    openEnd ? Math.min(N, Math.ceil(j * OPEN_WINDOW_FACTOR) + OPEN_WINDOW_SLACK) : N;
  const delCost = (i: number) => (expected[i]!.prompt ? 0 : 1);
  const isWordEnd = (k: number) => k === N - 1 || wordStart[k + 1] === true;
  const skipCost = (k: number) =>
    isWordEnd(k) && !expected[k]!.prompt
      ? WORD_SKIP_BASE + WORD_SKIP_PER_SOUND * (k - wordFirst[k]! + 1)
      : INF;
  const subCost = (i: number, j: number) => {
    const p = pair(expectedNames[i]!, heardNames[j]!);
    return p === 0 ? 0 : p * heardWeight[j]!;
  };
  const barCost = (i: number, j: number) => {
    if (i === 0 || j === 0) return 0;
    const bar = heardBar[j]!;
    const starts = wordStart[i] === true;
    return bar && !starts ? BAR_UNEXPECTED_COST : !bar && starts ? BAR_MISSING_COST : 0;
  };
  const insCost = (j: number) =>
    (heardRepeat[j]! ? REPEATED_VOWEL_COST : EXTRA_SOUND_COST) * heardWeight[j]!;

  const buildColumn = (j: number, prev: Column | null): Column => {
    const w = windowOf(j);
    const bp = new Uint8Array(w + 1);
    const jump = new Int32Array(w + 1).fill(-1);
    const pre = new Float64Array(w + 1);
    if (j === 0 || !prev) {
      for (let i = 1; i <= w; i++) {
        const chain = pre[i - 1]! + delCost(i - 1);
        const s = skipCost(i - 1);
        pre[i] = s < INF ? Math.min(chain, pre[wordFirst[i - 1]!]! + s) : chain;
        bp[i] = 1;
      }
      return { bp, jump, post: pre };
    }
    const prevPost = prev.post;
    const reach = prevPost.length - 1;
    const before = (i: number) => (i <= reach ? prevPost[i]! : INF);
    const ins = insCost(j - 1);
    // Nothing of the passage is consumed yet: what is heard now is a lead-in.
    pre[0] = before(0) + Math.min(ins, LEAD_IN_COST * heardWeight[j - 1]!);
    bp[0] = 2;
    for (let i = 1; i <= w; i++) {
      const diag = before(i - 1) + subCost(i - 1, j - 1) + barCost(i - 1, j - 1);
      const chain = pre[i - 1]! + delCost(i - 1);
      const s = skipCost(i - 1);
      const skip = s < INF ? pre[wordFirst[i - 1]!]! + s : INF;
      const del = Math.min(chain, skip);
      const insert = before(i) + ins;
      let best = diag;
      let how = 0;
      // On a tie prefer deleting the expected sound, so heard sounds are matched at the earliest place
      // rather than being paired with identical sounds far later in the passage at the same cost.
      if (del <= best + EPS) {
        best = del;
        how = skip < chain - EPS ? 3 : 1;
      }
      if (insert < best - EPS) {
        best = insert;
        how = 2;
      }
      pre[i] = best;
      bp[i] = how;
    }
    // Restart: from anywhere further on, go back to the start of an earlier word.
    const next = new Float64Array(w + 1);
    let suffixMin = INF;
    let suffixArg = -1;
    for (let i = w; i >= 0; i--) {
      let value = pre[i]!;
      if (i > 0 && wordStart[i] === true && suffixArg > i) {
        const viaJump = suffixMin + RESTART_PENALTY;
        if (viaJump < value - EPS) {
          value = viaJump;
          jump[i] = suffixArg;
        }
      }
      next[i] = value;
      if (pre[i]! < suffixMin) {
        suffixMin = pre[i]!;
        suffixArg = i;
      }
    }
    return { bp, jump, post: next };
  };

  // Columns for the heard sounds; those of an earlier update are reused while the sounds before them are the same.
  const expectedSig = `${N}:${openEnd ? "o" : "c"}:${expectedNames
    .map((n, i) => `${n}${wordStart[i] ? "'" : ""}${expected[i]!.prompt ? "!" : ""}`)
    .join(",")}`;
  const keys = heardNames.map(
    (n, j) => `${n}|${heardWeight[j]!.toFixed(3)}|${heardBar[j] ? 1 : 0}${heardRepeat[j] ? 1 : 0}`,
  );
  let cols: Column[] = [];
  let reused = 0;
  if (cache && cache.expected === expectedSig && cache.cols.length > 0) {
    while (reused < Math.min(cache.keys.length, m) && cache.keys[reused] === keys[reused]) reused++;
    cols = cache.cols.slice(0, reused + 1);
  }
  if (cols.length === 0) cols.push(buildColumn(0, null));
  for (let j = cols.length; j <= m; j++) cols.push(buildColumn(j, cols[j - 1]!));
  if (cache) {
    cache.expected = expectedSig;
    cache.keys = keys;
    cache.cols = cols;
  }

  const last = cols[m]!.post;
  let end = last.length - 1;
  if (openEnd) {
    // Everything heard is explained by an expected prefix; the rest is simply not recited yet (no cost).
    // Of equally good prefixes, one that reaches the learner's earlier progress wins (a re-read fragment that also
    // occurs earlier in the passage must not drag the learner back); otherwise the shortest, so words are never
    // claimed as reached without evidence.
    let best = INF;
    for (let k = 0; k < last.length; k++) if (last[k]! < best) best = last[k]!;
    const ties: number[] = [];
    for (let k = 0; k < last.length; k++) if (last[k]! <= best + EPS) ties.push(k);
    end = ties.find((k) => k >= minEnd) ?? ties[0]!;
  }
  const ops: Op[] = [];
  let i = end;
  let j = m;
  let viaPost = true;
  while (i > 0 || j > 0) {
    const col = cols[j]!;
    if (viaPost && j > 0 && col.jump[i]! >= 0) {
      const from = col.jump[i]!;
      ops.push({ type: "jump", from, to: i });
      i = from;
      viaPost = false;
      continue;
    }
    const how = j === 0 ? 1 : i === 0 ? 2 : col.bp[i]!;
    if (how === 0) {
      const p = pair(expectedNames[i - 1]!, heardNames[j - 1]!);
      ops.push({ type: p === 0 ? "match" : "sub", e: i - 1, h: j - 1 });
      i--;
      j--;
      viaPost = true;
    } else if (how === 1) {
      ops.push({ type: "del", e: i - 1 });
      i--;
      viaPost = false;
    } else if (how === 3) {
      // A whole word left out: its sounds, last to first (the list is reversed below).
      const from = wordFirst[i - 1]!;
      for (let e = i - 1; e >= from; e--) ops.push({ type: "del", e });
      i = from;
      viaPost = false;
    } else {
      ops.push({ type: "ins", h: j - 1 });
      j--;
      viaPost = true;
    }
  }
  return { ops: ops.reverse(), end };
}

export interface WordMeta {
  ayahIndex: number;
  refWord: number;
  /** Index into sourceWords(ayah.text), the contract's indexing. */
  wordIndex: number;
  text: string;
  /** The word's expected sounds (word bars excluded). */
  ids: number[];
  /** The sounds heard for the word in its latest attempt, in order. */
  heardNames: string[];
  status: "recited" | "omitted" | "pending" | "prompt_recited" | "prompt_skipped" | "unknown";
  /** Share of the word's sounds that were said as other sounds or not said. */
  mismatch: number;
  /** Share of the word's sounds that were heard as other sounds (not counting those not heard at all). */
  substituted: number;
  /** A differing sound was heard with low confidence. */
  unsure: boolean;
}

/** The part of a word the learner said in one attempt (an attempt ends when they go back to re-read). */
export interface AttemptPart {
  ayahIndex: number;
  refWord: number;
  /** Expected sounds of the part, in order. */
  ids: number[];
  /** Every sound of the word was covered in this attempt. */
  complete: boolean;
}

interface WordFinding {
  total: number;
  matched: number;
  deleted: string[];
  subs: { expected: string; heard: string; low: boolean }[];
  extra: { heard: string; low: boolean }[];
  /** Names of the sounds heard for this word (matched, substituted and extra), in order. */
  heard: string[];
  /** Like `heard`, without a repeated vowel (a lengthened vowel), for comparing with the word's legal forms. */
  core: string[];
  prompt: boolean;
  /** Live only: the learner has not reached this word yet. */
  pending: boolean;
  /** The first complete attempt at the word. Once a word has been judged, re-reading it never changes that. */
  first: FirstAttempt | null;
}

type FirstAttempt = Pick<WordFinding, "subs" | "deleted" | "extra" | "heard" | "core"> & {
  matched: number;
};

/** The word `wordIndex` of ayah `ayahIndex`, as the live view needs it. */
export interface WordRef {
  ayahIndex: number;
  wordIndex: number;
}

function saidWrongWord(f: Pick<WordFinding, "subs">): boolean {
  const sure = f.subs.filter((s) => !s.low).length;
  return f.subs.length >= MIN_WRONG_WORD_SOUNDS && sure >= 0.7 * f.subs.length;
}

export function unitDiffToEvidence(
  ayahs: readonly Ayah[],
  run: UnitRun,
  promptWords: number,
  options: { openEnd?: boolean; minEnd?: number; alignCache?: AlignCache } = {},
): {
  evidence: AlignedAyahEvidence[];
  mistakes: WordMistake[];
  /** Every word of the mapped ayahs, in order, with its expected sounds and what became of it. */
  wordsMeta: WordMeta[];
  /** What was said in each attempt, in the order it was said (more than one when the learner re-read). */
  attempts: AttemptPart[][];
  /** Leading real words fully reached, per ayah. */
  reached: number[];
  /** Live: source tokens before this index (words, marks, Basmalah) may be shown, per ayah. */
  revealedUntil: number[];
  /** Live: like `revealedUntil` before wrong words are held back. */
  reachedUntil: number[];
  /** Live: the word being read again right now (already judged, not judged again); empty otherwise. */
  rereading: WordRef[];
  /** Live: how many expected sounds the learner has reached, to keep a re-read from dragging them back. */
  frontier: number;
  /** Live: wrong words held back (shown as an empty place) until the next word is said correctly. */
  blocked: WordRef[];
} {
  const openEnd = options.openEnd === true;
  const name = (id: number) => run.vocab[id] ?? `#${id}`;
  const skip = (id: number) => id === run.blankId || id === run.wordBarId;

  // Expected units across the whole passage, in order, without word bars.
  const expected: ExpectedUnit[] = [];
  const wordStart: boolean[] = [];
  const wordFirst: number[] = [];
  const idsByWord = new Map<string, number[]>();
  const mapped = ayahs.map((ayah, ayahIndex) => {
    const ref = run.reference.find((r) => r.ayahKey === ayah.key);
    const words = ref ? alignableWords(ayah, ref.wordCount) : null;
    if (ref && words)
      ref.units.forEach((id, k) => {
        if (skip(id)) return;
        const refWord = ref.words[k] ?? 0;
        const last = expected[expected.length - 1];
        const starts = !last || last.ayahIndex !== ayahIndex || last.refWord !== refWord;
        const at = expected.length;
        wordStart.push(starts);
        wordFirst.push(starts ? at : wordFirst[at - 1]!);
        expected.push({ ayahIndex, refWord, id, prompt: ayahIndex === 0 && refWord < promptWords });
        const key = `${ayahIndex}:${refWord}`;
        idsByWord.set(key, [...(idsByWord.get(key) ?? []), id]);
      });
    return { ref, words };
  });
  // The heard sounds, without blanks; a word bar is kept as a flag on the sound after it.
  const heard: { id: number; confidence: number | null }[] = [];
  const heardBar: boolean[] = [];
  let barSeen = false;
  for (const t of run.heard) {
    if (t.id === run.wordBarId) barSeen = true;
    if (skip(t.id)) continue;
    heard.push(t);
    heardBar.push(barSeen);
    barSeen = false;
  }
  const heardNames = heard.map((t) => name(t.id));
  // A vowel heard twice in a row is one lengthened vowel: it is not an extra sound.
  const heardRepeat = heardNames.map((n, h) => h > 0 && isVowel(n) && heardNames[h - 1] === n);
  const { ops } = align(
    {
      expected,
      expectedNames: expected.map((u) => name(u.id)),
      wordStart,
      wordFirst,
      heardNames,
      heardWeight: heard.map((t) => confidenceWeight(t.confidence)),
      heardBar,
      heardRepeat,
    },
    openEnd,
    options.minEnd ?? 0,
    options.alignCache,
  );
  const findings = new Map<string, WordFinding>();
  const keyOf = (u: ExpectedUnit) => `${u.ayahIndex}:${u.refWord}`;
  expected.forEach((u) => {
    const key = keyOf(u);
    const f = findings.get(key) ?? {
      total: 0,
      matched: 0,
      deleted: [],
      subs: [],
      extra: [],
      heard: [],
      core: [],
      prompt: u.prompt,
      pending: false,
      first: null,
    };
    f.total++;
    findings.set(key, f);
  });
  const low = (h: number) => {
    const c = heard[h]?.confidence;
    return c !== null && c !== undefined && c < LOW_CONFIDENCE;
  };
  let previous: ExpectedUnit | null = null;
  /** Nothing of the passage has been reached yet: sounds heard now are a lead-in, not part of any word. */
  let started = false;
  const pendingInsertions: { h: number }[] = [];
  // Each time the learner goes back and re-reads, a word's earlier findings are replaced by the latest.
  let attempt = 0;
  const attemptOf = new Map<string, number>();
  /** In how many attempts each word was touched. */
  const attemptsAt = new Map<string, number>();
  const attemptParts: Map<string, { units: number[]; said: boolean }>[] = [new Map()];
  const flushInsertions = (target: ExpectedUnit) => {
    for (const ins of pendingInsertions.splice(0)) {
      const f = findings.get(keyOf(target));
      if (!heardRepeat[ins.h]) {
        f?.extra.push({ heard: name(heard[ins.h]!.id), low: low(ins.h) });
        f?.core.push(name(heard[ins.h]!.id));
      }
      f?.heard.push(name(heard[ins.h]!.id));
    }
  };
  const lastUnitOf = new Map<string, number>();
  const touch = (unitIndex: number, said: boolean) => {
    const unit = expected[unitIndex]!;
    const key = keyOf(unit);
    const f = findings.get(key)!;
    if (attemptOf.get(key) !== attempt) {
      // The learner is re-reading this word: remember its first complete attempt, right or wrong. That one decides.
      const saidBefore = f.matched + f.subs.length > 0;
      const wholeBefore = f.matched + f.subs.length + f.deleted.length === f.total;
      if (attemptOf.has(key) && !f.first && saidBefore && wholeBefore)
        f.first = {
          matched: f.matched,
          subs: f.subs,
          deleted: f.deleted,
          extra: f.extra,
          heard: f.heard,
          core: f.core,
        };
      f.matched = 0;
      f.deleted = [];
      f.subs = [];
      f.extra = [];
      f.heard = [];
      f.core = [];
      attemptOf.set(key, attempt);
      attemptsAt.set(key, (attemptsAt.get(key) ?? 0) + 1);
    }
    lastUnitOf.set(key, Math.max(lastUnitOf.get(key) ?? 0, unitIndex + 1));
    const part = attemptParts[attempt]!.get(key) ?? { units: [], said: false };
    part.units.push(unitIndex);
    part.said ||= said;
    attemptParts[attempt]!.set(key, part);
    return f;
  };
  for (const op of ops) {
    if (op.type === "jump") {
      attempt++;
      attemptParts.push(new Map());
      previous = null;
      pendingInsertions.length = 0;
      continue;
    }
    if (op.type === "ins") {
      if (!started) continue;
      if (previous) {
        const pf = findings.get(keyOf(previous));
        if (!heardRepeat[op.h]) {
          pf?.extra.push({ heard: name(heard[op.h]!.id), low: low(op.h) });
          pf?.core.push(name(heard[op.h]!.id));
        }
        pf?.heard.push(name(heard[op.h]!.id));
      } else pendingInsertions.push({ h: op.h });
      continue;
    }
    started = true;
    const unit = expected[op.e]!;
    const f = touch(op.e, op.type !== "del");
    if (pendingInsertions.length) flushInsertions(unit);
    if (op.type === "match") {
      f.matched++;
      f.heard.push(name(heard[op.h]!.id));
      f.core.push(name(heard[op.h]!.id));
    } else if (op.type === "sub") {
      f.subs.push({ expected: name(unit.id), heard: name(heard[op.h]!.id), low: low(op.h) });
      f.heard.push(name(heard[op.h]!.id));
      f.core.push(name(heard[op.h]!.id));
    } else f.deleted.push(name(unit.id));
    previous = unit;
  }

  // Sounds heard after the last solidly recited word are noise, not later words: those words were not said.
  const orderedKeys: string[] = [];
  for (const u of expected) {
    const k = keyOf(u);
    if (orderedKeys[orderedKeys.length - 1] !== k) orderedKeys.push(k);
  }
  let lastSolid = -1;
  orderedKeys.forEach((k, idx) => {
    const f = findings.get(k)!;
    if (f.total > 0 && f.matched / f.total >= MIN_MATCH_RATIO) lastSolid = idx;
  });
  const noise = new Set<string>();
  orderedKeys.forEach((k, idx) => {
    const f = findings.get(k)!;
    if (idx <= lastSolid) return;
    // A given (prompt) word that nothing recited followed was not recited: a few sounds of an opening that happen
    // to match it do not reveal it. Without a prompt, a word that was not touched at all is simply left out.
    if (!f.prompt && f.matched === 0 && f.subs.length === 0) return;
    // Several clearly heard sounds that are not the word's own are a different word said in its place, not noise.
    if (!f.prompt && saidWrongWord(f)) return;
    noise.add(k);
    f.matched = 0;
    f.subs = [];
    f.extra = [];
    f.heard = [];
    f.core = [];
    f.first = null;
    f.deleted = new Array<string>(f.total).fill("");
  });
  // A word is judged by its first complete attempt: read wrongly and then right stays wrong, read right and then
  // wrongly (or matched to a similar passage elsewhere while re-reading) stays right.
  for (const f of findings.values()) {
    if (!f.first) continue;
    f.matched = f.first.matched;
    f.subs = f.first.subs;
    f.deleted = f.first.deleted;
    f.extra = f.first.extra;
    f.heard = f.first.heard;
    f.core = f.first.core;
  }
  // A word read exactly in one of its other legal forms (a stop, a joined reading, another wajh) is read right:
  // the canonical sounds are not what the learner was to say there. The audio is then scored against that form.
  const formOf = new Map<string, readonly number[]>();
  for (const [key, f] of findings) {
    if (noise.has(key) || f.prompt || f.core.length === 0) continue;
    if (f.matched === f.total && !f.subs.length && !f.deleted.length && !f.extra.length) continue;
    const [a, w] = key.split(":").map(Number) as [number, number];
    const alternatives = mapped[a]?.ref?.forms?.[w];
    const form = alternatives?.find(
      (units) => units.length === f.core.length && units.every((id, k) => name(id) === f.core[k]),
    );
    if (!form) continue;
    formOf.set(key, form);
    f.matched = f.total;
    f.subs = [];
    f.deleted = [];
    f.extra = [];
  }
  // Live: how far the learner has really got, ignoring noise and earlier attempts that were re-read.
  let reachedEnd = 0;
  for (const [k, end] of lastUnitOf) if (!noise.has(k)) reachedEnd = Math.max(reachedEnd, end);
  if (openEnd)
    expected.forEach((u, index) => {
      if (index >= reachedEnd) findings.get(keyOf(u))!.pending = true;
    });
  const attempts: AttemptPart[][] = attemptParts.map((parts) =>
    [...parts.entries()]
      .filter(([key, part]) => part.said && !noise.has(key))
      .map(([key, part]) => {
        const [a, w] = key.split(":").map(Number) as [number, number];
        return {
          ayahIndex: a,
          refWord: w,
          ids:
            formOf.has(key) && (attemptsAt.get(key) ?? 0) === 1
              ? [...formOf.get(key)!]
              : part.units.sort((x, y) => x - y).map((u) => expected[u]!.id),
          complete: part.units.length === findings.get(key)!.total,
        };
      }),
  );

  const mistakes: WordMistake[] = [];
  const faulty = new Set<string>();
  const complete = heard.length > 0;
  const reached: number[] = [];
  const revealedUntil: number[] = [];
  const wordsMeta: WordMeta[] = [];
  const evidence = ayahs.map((ayah, ayahIndex): AlignedAyahEvidence => {
    const { ref, words } = mapped[ayahIndex]!;
    const base = { ayahKey: ayah.key, referenceText: ayah.text, reviewNeeded: false };
    if (!ref || !words) {
      reached.push(0);
      revealedUntil.push(0);
      return { ...base, complete: false, issues: [] };
    }
    let leading = 0;
    let until = 0;
    let stillLeading = true;
    const issues: AlignedAyahEvidence["issues"] = [];
    let id = 0;
    let omittedRun: typeof words = [];
    let omittedRefs: number[] = [];
    const flushOmitted = () => {
      if (!omittedRun.length) return;
      const first = omittedRun[0]!;
      const last = omittedRun[omittedRun.length - 1]!;
      issues.push({
        id: `u${ayahIndex}-${++id}`,
        category: "omitted",
        wordSpan: { start: first.wordIndex, end: last.wordIndex + 1 },
        explanation: notRecitedMessage(omittedRun.map((w) => w.text)),
        detail: {
          expected: omittedRun.map((w) => w.text).join(" "),
          expectedWrong: [],
          heard: null,
        },
        confidence: null,
        reviewNeeded: false,
      });
      for (const ref of omittedRefs) faulty.add(`${ayahIndex}:${ref}`);
      omittedRefs = [];
      for (const w of omittedRun)
        mistakes.push({
          ayahKey: ayah.key,
          wordIndex: w.wordIndex,
          expected: w.text,
          kind: "missed",
        });
      omittedRun = [];
    };
    words.forEach((word, refWord) => {
      const f = findings.get(`${ayahIndex}:${refWord}`);
      const wholeWordMissing =
        !!f && f.matched === 0 && f.subs.length === 0 && f.deleted.length === f.total;
      wordsMeta.push({
        ayahIndex,
        refWord,
        wordIndex: word.wordIndex,
        text: word.text,
        ids:
          formOf.has(`${ayahIndex}:${refWord}`) &&
          (attemptsAt.get(`${ayahIndex}:${refWord}`) ?? 0) === 1
            ? [...formOf.get(`${ayahIndex}:${refWord}`)!]
            : (idsByWord.get(`${ayahIndex}:${refWord}`) ?? []),
        heardNames: f?.heard ?? [],
        mismatch: f ? (f.subs.length + f.deleted.length) / Math.max(1, f.total) : 0,
        substituted: f ? f.subs.length / Math.max(1, f.total) : 0,
        unsure: !!f && (f.subs.some((x) => x.low) || f.extra.some((x) => x.low)),
        status: !f
          ? "unknown"
          : f.pending
            ? "pending"
            : f.prompt
              ? f.matched > 0
                ? "prompt_recited"
                : "prompt_skipped"
              : wholeWordMissing
                ? "omitted"
                : "recited",
      });
      if (!f || f.pending) stillLeading = false;
      else if (stillLeading) {
        leading++;
        until = word.wordIndex + 1;
      }
      if (f?.pending) return flushOmitted();
      if (!f || f.prompt) return flushOmitted();
      const untouched = f.matched === 0 && f.subs.length === 0;
      if (untouched && f.deleted.length === f.total) {
        omittedRun.push(word);
        omittedRefs.push(refWord);
        return;
      }
      flushOmitted();
      if (f.matched === f.total && !f.extra.length) return;
      const letterSub = f.subs.some((s) => !isVowel(s.expected) || !isVowel(s.heard));
      // Live, without the calibrated readout: only a wrong or missing letter is judged. The plain comparison is
      // too unreliable for vowel lengths and stray sounds, which would wrongly mark words the learner got right.
      const letterMissing = f.deleted.some((d) => d !== "" && !isVowel(d));
      if (openEnd && !letterSub && !letterMissing) return;
      const category: AlignedAyahEvidence["issues"][number]["category"] = letterSub
        ? "substituted"
        : f.subs.length || f.deleted.length
          ? "pronunciation"
          : "inserted_repeated";
      const parts = [
        ...f.subs.map((s) => swapMessage(s.expected, s.heard)),
        ...(f.deleted.length ? [missingMessage(f.deleted)] : []),
        ...(f.extra.length ? [extraMessage(f.extra.map((x) => x.heard))] : []),
      ];
      const unsure = f.subs.some((s) => s.low) || f.extra.some((x) => x.low);
      issues.push({
        id: `u${ayahIndex}-${++id}`,
        category,
        wordSpan: { start: word.wordIndex, end: word.wordIndex + 1 },
        explanation: wordFaultMessage(word.text, f.heard, parts.join(" ")),
        detail: faultDetail(
          word.text,
          (idsByWord.get(`${ayahIndex}:${refWord}`) ?? []).map(name),
          f.heard,
        ),
        confidence: null,
        reviewNeeded: unsure,
      });
      // Only a word said wrongly or with a sound missing holds the learner up. A fault the model is unsure of,
      // or a stray extra sound (breath, noise), is shown but never stops the recitation.
      if (!unsure && (f.subs.length || f.deleted.length)) faulty.add(`${ayahIndex}:${refWord}`);
      mistakes.push({
        ayahKey: ayah.key,
        wordIndex: word.wordIndex,
        expected: word.text,
        kind: category === "inserted_repeated" ? "added" : "substituted",
      });
    });
    flushOmitted();
    reached.push(leading);
    revealedUntil.push(until);
    return { ...base, complete, issues };
  });

  const reachedUntil = [...revealedUntil];
  let blocked: WordRef[] = [];
  let shown = revealedUntil;
  if (openEnd) ({ blocked, revealedUntil: shown } = holdBack(wordsMeta, faulty, reachedUntil));
  // The word being read again right now: the last one said in the latest attempt, when it had been said before.
  // The mark moves on with the learner, and is gone once the ayah is finished or the learner is past where they
  // had got to.
  const rereading: WordRef[] = [];
  if (attemptParts.length > 1) {
    const latest = attemptParts[attemptParts.length - 1]!;
    const said = wordsMeta.filter((m) => {
      const key = `${m.ayahIndex}:${m.refWord}`;
      return latest.get(key)?.said && !noise.has(key);
    });
    const current = said[said.length - 1];
    if (current) {
      const key = `${current.ayahIndex}:${current.refWord}`;
      const lastInAyah = Math.max(
        ...wordsMeta.filter((m) => m.ayahIndex === current.ayahIndex).map((m) => m.wordIndex),
      );
      if ((attemptsAt.get(key) ?? 0) >= 2 && current.wordIndex < lastInAyah)
        rereading.push({ ayahIndex: current.ayahIndex, wordIndex: current.wordIndex });
    }
  }
  return {
    evidence,
    mistakes,
    wordsMeta,
    attempts,
    reached,
    revealedUntil: shown,
    reachedUntil,
    rereading,
    frontier: reachedEnd,
    blocked,
  };
}

/**
 * Live: a wrong word is not shown. The learner may go back, but cannot move on until the word after it has
 * been said correctly. The wrong words after the last correct one are held back, and nothing after them is shown.
 * `faulty` holds `${ayahIndex}:${refWord}` of every word judged wrong (skipped words included).
 */
export function holdBack(
  wordsMeta: readonly WordMeta[],
  faulty: ReadonlySet<string>,
  reachedUntil: readonly number[],
): { blocked: WordRef[]; revealedUntil: number[] } {
  const revealedUntil = [...reachedUntil];
  const reachedMeta = wordsMeta.filter((m) => m.status !== "pending" && m.status !== "unknown");
  let lastOk = -1;
  reachedMeta.forEach((m, k) => {
    if (!faulty.has(`${m.ayahIndex}:${m.refWord}`)) lastOk = k;
  });
  const blocked: WordRef[] = reachedMeta
    .slice(lastOk + 1)
    .map((m) => ({ ayahIndex: m.ayahIndex, wordIndex: m.wordIndex }));
  const first = blocked[0];
  if (first)
    revealedUntil.forEach((until, ayahIndex) => {
      if (ayahIndex < first.ayahIndex) return;
      const mine = blocked.filter((b) => b.ayahIndex === ayahIndex).map((b) => b.wordIndex);
      revealedUntil[ayahIndex] = mine.length ? Math.min(until, ...mine) : 0;
    });
  return { blocked, revealedUntil };
}

export type UnitDiffResult = ReturnType<typeof unitDiffToEvidence>;
