import { Check, CircleHelp, X } from "lucide-react";
import { cloneElement, useEffect, useId, useRef, useState, type ReactElement } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { IssueDetail } from "@/lib/assessment/corrections";
import { useStrings } from "@/lib/i18n";
import { ar } from "@/lib/i18n/ar";
import { cn } from "@/lib/utils";
import type { WordReview } from "./mistake-review";

/** The word with the letters that were not said as expected in green, keeping each letter with its marks. */
function ExpectedWord({ detail }: { detail: IssueDetail }) {
  const text = detail.expected;
  const marked = new Set(detail.expectedWrong);
  const parts: { text: string; wrong: boolean }[] = [];
  for (let at = 0; at < text.length;) {
    let end = at + 1;
    while (end < text.length && /\p{M}/u.test(text.charAt(end))) end++;
    const wrong = marked.has(at);
    const last = parts[parts.length - 1];
    if (last && last.wrong === wrong) last.text += text.slice(at, end);
    else parts.push({ text: text.slice(at, end), wrong });
    at = end;
  }
  return (
    <>
      {parts.map((part, k) => (
        <span key={k} className={part.wrong ? "text-success" : undefined}>
          {part.text}
        </span>
      ))}
    </>
  );
}

interface IssuePopoverProps {
  detail: IssueDetail | undefined;
  explanation: string;
  uncertain: boolean;
  /** Present while the learner can still confirm or cancel this mistake. */
  review?: WordReview | null | undefined;
  /** The red word the window belongs to (a button or any focusable element). */
  trigger: ReactElement<{ "aria-describedby"?: string | undefined }>;
}

/**
 * The window of a wrong word: what was expected and what was recited. One component for the result and the live
 * round, so a word looks and behaves the same while reciting and afterwards. Opens on hover or keyboard focus.
 */
export function IssuePopover({
  detail,
  explanation,
  uncertain,
  review,
  trigger,
}: IssuePopoverProps) {
  const t = useStrings();
  const [open, setOpen] = useState(false);
  const explanationId = useId();
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const Icon = uncertain ? CircleHelp : X;
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };
  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 200);
  };
  const show = () => {
    cancelClose();
    setOpen(true);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        asChild
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") show();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") scheduleClose();
        }}
        onClick={(event) => {
          // A click must not close a window that hovering has just opened: its buttons are inside.
          event.preventDefault();
          show();
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) show();
        }}
      >
        {cloneElement(trigger, { "aria-describedby": open ? explanationId : undefined })}
      </PopoverTrigger>
      <PopoverContent
        dir="ltr"
        className="max-w-[calc(100vw-2rem)] font-sans text-sm leading-normal"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerEnter={cancelClose}
        onPointerLeave={scheduleClose}
        onFocusCapture={cancelClose}
      >
        <div className="flex items-center justify-between gap-2">
          <p
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold",
              uncertain
                ? "bg-muted text-muted-foreground"
                : "bg-destructive-soft text-destructive",
            )}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            {uncertain ? t.correction.needsReview : t.correction.mistake}
          </p>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 rounded-lg"
            aria-label={t.correction.close}
            onClick={() => setOpen(false)}
          >
            <X className="size-3.5" />
          </Button>
        </div>
        {detail && (
          <dl className="mt-3 divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-muted/25">
            <div className="flex items-center justify-between gap-4 px-3.5 py-2">
              <dt className="text-xs font-medium text-muted-foreground">{t.correction.expected}</dt>
              <dd lang="ar" dir="rtl" className="quran-text text-xl text-heading">
                <ExpectedWord detail={detail} />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-3.5 py-2">
              <dt className="text-xs font-medium text-muted-foreground">{t.correction.recited}</dt>
              <dd lang="ar" dir="rtl" className="quran-text text-xl text-heading">
                {detail.heard ? (
                  detail.heard.map((part, k) => (
                    <span key={k} className={part.wrong ? "text-destructive" : undefined}>
                      {part.text}
                    </span>
                  ))
                ) : (
                  <span className="font-sans text-xs text-muted-foreground">
                    {t.correction.notSaid}
                  </span>
                )}
              </dd>
            </div>
          </dl>
        )}
        <p id={explanationId} lang="ar" dir="rtl" className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {explanation}
        </p>
        {review &&
          (review.removable ? (
            <div
              dir="rtl"
              lang="ar"
              className="mt-3.5 grid grid-cols-2 gap-2 border-t border-border/70 pt-3"
            >
              <Button
                type="button"
                size="sm"
                variant={review.decided && !review.removed ? "destructive" : "outline"}
                aria-pressed={review.decided && !review.removed}
                onClick={() => review.decide(false)}
              >
                <X /> {ar.review.confirm}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={review.removed ? "default" : "outline"}
                aria-pressed={review.removed}
                onClick={() => review.decide(true)}
              >
                <Check /> {ar.review.cancel}
              </Button>
            </div>
          ) : (
            <p dir="rtl" lang="ar" className="mt-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
              {ar.review.revealed}
            </p>
          ))}
      </PopoverContent>
    </Popover>
  );
}
