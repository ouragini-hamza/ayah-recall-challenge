/** Arabic wording for faults found in a recitation. Sound names come from the model's alphabet. */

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

/** The model's sounds written as Arabic letters with vowel marks, so the learner can read what was heard. */
export function soundsToArabic(names: readonly string[]): string {
  let out = "";
  let previousVowel: string | null = null;
  for (const n of names) {
    const mark = MARKS.get(n);
    if (mark !== undefined) {
      // A short vowel directly followed by its long form is one sound written once.
      if (previousVowel !== null && previousVowel.charAt(0) === n.charAt(0) && n.length === 2)
        out = out.slice(0, -(MARKS.get(previousVowel)?.length ?? 0));
      out += mark;
      previousVowel = n;
    } else {
      out += n === "ں" ? "ن" : n.startsWith("<") ? "؟" : n;
      previousVowel = null;
    }
  }
  return out;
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
