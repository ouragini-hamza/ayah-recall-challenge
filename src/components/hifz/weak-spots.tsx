import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { downloadJson } from "@/lib/assessment/live-trace";
import { format } from "@/lib/i18n";
import { ar } from "@/lib/i18n/ar";
import { reviewData, weakSpots } from "@/lib/review/weak-spots";
import type { ExamSession } from "@/lib/session/types";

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
      className="mb-8 rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6"
    >
      <h2 id="weak-title" className="text-xl font-semibold text-primary-deep">
        {ar.weak.title}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{ar.weak.body}</p>
      <ul className="mt-3 divide-y divide-border">
        {spots.map((spot) => (
          <li key={spot.ayah.key} className="py-3">
            <p className="quran-text text-2xl text-destructive">
              {spot.words.map((w) => w.word).join("، ")}
            </p>
            <p className="text-xs text-muted-foreground">
              {spot.ayah.surahNameArabic} ﴿{spot.ayah.ayahNumber}﴾
              <span className="ms-3">{format(ar.weak.mistakes, { count: spot.count })}</span>
              <span className="ms-3">
                {format(ar.weak.clean, { count: spot.cleanAt === null ? 0 : 1 })}
              </span>
            </p>
          </li>
        ))}
      </ul>
      {data.length > 0 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => downloadJson(`review-verdicts-${Date.now()}.json`, data)}
        >
          <Download /> {ar.weak.export}
        </Button>
      )}
    </section>
  );
}
