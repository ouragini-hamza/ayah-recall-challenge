import { useEffect, useRef } from "react";

import { normalizeWord } from "@/lib/assessment/arabic";
import { sourceWords, type AlignedAyahEvidence } from "@/lib/assessment/corrections";
import type { HintedWord } from "@/lib/assessment/hints";
import type { WordRef } from "@/lib/assessment/unit-diff";
import type { Ayah } from "@/lib/quran/types";
import { cn } from "@/lib/utils";
import { IssuePopover } from "./issue-popover";

const DIGITS = "٠١٢٣٤٥٦٧٨٩";
const arabicNumber = (n: number) => String(n).replace(/\d/g, (d) => DIGITS[Number(d)] ?? d);

/** Every mistake looks the same: the word is red. */
const WRONG = "bg-destructive-soft text-destructive";
/** The word being read again right now: light brown, not judged again. A word already marked wrong stays red. */
const REREAD = "bg-[#a47c52]/12 text-[#a47c52]";
/** A word to review (the model did not hear it well, or is not sure): grey, neither right nor wrong, not a mistake. */
const UNHEARD = "bg-muted text-muted-foreground";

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
  /** True while active speech or unsettled trailing sounds are being tracked. */
  active?: boolean;
  /** True when every real word of the passage has been revealed. */
  completed?: boolean;
}

/** The passage as it is being recited: only words already said are shown, each marked as it is judged. */
export function LivePassage({
  ayahs,
  revealedUntil,
  evidence,
  blocked = [],
  rereading = [],
  hinted = [],
  active = false,
  completed = false,
}: LivePassageProps) {
  const hintKeys = new Set(hinted.map((h) => `${h.ayahIndex}:${h.wordIndex}`));
  const blockedKeys = new Set(blocked.map((b) => `${b.ayahIndex}:${b.wordIndex}`));
  const rereadKeys = new Set(rereading.map((b) => `${b.ayahIndex}:${b.wordIndex}`));
  const firstBlocked = blocked[0];
  const activeEdgeRef = useRef<HTMLSpanElement | null>(null);
  const progressSignature = `${revealedUntil.join(",")}|${blocked.length}|${hinted.length}|${active ? 1 : 0}`;

  useEffect(() => {
    const el = activeEdgeRef.current;
    if (!el) return;
    // Keep the currently recited line centered in the Mushaf scroll viewport so the reader never has to scroll manually.
    const container = el.closest("[data-mushaf-scroll]") as HTMLElement | null;
    if (container && container.scrollHeight > container.clientHeight && typeof container.scrollTo === "function") {
      const elRect = el.getBoundingClientRect();
      const cRect = container.getBoundingClientRect();
      const targetTop =
        container.scrollTop + (elRect.top - cRect.top) - cRect.height / 2 + elRect.height / 2;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
      return;
    }
    el.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [progressSignature]);

  const showCursor = active && !completed && blocked.length === 0;
  // Find the first ayah whose last real word has not been revealed yet.
  let cursorAyah = ayahs.length - 1;
  for (let a = 0; a < ayahs.length; a++) {
    const tokens = sourceWords(ayahs[a]!.text);
    let lastReal = -1;
    tokens.forEach((token, index) => {
      if (normalizeWord(token.text).length > 0) lastReal = index;
    });
    const until = revealedUntil[a] ?? 0;
    if (lastReal >= 0 && until <= lastReal) {
      cursorAyah = a;
      break;
    }
  }

  return (
    <p lang="ar" dir="rtl" className="quran-text text-3xl leading-[2.7] sm:text-4xl">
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
              const isFirstBlocked =
                firstBlocked?.ayahIndex === ayahIndex && firstBlocked?.wordIndex === index;
              if (blockedKeys.has(`${ayahIndex}:${index}`) && !isHint)
                return (
                  <span
                    key={index}
                    ref={isFirstBlocked ? activeEdgeRef : undefined}
                    role="img"
                    aria-label="كلمة نُطقت خطأ"
                    className="mx-1.5 inline-block h-[1em] animate-pulse rounded-t-sm border-b-4 border-destructive bg-destructive-soft/50 align-baseline"
                    style={{ width: `${Math.max(1.6, [...token.text].length * 0.32)}em` }}
                  />
                );
              if (index >= until && !isHint) return null;
              const issue =
                index < until
                  ? issues.find((i) => index >= i.wordSpan.start && index < i.wordSpan.end)
                  : undefined;
              const isEdgeWord = !showCursor && blocked.length === 0 && index === until - 1;
              const word = (
                <span
                  key={index}
                  ref={isEdgeWord ? activeEdgeRef : undefined}
                  title={isHint ? "كلمة كشفتَها بزرّ المساعدة" : undefined}
                  tabIndex={issue ? 0 : undefined}
                  className={cn(
                    "rounded-lg px-1.5 py-0.5 transition-colors",
                    // A mistake stays red, also while it is read again; only a word without one turns brown.
                    index >= until
                      ? "text-muted-foreground"
                      : issue
                        ? issue.reviewNeeded
                          ? UNHEARD
                          : cn(WRONG, "cursor-pointer hover:brightness-95")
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
              <span className="mx-1 text-[0.82em] text-gold">﴿{arabicNumber(ayah.ayahNumber)}﴾ </span>
            )}
            {showCursor && ayahIndex === cursorAyah && (
              <span
                ref={activeEdgeRef}
                aria-hidden="true"
                className="mx-1.5 inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-3 py-1.5 align-middle shadow-xs"
              >
                <span className="size-1.5 animate-pulse rounded-full bg-primary" />
                <span className="size-1.5 animate-pulse rounded-full bg-primary [animation-delay:150ms]" />
                <span className="size-1.5 animate-pulse rounded-full bg-primary [animation-delay:300ms]" />
              </span>
            )}
          </span>
        );
      })}
    </p>
  );
}
