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
 * Live only. Where the learner has got to is the starting guess for what they say next. A reading that goes back
 * to an earlier word is accepted over one that goes on only if going on costs more than going back by this much.
 * Otherwise a word read with two or three mistakes is taken for a word read again.
 */
export const LIVE_CONTINUE_MARGIN = 1.0;
/** The same, when the learner has got exactly to the first word of an ayah: what comes next is known for certain. */
export const LIVE_AYAH_START_CONTINUE_MARGIN = 2.0;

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

function align(
  expected: readonly ExpectedUnit[],
  expectedNames: readonly string[],
  heardNames: readonly string[],
  openEnd: boolean,
  wordStart: readonly boolean[],
  /** Live: where the learner had already got to. Of equally good readings, the one that ends there or further wins. */
  minEnd: number,
): { ops: Op[]; end: number } {
  const m = heardNames.length;
  // Live: the learner has only reached part of the passage, so only look a little past the sounds heard.
  const n = openEnd ? Math.min(expected.length, Math.ceil(m * 1.4) + 40) : expected.length;
  const W = m + 1;
  const pair = (e: string, h: string) => {
    if (e === h) return 0;
    if (isVowel(e) && isVowel(h)) return vowelBase(e) === vowelBase(h) ? 0.6 : 1;
    if (!isVowel(e) && !isVowel(h)) return 1;
    return 1.8;
  };
  const delCost = (i: number) => (expected[i]!.prompt ? 0 : 1);
  const EPS = 1e-9;
  // bp: how the plain (pre-restart) value of a state was reached: 0 match/sub, 1 delete, 2 insert.
  const bp = new Uint8Array((n + 1) * W);
  // jumpFrom: set when going back to this word start (after the heard sounds so far) is cheaper.
  const jumpFrom = new Int32Array((n + 1) * W).fill(-1);
  let post = new Float64Array(n + 1);
  const pre = new Float64Array(n + 1);
  for (let i = 1; i <= n; i++) {
    pre[i] = pre[i - 1]! + delCost(i - 1);
    bp[i * W] = 1;
    post[i] = pre[i]!;
  }
  for (let j = 1; j <= m; j++) {
    pre[0] = post[0]! + EXTRA_SOUND_COST;
    bp[j] = 2;
    for (let i = 1; i <= n; i++) {
      const diag = post[i - 1]! + pair(expectedNames[i - 1]!, heardNames[j - 1]!);
      const del = pre[i - 1]! + delCost(i - 1);
      const ins = post[i]! + EXTRA_SOUND_COST;
      let best = diag;
      let how = 0;
      // On a tie prefer deleting the expected sound, so heard sounds are matched at the earliest place
      // rather than being paired with identical sounds far later in the passage at the same cost.
      if (del <= best + EPS) {
        best = del;
        how = 1;
      }
      if (ins < best - EPS) {
        best = ins;
        how = 2;
      }
      pre[i] = best;
      bp[i * W + j] = how;
    }
    // Restart: from anywhere further on, go back to the start of an earlier word.
    const next = new Float64Array(n + 1);
    let suffixMin = Number.POSITIVE_INFINITY;
    let suffixArg = -1;
    for (let i = n; i >= 0; i--) {
      let value = pre[i]!;
      if (i > 0 && wordStart[i] === true && suffixArg > i) {
        const viaJump = suffixMin + RESTART_PENALTY;
        if (viaJump < value - EPS) {
          value = viaJump;
          jumpFrom[i * W + j] = suffixArg;
        }
      }
      next[i] = value;
      if (pre[i]! < suffixMin) {
        suffixMin = pre[i]!;
        suffixArg = i;
      }
    }
    post = next;
  }
  const traceFrom = (endK: number): Op[] => {
    const ops: Op[] = [];
    let i = endK;
    let j = m;
    let viaPost = true;
    while (i > 0 || j > 0) {
      const idx = i * W + j;
      if (viaPost && j > 0 && jumpFrom[idx]! >= 0) {
        const from = jumpFrom[idx]!;
        ops.push({ type: "jump", from, to: i });
        i = from;
        viaPost = false;
        continue;
      }
      const how = j === 0 ? 1 : i === 0 ? 2 : bp[idx]!;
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
      } else {
        ops.push({ type: "ins", h: j - 1 });
        j--;
        viaPost = true;
      }
    }
    return ops.reverse();
  };
  /** The learner read at least one whole earlier word, every sound right, after going back: a real re-read. */
  const rereadsAWholeWord = (ops: readonly Op[]): boolean => {
    let lastJump = -1;
    ops.forEach((op, at) => {
      if (op.type === "jump") lastJump = at;
    });
    if (lastJump < 0) return false;
    const matched = new Set<number>();
    for (const op of ops.slice(lastJump + 1)) if (op.type === "match") matched.add(op.e);
    for (let first = 0; first < expected.length; first++) {
      if (wordStart[first] !== true || !matched.has(first)) continue;
      let last = first;
      while (last + 1 < expected.length && wordStart[last + 1] !== true) last++;
      let whole = true;
      for (let e = first; e <= last && whole; e++) if (!matched.has(e)) whole = false;
      if (whole) return true;
    }
    return false;
  };
  let end = n;
  if (openEnd) {
    // Everything heard is explained by an expected prefix; the rest is simply not recited yet (no cost).
    // Of equally good prefixes, one that reaches the learner's earlier progress wins (a re-read fragment that also
    // occurs earlier in the passage must not drag the learner back); otherwise the shortest, so words are never
    // claimed as reached without evidence.
    let best = Number.POSITIVE_INFINITY;
    for (let k = 0; k <= n; k++) if (post[k]! < best) best = post[k]!;
    const ties: number[] = [];
    for (let k = 0; k <= n; k++) if (post[k]! <= best + EPS) ties.push(k);
    end = ties.find((k) => k >= minEnd) ?? ties[0]!;
    // The best reading goes back behind the learner's progress. Going on is the starting guess: keep it unless going
    // back is clearly better, or the learner really read a whole earlier word again.
    if (end < minEnd && minEnd > 0 && minEnd <= n) {
      let ahead = Number.POSITIVE_INFINITY;
      for (let k = minEnd; k <= n; k++) if (post[k]! < ahead) ahead = post[k]!;
      const atAyahStart =
        minEnd < expected.length && expected[minEnd]!.ayahIndex !== expected[minEnd - 1]!.ayahIndex;
      const margin = atAyahStart ? LIVE_AYAH_START_CONTINUE_MARGIN : LIVE_CONTINUE_MARGIN;
      if (ahead <= best + margin + EPS && !rereadsAWholeWord(traceFrom(end))) {
        let k = minEnd;
        while (post[k]! > ahead + EPS) k++;
        end = k;
      }
    }
  }
  return { ops: traceFrom(end), end };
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
  prompt: boolean;
  /** Live only: the learner has not reached this word yet. */
  pending: boolean;
  /** The first complete attempt at the word. Once a word has been judged, re-reading it never changes that. */
  first: FirstAttempt | null;
}

type FirstAttempt = Pick<WordFinding, "subs" | "deleted" | "extra" | "heard"> & { matched: number };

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
  options: { openEnd?: boolean; minEnd?: number } = {},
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
  const idsByWord = new Map<string, number[]>();
  const mapped = ayahs.map((ayah, ayahIndex) => {
    const ref = run.reference.find((r) => r.ayahKey === ayah.key);
    const words = ref ? alignableWords(ayah, ref.wordCount) : null;
    if (ref && words)
      ref.units.forEach((id, k) => {
        if (skip(id)) return;
        const refWord = ref.words[k] ?? 0;
        const last = expected[expected.length - 1];
        wordStart.push(!last || last.ayahIndex !== ayahIndex || last.refWord !== refWord);
        expected.push({ ayahIndex, refWord, id, prompt: ayahIndex === 0 && refWord < promptWords });
        const key = `${ayahIndex}:${refWord}`;
        idsByWord.set(key, [...(idsByWord.get(key) ?? []), id]);
      });
    return { ref, words };
  });
  const heard = run.heard.filter((t) => !skip(t.id));
  const { ops } = align(
    expected,
    expected.map((u) => name(u.id)),
    heard.map((t) => name(t.id)),
    openEnd,
    wordStart,
    options.minEnd ?? 0,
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
      f?.extra.push({ heard: name(heard[ins.h]!.id), low: low(ins.h) });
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
        };
      f.matched = 0;
      f.deleted = [];
      f.subs = [];
      f.extra = [];
      f.heard = [];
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
      if (previous) {
        const pf = findings.get(keyOf(previous));
        pf?.extra.push({ heard: name(heard[op.h]!.id), low: low(op.h) });
        pf?.heard.push(name(heard[op.h]!.id));
      } else pendingInsertions.push({ h: op.h });
      continue;
    }
    const unit = expected[op.e]!;
    const f = touch(op.e, op.type !== "del");
    if (pendingInsertions.length) flushInsertions(unit);
    if (op.type === "match") {
      f.matched++;
      f.heard.push(name(heard[op.h]!.id));
    } else if (op.type === "sub") {
      f.subs.push({ expected: name(unit.id), heard: name(heard[op.h]!.id), low: low(op.h) });
      f.heard.push(name(heard[op.h]!.id));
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
    if (idx <= lastSolid || f.prompt || (f.matched === 0 && f.subs.length === 0)) return;
    // Several clearly heard sounds that are not the word's own are a different word said in its place, not noise.
    if (saidWrongWord(f)) return;
    noise.add(k);
    f.matched = 0;
    f.subs = [];
    f.extra = [];
    f.heard = [];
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
          ids: part.units.sort((x, y) => x - y).map((u) => expected[u]!.id),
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
        ids: idsByWord.get(`${ayahIndex}:${refWord}`) ?? [],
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
