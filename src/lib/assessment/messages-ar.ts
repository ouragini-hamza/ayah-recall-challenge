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
