import { createContext, useContext, type ReactNode } from "react";

import type { AssessmentResult } from "@/lib/assessment/adapter";
import type { CorrectionIssue } from "@/lib/assessment/corrections";
import { format } from "@/lib/i18n";
import { ar } from "@/lib/i18n/ar";
import type { Ayah } from "@/lib/quran/types";
import { detectedMistakes, toReview, type RoundReview } from "@/lib/review/review";

/** What the learner can do with one red word, shown in the word's own window. */
export interface WordReview {
  removed: boolean;
  decided: boolean;
  /** A word revealed with the help button cannot be cancelled. */
  removable: boolean;
  decide: (removed: boolean) => void;
}

const ReviewContext = createContext<((issue: CorrectionIssue) => WordReview | null) | null>(null);

/** Null outside a review (history, results) and for words that are only flagged as uncertain. */
export function useWordReview(issue: CorrectionIssue, uncertain: boolean): WordReview | null {
  const lookup = useContext(ReviewContext);
  return uncertain ? null : (lookup?.(issue) ?? null);
}

interface MistakeReviewProps {
  ayahs: Ayah[];
  assessment: AssessmentResult | null;
  review: RoundReview | null | undefined;
  onChange: (review: RoundReview) => void;
  /** The passage whose red words are reviewed. */
  children: ReactNode;
}

/**
 * Lets the learner confirm or cancel each mistake on the passage itself. No extra step: a red word left as it is
 * counts as a mistake.
 */
export function MistakeReview({
  ayahs,
  assessment,
  review,
  onChange,
  children,
}: MistakeReviewProps) {
  const mistakes = detectedMistakes(ayahs, assessment, review);
  const removed = mistakes.filter((m) => m.verdict === "correct").length;

  const lookup = (issue: CorrectionIssue): WordReview | null => {
    const at = mistakes.findIndex(
      (m) => m.ayahKey === issue.ayahKey && m.wordIndex === issue.wordSpan.start,
    );
    const mistake = mistakes[at];
    if (!mistake) return null;
    return {
      removed: mistake.verdict === "correct",
      decided: Boolean(mistake.decided),
      removable: mistake.source === "model",
      decide: (cancel) =>
        onChange(
          toReview(
            mistakes.map((m, i) =>
              i === at ? { ...m, verdict: cancel ? "correct" : "mistake", decided: true } : m,
            ),
            Date.now(),
          ),
        ),
    };
  };

  return (
    <ReviewContext.Provider value={lookup}>
      {children}
      {mistakes.length > 0 && (
        <div
          lang="ar"
          dir="rtl"
          className="mt-5 rounded-2xl border border-border/75 bg-background/65 p-4 text-sm"
        >
          <p role="status" className="flex flex-wrap items-center gap-2 font-semibold">
            <span className="rounded-full bg-destructive-soft px-3 py-0.5 text-xs text-destructive">
              {format(ar.review.count, { count: mistakes.length - removed })}
            </span>
            {removed > 0 && (
              <span className="rounded-full bg-success-soft px-3 py-0.5 text-xs text-success">
                {format(ar.review.removedCount, { count: removed })}
              </span>
            )}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">{ar.review.hint}</p>
        </div>
      )}
    </ReviewContext.Provider>
  );
}
