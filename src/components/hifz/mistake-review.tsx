import { Check, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { AssessmentResult } from "@/lib/assessment/adapter";
import { format } from "@/lib/i18n";
import { ar } from "@/lib/i18n/ar";
import type { Ayah } from "@/lib/quran/types";
import { detectedMistakes, toReview, type RoundReview, type Verdict } from "@/lib/review/review";
import { cn } from "@/lib/utils";

interface MistakeReviewProps {
  ayahs: Ayah[];
  assessment: AssessmentResult | null;
  review: RoundReview | null | undefined;
  onChange: (review: RoundReview) => void;
}

/** The mistakes the model found: all kept by default, each removable, then confirmed once. */
export function MistakeReview({ ayahs, assessment, review, onChange }: MistakeReviewProps) {
  const mistakes = detectedMistakes(ayahs, assessment, review);
  if (mistakes.length === 0) return null;
  const kept = mistakes.filter((m) => m.verdict === "mistake").length;
  const confirmed = review?.confirmedAt != null;

  const decide = (at: number, verdict: Verdict) =>
    onChange(
      toReview(
        mistakes.map((m, i) => (i === at ? { ...m, verdict } : m)),
        null,
      ),
    );

  return (
    <section
      lang="ar"
      dir="rtl"
      aria-labelledby="review-mistakes-title"
      className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6"
    >
      <h2 id="review-mistakes-title" className="text-lg font-semibold text-primary-deep">
        {ar.review.title}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{ar.review.body}</p>
      <ul className="mt-4 divide-y divide-border">
        {mistakes.map((m, i) => {
          const removed = m.verdict === "correct";
          const ayah = ayahs.find((a) => a.key === m.ayahKey);
          const heard = m.issue.detail?.heard?.map((part) => part.text).join("");
          return (
            <li
              key={`${m.ayahKey}#${m.wordIndex}`}
              className="flex flex-wrap items-center gap-3 py-3"
            >
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "quran-text text-2xl",
                    removed ? "text-success" : "text-destructive",
                  )}
                >
                  {m.word}
                </p>
                <p className="text-xs text-muted-foreground">
                  {ayah?.surahNameArabic} ﴿{ayah?.ayahNumber}﴾
                  {m.source === "hint" ? (
                    <span className="ms-2">{ar.review.revealed}</span>
                  ) : (
                    m.issue.detail && (
                      <span className="ms-2">
                        {heard ? `${ar.review.heard}: ${heard}` : ar.review.notHeard}
                      </span>
                    )
                  )}
                  {removed && <span className="ms-2 text-success">{ar.review.removed}</span>}
                </p>
              </div>
              {m.source === "model" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`${removed ? ar.review.undo : ar.review.keep}: ${m.word}`}
                  onClick={() => decide(i, removed ? "mistake" : "correct")}
                >
                  {removed ? <Undo2 /> : <Check />}
                  {removed ? ar.review.undo : ar.review.keep}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <p role="status" className="text-sm text-muted-foreground">
          {format(ar.review.confirmedCount, { count: kept })}
        </p>
        <Button
          type="button"
          variant={confirmed ? "ghost" : "hero"}
          disabled={confirmed}
          onClick={() => onChange(toReview(mistakes, Date.now()))}
        >
          <Check />
          {confirmed
            ? ar.review.saved
            : kept === mistakes.length
              ? ar.review.acceptAll
              : ar.review.save}
        </Button>
      </div>
    </section>
  );
}
