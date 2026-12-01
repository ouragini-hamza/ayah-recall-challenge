/** Arabic wording for faults found in a recitation. Sound names come from the model's alphabet. */
import type { IssueDetail } from "./corrections";

const VOWELS = new Map<string, { name: string; long: boolean }>([
  ["a", { name: "الفتحة", long: false }],
  ["i", { name: "الكسرة", long: false }],
  ["u", { name: "الضمة", long: false }],
  ["aa", { name: "المدّ بالألف", long: true }],
  ["ii", { name: "المدّ بالياء", long: true }],
  ["uu", { name: "المدّ بالواو", long: true }],
]);

export const isVowelSound = (name: string) => VOWELS.has(name);

/** A sound as a reader would name it: a letter in quotes, or the name of the vowel. */
export function soundAr(name: string): string {
  const vowel = VOWELS.get(name);
  if (vowel) return vowel.name;
  if (name === "ں") return "النون المخفاة (الغنّة)";
  if (name.startsWith("<")) return "صوت غير عربي";
  return `«${name}»`;
}

/** The learner said `heard` where the recitation has `expected`. */
export function swapMessage(expected: string, heard: string): string {
  const e = VOWELS.get(expected);
  const h = VOWELS.get(heard);
  if (e && h && expected.charAt(0) === heard.charAt(0)) {
    return e.long
      ? `الصواب ${soundAr(expected)}، لكنك قصّرتها (${soundAr(heard)}).`
      : `الصواب ${soundAr(expected)} قصيرة، لكنك مددتها (${soundAr(heard)}).`;
  }
  if (e || h) return `الصواب ${soundAr(expected)}، لكنك نطقت ${soundAr(heard)}.`;
  return `نطقتَ ${soundAr(heard)} بدل ${soundAr(expected)}. الصواب: ${soundAr(expected)}.`;
}

/** The recitation has `expected` but it was not said. */
export function missingMessage(expected: readonly string[]): string {
  return `لم تنطق ${expected.map(soundAr).join(" و")}.`;
}

/** Something was said that the recitation does not have. */
export function extraMessage(heard: readonly string[], after?: string): string {
  const what = heard.map(soundAr).join(" و");
  return after ? `زدتَ ${what} بعد ${soundAr(after)}.` : `زدتَ ${what}.`;
}

export const notRecitedMessage = (words: readonly string[]) => `لم تقرأ: ${words.join(" ")}`;

const MARKS = new Map<string, string>([
  ["a", "\u064E"],
  ["i", "\u0650"],
  ["u", "\u064F"],
  ["aa", "\u064E\u0627"],
  ["ii", "\u0650\u064A"],
  ["uu", "\u064F\u0648"],
]);

export interface SoundPiece {
  text: string;
  wrong: boolean;
}

/** The model's sounds written as Arabic letters with vowel marks; `wrong[i]` marks the i-th sound. */
export function soundPieces(
  names: readonly string[],
  wrong: readonly boolean[] = [],
): SoundPiece[] {
  const pieces: (SoundPiece & { vowel: string | null })[] = [];
  names.forEach((n, i) => {
    const bad = wrong[i] === true;
    const mark = MARKS.get(n);
    if (mark === undefined) {
      pieces.push({ text: n === "ں" ? "ن" : n.startsWith("<") ? "؟" : n, wrong: bad, vowel: null });
      return;
    }
    const prev = pieces[pieces.length - 1];
    // A short vowel directly followed by its long form is one sound written once.
    if (prev && prev.vowel !== null && prev.vowel.charAt(0) === n.charAt(0) && n.length === 2) {
      pieces.pop();
      pieces.push({ text: mark, wrong: bad || prev.wrong, vowel: n });
    } else pieces.push({ text: mark, wrong: bad, vowel: n });
  });
  return pieces.map(({ text, wrong: bad }) => ({ text, wrong: bad }));
}

/** The model's sounds written as Arabic letters with vowel marks, so the learner can read what was heard. */
export function soundsToArabic(names: readonly string[]): string {
  return soundPieces(names)
    .map((piece) => piece.text)
    .join("");
}

/** Which sounds differ: those outside the longest common run of equal sounds. */
export function markDifferences(
  expected: readonly string[],
  heard: readonly string[],
): { expectedWrong: boolean[]; heardWrong: boolean[] } {
  const n = expected.length;
  const m = heard.length;
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      table[i]![j] =
        expected[i] === heard[j]
          ? table[i + 1]![j + 1]! + 1
          : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const expectedWrong = new Array<boolean>(n).fill(true);
  const heardWrong = new Array<boolean>(m).fill(true);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (expected[i] === heard[j]) {
      expectedWrong[i] = false;
      heardWrong[j] = false;
      i++;
      j++;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++;
    else j++;
  }
  return { expectedWrong, heardWrong };
}

/** The word as it should be next to what was heard, with the differing sounds marked. */
export function faultDetail(
  expectedText: string,
  expectedNames: readonly string[],
  heardNames: readonly string[],
): IssueDetail {
  const { expectedWrong, heardWrong } = markDifferences(expectedNames, heardNames);
  // A wrong letter is marked in the written word only when it appears once there, so it cannot be a different one.
  const marked: number[] = [];
  expectedNames.forEach((name, k) => {
    if (!expectedWrong[k] || isVowelSound(name) || name.length !== 1) return;
    const at: number[] = [];
    for (let p = expectedText.indexOf(name); p >= 0; p = expectedText.indexOf(name, p + 1))
      at.push(p);
    if (at.length === 1) marked.push(at[0]!);
  });
  const pieces = soundPieces(heardNames, heardWrong);
  const heard: { text: string; wrong: boolean }[] = [];
  for (const piece of pieces) {
    const last = heard[heard.length - 1];
    if (last && last.wrong === piece.wrong) last.text += piece.text;
    else heard.push({ ...piece });
  }
  return { expected: expectedText, expectedWrong: marked, heard: heard.length ? heard : null };
}

/** A faulty word: what it should be, what was heard, then the exact difference. */
export function wordFaultMessage(
  expectedText: string,
  heard: readonly string[] | null,
  detail: string,
): string {
  const said = heard && heard.length > 0 ? ` سُمع منك: «${soundsToArabic(heard)}».` : "";
  return `الصواب: «${expectedText}».${said} ${detail}`.trim();
}

export const HINT_NOTE = "نسيتَ هذه الكلمة وكشفتَها بزرّ المساعدة.";
