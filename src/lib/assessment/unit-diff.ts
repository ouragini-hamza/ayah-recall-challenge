/**
 * Sound-level comparison of what TajweedFormer heard with the expected sounds ("units") of each ayah.
 * Differences are projected onto the Uthmani words through the existing, fail-closed correction contract.
 */
import type { Ayah } from "@/lib/quran/types";
import { normalizeWord } from "./arabic";
import { sourceWords, type AlignedAyahEvidence } from "./corrections";
import type { WordMistake } from "./adapter";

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
  | { type: "ins"; h: number };

const isVowel = (name: string) => VOWELS.has(name);
const vowelBase = (name: string) => name.charAt(0);
const isLong = (name: string) => name.length === 2;

function describeSwap(expected: string, heard: string) {
  if (isVowel(expected) && isVowel(heard)) {
    if (vowelBase(expected) === vowelBase(heard))
      return `Vowel length: expected ${isLong(expected) ? "long" : "short"} “${expected}”, heard ${isLong(heard) ? "long" : "short"} “${heard}”.`;
    return `Vowel: expected “${expected}”, heard “${heard}”.`;
  }
  return `Expected “${expected}”, heard “${heard}”.`;
}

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
  allExpected: readonly ExpectedUnit[],
  allNames: readonly string[],
  heardNames: readonly string[],
  openEnd: boolean,
): { ops: Op[]; end: number } {
  const m = heardNames.length;
  // Live: the learner has only reached part of the passage, so only look a little past the sounds heard.
  const n = openEnd ? Math.min(allExpected.length, Math.ceil(m * 1.4) + 40) : allExpected.length;
  const expected = allExpected;
  const expectedNames = allNames;
  const pair = (e: string, h: string) => {
    if (e === h) return 0;
    if (isVowel(e) && isVowel(h)) return vowelBase(e) === vowelBase(h) ? 0.6 : 1;
    if (!isVowel(e) && !isVowel(h)) return 1;
    return 1.8;
  };
  const delCost = (i: number) => (expected[i]!.prompt ? 0 : 1);
  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) cost[i]![0] = cost[i - 1]![0]! + delCost(i - 1);
  for (let j = 1; j <= m; j++) cost[0]![j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      cost[i]![j] = Math.min(
        cost[i - 1]![j - 1]! + pair(expectedNames[i - 1]!, heardNames[j - 1]!),
        cost[i - 1]![j]! + delCost(i - 1),
        cost[i]![j - 1]! + 1,
      );
    }
  }
  const ops: Op[] = [];
  const EPS = 1e-9;
  let end = n;
  if (openEnd) {
    // Everything heard is explained by an expected prefix; the rest is simply not recited yet (no cost).
    // Ties prefer the shorter prefix so words are never claimed as reached without evidence.
    let best = cost[0]![m]!;
    end = 0;
    for (let k = 1; k <= n; k++) {
      const candidate = cost[k]![m]!;
      if (candidate < best - EPS) {
        best = candidate;
        end = k;
      }
    }
  }
  let i = end;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const p = pair(expectedNames[i - 1]!, heardNames[j - 1]!);
      if (Math.abs(cost[i]![j]! - (cost[i - 1]![j - 1]! + p)) < EPS) {
        ops.push({ type: p === 0 ? "match" : "sub", e: i - 1, h: j - 1 });
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && Math.abs(cost[i]![j]! - (cost[i - 1]![j]! + delCost(i - 1))) < EPS) {
      ops.push({ type: "del", e: i - 1 });
      i--;
    } else {
      ops.push({ type: "ins", h: j - 1 });
      j--;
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
  status: "recited" | "omitted" | "pending" | "prompt_recited" | "prompt_skipped" | "unknown";
}

interface WordFinding {
  total: number;
  matched: number;
  deleted: string[];
  subs: { expected: string; heard: string; low: boolean }[];
  extra: { heard: string; low: boolean }[];
  prompt: boolean;
  /** Live only: the learner has not reached this word yet. */
  pending: boolean;
}

export function unitDiffToEvidence(
  ayahs: readonly Ayah[],
  run: UnitRun,
  promptWords: number,
  options: { openEnd?: boolean } = {},
): {
  evidence: AlignedAyahEvidence[];
  mistakes: WordMistake[];
  /** Every word of the mapped ayahs, in order, with its expected sounds and what became of it. */
  wordsMeta: WordMeta[];
  /** Leading real words fully reached, per ayah. */
  reached: number[];
  /** Live: source tokens before this index (words, marks, Basmalah) may be shown, per ayah. */
  revealedUntil: number[];
} {
  const openEnd = options.openEnd === true;
  const name = (id: number) => run.vocab[id] ?? `#${id}`;
  const skip = (id: number) => id === run.blankId || id === run.wordBarId;

  // Expected units across the whole passage, in order, without word bars.
  const expected: ExpectedUnit[] = [];
  const idsByWord = new Map<string, number[]>();
  const mapped = ayahs.map((ayah, ayahIndex) => {
    const ref = run.reference.find((r) => r.ayahKey === ayah.key);
    const words = ref ? alignableWords(ayah, ref.wordCount) : null;
    if (ref && words)
      ref.units.forEach((id, k) => {
        if (skip(id)) return;
        const refWord = ref.words[k] ?? 0;
        expected.push({ ayahIndex, refWord, id, prompt: ayahIndex === 0 && refWord < promptWords });
        const key = `${ayahIndex}:${refWord}`;
        idsByWord.set(key, [...(idsByWord.get(key) ?? []), id]);
      });
    return { ref, words };
  });
  const heard = run.heard.filter((t) => !skip(t.id));
  const { ops, end } = align(
    expected,
    expected.map((u) => name(u.id)),
    heard.map((t) => name(t.id)),
    openEnd,
  );

  const findings = new Map<string, WordFinding>();
  const keyOf = (u: ExpectedUnit) => `${u.ayahIndex}:${u.refWord}`;
  expected.forEach((u, index) => {
    const key = keyOf(u);
    const f = findings.get(key) ?? {
      total: 0,
      matched: 0,
      deleted: [],
      subs: [],
      extra: [],
      prompt: u.prompt,
      pending: false,
    };
    f.total++;
    if (openEnd && index >= end) f.pending = true;
    findings.set(key, f);
  });
  const low = (h: number) => {
    const c = heard[h]?.confidence;
    return c !== null && c !== undefined && c < LOW_CONFIDENCE;
  };
  let previous: ExpectedUnit | null = null;
  const pendingInsertions: { h: number }[] = [];
  const flushInsertions = (target: ExpectedUnit) => {
    for (const ins of pendingInsertions.splice(0)) {
      findings.get(keyOf(target))?.extra.push({ heard: name(heard[ins.h]!.id), low: low(ins.h) });
    }
  };
  for (const op of ops) {
    if (op.type === "ins") {
      if (previous)
        findings.get(keyOf(previous))?.extra.push({ heard: name(heard[op.h]!.id), low: low(op.h) });
      else pendingInsertions.push({ h: op.h });
      continue;
    }
    const unit = expected[op.e]!;
    if (pendingInsertions.length) flushInsertions(unit);
    const f = findings.get(keyOf(unit))!;
    if (op.type === "match") f.matched++;
    else if (op.type === "sub")
      f.subs.push({ expected: name(unit.id), heard: name(heard[op.h]!.id), low: low(op.h) });
    else f.deleted.push(name(unit.id));
    previous = unit;
  }

  const mistakes: WordMistake[] = [];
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
    const flushOmitted = () => {
      if (!omittedRun.length) return;
      const first = omittedRun[0]!;
      const last = omittedRun[omittedRun.length - 1]!;
      issues.push({
        id: `u${ayahIndex}-${++id}`,
        category: "omitted",
        wordSpan: { start: first.wordIndex, end: last.wordIndex + 1 },
        explanation: `Not recited: ${omittedRun.map((w) => w.text).join(" ")}`,
        confidence: null,
        reviewNeeded: false,
      });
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
        return;
      }
      flushOmitted();
      if (f.matched === f.total && !f.extra.length) return;
      const letterSub = f.subs.some((s) => !isVowel(s.expected) || !isVowel(s.heard));
      const category: AlignedAyahEvidence["issues"][number]["category"] = letterSub
        ? "substituted"
        : f.subs.length || f.deleted.length
          ? "pronunciation"
          : "inserted_repeated";
      const parts = [
        ...f.subs.map((s) => describeSwap(s.expected, s.heard)),
        ...(f.deleted.length ? [`Not heard: ${f.deleted.join(" ")}.`] : []),
        ...(f.extra.length ? [`Extra sound heard: ${f.extra.map((x) => x.heard).join(" ")}.`] : []),
      ];
      issues.push({
        id: `u${ayahIndex}-${++id}`,
        category,
        wordSpan: { start: word.wordIndex, end: word.wordIndex + 1 },
        explanation: parts.join(" "),
        confidence: null,
        reviewNeeded: f.subs.some((s) => s.low) || f.extra.some((x) => x.low),
      });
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
  return { evidence, mistakes, wordsMeta, reached, revealedUntil };
}

export type UnitDiffResult = ReturnType<typeof unitDiffToEvidence>;
