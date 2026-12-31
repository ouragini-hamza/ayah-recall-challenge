import { Check, CircleHelp, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  validateCorrections,
  type CorrectionIssue,
  type PassageCorrections,
} from "@/lib/assessment/corrections";
import { toArabicNumerals } from "@/lib/format";
import { format, useStrings } from "@/lib/i18n";
import type { Ayah } from "@/lib/quran/types";
import { cn } from "@/lib/utils";
import { IssuePopover } from "./issue-popover";
import { useWordReview } from "./mistake-review";

/** Every mistake looks the same: the word is red. */
const WRONG = "bg-destructive-soft text-destructive decoration-solid";

function IssueSpan({ issue, uncertain }: { issue: CorrectionIssue; uncertain: boolean }) {
  const t = useStrings();
  const review = useWordReview(issue, uncertain);
  return (
    <IssuePopover
      review={review}
      detail={issue.detail}
      explanation={issue.explanation}
      uncertain={uncertain}
      trigger={
        <Button
          variant="correction"
          size="inline"
          type="button"
          className={cn(
            WRONG,
            uncertain && "bg-muted text-muted-foreground decoration-dashed",
            review?.removed && "bg-success-soft text-success decoration-dotted",
          )}
          aria-label={`${issue.sourceSpan.text}: ${uncertain ? t.correction.needsReview : t.correction.mistake}`}
        >
          {issue.sourceSpan.text}
        </Button>
      }
    />
  );
}

export function CorrectionPassage({
  ayahs,
  report,
  className,
}: {
  ayahs: Ayah[];
  report: PassageCorrections;
  className?: string | undefined;
}) {
  const t = useStrings();
  const safeReport = validateCorrections(ayahs, report);
  return (
    <div className={cn("grid gap-4", className)}>
      {ayahs.map((ayah, index) => {
        const correction = safeReport.ayahs[index];
        const issues = correction?.issues ?? [];
        let cursor = 0;
        const parts = issues.map((issue) => {
          const before = ayah.text.slice(cursor, issue.sourceSpan.start);
          cursor = issue.sourceSpan.end;
          return (
            <span key={issue.id}>
              {before}
              <IssueSpan
                issue={issue}
                uncertain={
                  issue.reviewNeeded ||
                  // An ayah flagged for review because of particular words greys only those words.
                  (correction?.state === "needs_review" &&
                    !issues.some((other) => other.reviewNeeded))
                }
              />
            </span>
          );
        });
        return (
          <div key={ayah.key}>
            <p lang="ar" dir="rtl" className="quran-text text-2xl text-foreground sm:text-3xl">
              {parts}
              {ayah.text.slice(cursor)}
              <span
                className="mx-1.5 inline-block whitespace-nowrap text-[0.8em] text-gold"
                aria-label={format(t.correction.ayahMarker, { number: ayah.ayahNumber })}
              >
                ﴿{toArabicNumerals(ayah.ayahNumber)}﴾
              </span>
            </p>
            {correction?.state === "correct" && (
              <p className="flex items-center justify-end gap-1 text-xs text-success">
                <Check className="size-3.5" aria-hidden />
                {t.correction.correct}
              </p>
            )}
            {correction?.state === "needs_review" && (
              <p className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                <CircleHelp className="size-3.5" aria-hidden />
                {t.correction.needsReview}
              </p>
            )}
          </div>
        );
      })}
      {safeReport.ayahs.some((ayah) => ayah.issues.length > 0) && (
        <ul
          aria-label={t.correction.legend}
          className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-3 text-xs"
        >
          <li className="flex items-center gap-1.5">
            <span className={cn("rounded-sm p-1", WRONG)}>
              <X className="size-3" aria-hidden />
            </span>
            {t.correction.mistake}
          </li>
        </ul>
      )}
    </div>
  );
}
