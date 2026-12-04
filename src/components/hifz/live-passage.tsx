import { normalizeWord } from "@/lib/assessment/arabic";
import { sourceWords, type AlignedAyahEvidence } from "@/lib/assessment/corrections";
import type { Ayah } from "@/lib/quran/types";
import type { HintedWord } from "@/lib/assessment/hints";
import type { WordRef } from "@/lib/assessment/unit-diff";
import { cn } from "@/lib/utils";
import { IssuePopover } from "./issue-popover";

const DIGITS = "٠١٢٣٤٥٦٧٨٩";
const arabicNumber = (n: number) => String(n).replace(/\d/g, (d) => DIGITS[Number(d)] ?? d);

/** Every mistake looks the same: the word is red. */
const WRONG = "bg-destructive-soft text-destructive";
/** The word being read again right now: light brown, not judged again. A word already marked wrong stays red. */
const REREAD = "bg-[#a47c52]/10 text-[#a47c52]";

interface LivePassageProps {
  ayahs: readonly Ayah[];
  /** Source tokens before this index are shown, per ayah. */
  revealedUntil: readonly number[];
  evidence: readonly AlignedAyahEvidence[];
  /** Words said wrongly: shown as an empty place with a red line until the learner goes on correctly. */
  blocked?: readonly WordRef[];
  /** The word being read again right now. */
  rereading?: readonly WordRef[];
  /** Words the learner revealed with the help button; shown even though they were not recited. */
  hinted?: readonly HintedWord[];
}

/** The passage as it is being recited: only words already said are shown, each marked as it is judged. */
export function LivePassage({
  ayahs,
  revealedUntil,
  evidence,
  blocked = [],
  rereading = [],
  hinted = [],
}: LivePassageProps) {
  const hintKeys = new Set(hinted.map((h) => `${h.ayahIndex}:${h.wordIndex}`));
  const blockedKeys = new Set(blocked.map((b) => `${b.ayahIndex}:${b.wordIndex}`));
  const rereadKeys = new Set(rereading.map((b) => `${b.ayahIndex}:${b.wordIndex}`));
  return (
    <p lang="ar" dir="rtl" className="quran-text text-3xl leading-[2.6] sm:text-4xl">
      {ayahs.map((ayah, ayahIndex) => {
        const tokens = sourceWords(ayah.text);
        const until = revealedUntil[ayahIndex] ?? 0;
        const issues = evidence[ayahIndex]?.issues ?? [];
        let lastReal = -1;
        tokens.forEach((token, index) => {
          if (normalizeWord(token.text).length > 0) lastReal = index;
        });
        return (
          <span key={ayah.key}>
            {tokens.map((token, index) => {
              const isHint = hintKeys.has(`${ayahIndex}:${index}`);
              if (blockedKeys.has(`${ayahIndex}:${index}`) && !isHint)
                return (
                  <span
                    key={index}
                    role="img"
                    aria-label="كلمة نُطقت خطأ"
                    className="mx-1 inline-block h-[1em] border-b-4 border-destructive align-baseline"
                    style={{ width: `${Math.max(1.6, [...token.text].length * 0.32)}em` }}
                  />
                );
              if (index >= until && !isHint) return null;
              const issue =
                index < until
                  ? issues.find((i) => index >= i.wordSpan.start && index < i.wordSpan.end)
                  : undefined;
              const word = (
                <span
                  key={index}
                  title={isHint ? "كلمة كشفتَها بزرّ المساعدة" : undefined}
                  tabIndex={issue ? 0 : undefined}
                  className={cn(
                    "rounded-md px-1 transition-colors",
                    // A mistake stays red, also while it is read again; only a word without one turns brown.
                    index >= until
                      ? "text-muted-foreground"
                      : issue
                        ? WRONG
                        : rereadKeys.has(`${ayahIndex}:${index}`)
                          ? REREAD
                          : "text-success",
                    issue?.reviewNeeded && "underline decoration-dashed",
                    isHint && "border-b-2 border-dashed border-gold",
                  )}
                >
                  {token.text}{" "}
                </span>
              );
              return issue ? (
                <IssuePopover
                  key={index}
                  detail={issue.detail}
                  explanation={issue.explanation}
                  uncertain={issue.reviewNeeded}
                  trigger={word}
                />
              ) : (
                word
              );
            })}
            {until > lastReal && lastReal >= 0 && (
              <span className="text-gold">﴿{arabicNumber(ayah.ayahNumber)}﴾ </span>
            )}
          </span>
        );
      })}
    </p>
  );
}
