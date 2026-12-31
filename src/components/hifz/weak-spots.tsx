import { Download, Target } from "lucide-react";

import { Button } from "@/components/ui/button";
import { downloadJson } from "@/lib/assessment/live-trace";
import { format } from "@/lib/i18n";
import { ar } from "@/lib/i18n/ar";
import { reviewData, weakSpots } from "@/lib/review/weak-spots";
import type { ExamSession } from "@/lib/session/types";
import { cn } from "@/lib/utils";

/** The ayahs still to be mastered, and the download of the learner's verdicts. */
export function WeakSpots({ sessions }: { sessions: ExamSession[] }) {
  const spots = weakSpots(sessions).sort((a, b) => b.count - a.count);
  const data = reviewData(sessions);
  if (spots.length === 0 && data.length === 0) return null;
  return (
    <section
      lang="ar"
      dir="rtl"
      aria-labelledby="weak-title"
      className="atelier-card mb-8 border-gold/30 p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-gold/35 bg-gold-soft/80 text-gold-foreground">
          <Target className="size-5 text-gold" aria-hidden="true" />
        </span>
        <div>
          <h2 id="weak-title" className="text-xl font-bold text-heading">
            {ar.weak.title}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">{ar.weak.body}</p>
        </div>
      </div>

      {spots.length > 0 && (
        <ul className="mt-5 grid gap-3">
          {spots.map((spot) => {
            const cleanCount = spot.cleanAt === null ? 0 : 1;
            return (
              <li
                key={spot.ayah.key}
                className="rounded-2xl border border-border/75 bg-background/55 p-4"
              >
                <p className="quran-text text-2xl text-destructive">
                  {spot.words.map((w) => w.word).join("، ")}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="font-semibold text-heading">
                    {spot.ayah.surahNameArabic} ﴿{spot.ayah.ayahNumber}﴾
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full bg-destructive-soft px-2.5 py-0.5 font-medium text-destructive">
                      {format(ar.weak.mistakes, { count: spot.count })}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5">
                      <span>{format(ar.weak.clean, { count: cleanCount })}</span>
                      <span className="flex items-center gap-0.5" aria-hidden="true">
                        {[1, 2].map((pip) => (
                          <span
                            key={pip}
                            className={cn(
                              "size-2 rounded-full",
                              pip <= cleanCount ? "bg-success" : "bg-border",
                            )}
                          />
                        ))}
                      </span>
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {data.length > 0 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => downloadJson(`review-verdicts-${Date.now()}.json`, data)}
        >
          <Download /> {ar.weak.export}
        </Button>
      )}
    </section>
  );
}
