/**
 * The learner's review of the mistakes the model found in one round: they keep a mistake or remove it
 * ("I read it correctly"). Pure functions; a removed mistake is not counted anywhere.
 */
import type { AssessmentResult } from "@/lib/assessment/adapter";
import {
  validateCorrections,
  type CorrectionIssue,
  type PassageCorrections,
} from "@/lib/assessment/corrections";
import { HINT_NOTE } from "@/lib/assessment/messages-ar";
import type { Ayah, AyahKey } from "@/lib/quran/types";

export type Verdict = "mistake" | "correct";

export interface ReviewItem {
  ayahKey: AyahKey;
  /** Index into sourceWords(ayah.text). */
  wordIndex: number;
  word: string;
  verdict: Verdict;
  /** `hint`: the learner revealed the word, so it is not the model's judgement and cannot be removed. */
  source: "model" | "hint";
  /** The learner chose this verdict on the word itself; only such verdicts are used for tuning. */
  decided?: boolean | undefined;
  score?: number | undefined;
  kind?: string | undefined;
}

export interface RoundReview {
  items: ReviewItem[];
  /** When the learner last decided on a word. */
  confirmedAt: number | null;
}

export interface DetectedMistake extends ReviewItem {
  issue: CorrectionIssue;
}

const keyOf = (ayahKey: string, wordIndex: number) => `${ayahKey}#${wordIndex}`;

/** Every word shown red, in passage order, with the verdict already given (default: it is a mistake). */
export function detectedMistakes(
  ayahs: readonly Ayah[],
  assessment: AssessmentResult | null,
  review?: RoundReview | null,
): DetectedMistake[] {
  if (assessment?.status !== "completed" || !assessment.corrections) return [];
  const given = new Map(review?.items.map((item) => [keyOf(item.ayahKey, item.wordIndex), item]));
  return validateCorrections(ayahs, assessment.corrections).ayahs.flatMap((ayah, ayahIndex) =>
    ayah.issues
      .filter((issue) => !issue.reviewNeeded)
      .map((issue): DetectedMistake => {
        const wordIndex = issue.wordSpan.start;
        const before = given.get(keyOf(ayah.ayahKey, wordIndex));
        const hinted = issue.explanation.includes(HINT_NOTE);
        const scored = assessment.wordScores?.[`${ayahIndex}:${wordIndex}`];
        return {
          ayahKey: ayah.ayahKey,
          wordIndex,
          word: issue.sourceSpan.text,
          source: hinted ? "hint" : "model",
          verdict: hinted ? "mistake" : (before?.verdict ?? "mistake"),
          decided: before?.decided,
          score: scored?.score ?? before?.score,
          kind: scored?.kind ?? before?.kind,
          issue,
        };
      }),
  );
}

/** The review as stored: the mistakes without their display data. */
export function toReview(
  mistakes: readonly DetectedMistake[],
  confirmedAt: number | null,
): RoundReview {
  return {
    confirmedAt,
    items: mistakes.map(({ issue: _issue, ...item }) => item),
  };
}

/** The corrections without the mistakes the learner removed. */
export function reviewedCorrections(
  report: PassageCorrections,
  review: RoundReview | null | undefined,
): PassageCorrections {
  const removed = new Set(
    review?.items.filter((i) => i.verdict === "correct").map((i) => keyOf(i.ayahKey, i.wordIndex)),
  );
  if (removed.size === 0) return report;
  return {
    ayahs: report.ayahs.map((ayah) => {
      const issues = ayah.issues.filter((i) => !removed.has(keyOf(ayah.ayahKey, i.wordSpan.start)));
      if (issues.length === ayah.issues.length) return ayah;
      return {
        ...ayah,
        issues,
        state: ayah.state === "issues" && !issues.length ? "correct" : ayah.state,
      };
    }),
  };
}
