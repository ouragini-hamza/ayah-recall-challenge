import { BookOpen, CheckCircle2, Clock, Eye, Mic } from "lucide-react";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { formatDuration, passageReference } from "@/lib/format";
import { format, useStrings } from "@/lib/i18n";
import { ar } from "@/lib/i18n/ar";
import { detectedMistakes, reviewedCorrections } from "@/lib/review/review";
import type { ExamSession, SelfAssessment } from "@/lib/session/types";
import { cn } from "@/lib/utils";
import { PassageText } from "./ayah-text";
import { AssessmentStatus, SelfAssessmentBadge } from "./assessment-status";

const BAR: Record<SelfAssessment, string> = {
  correct: "bg-success",
  minor: "bg-warning",
  revise: "bg-destructive",
};

export function SessionReport({ session }: { session: ExamSession }) {
  const t = useStrings();
  const rounds = session.rounds;
  const totalAyahs = rounds.reduce((n, r) => n + r.ayahs.length, 0);
  const duration = (session.finishedAt ?? session.startedAt) - session.startedAt;
  const counts: Record<SelfAssessment, number> = { correct: 0, minor: 0, revise: 0 };
  rounds.forEach((r) => {
    if (r.selfAssessment) counts[r.selfAssessment] += 1;
  });

  const stats = [
    { label: t.results.rounds, value: `${rounds.length} / ${session.settings.rounds}`, icon: CheckCircle2 },
    { label: t.results.totalAyahs, value: String(totalAyahs), icon: BookOpen },
    { label: t.results.duration, value: formatDuration(duration), icon: Clock },
  ];

  return (
    <div className="grid gap-6">
      <dl className="grid gap-3 sm:grid-cols-3">
        {stats.map(({ label, value, icon: Icon }) => (
          <div key={label} className="atelier-card p-5">
            <dt className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground sm:text-sm">
              <span>{label}</span>
              <Icon className="size-4 text-gold" aria-hidden="true" />
            </dt>
            <dd className="mt-2 font-display text-3xl font-bold tabular-nums text-heading sm:text-4xl">
              {value}
            </dd>
          </div>
        ))}
      </dl>

      <section className="atelier-card p-5 sm:p-6" aria-labelledby="breakdown-title">
        <h2 id="breakdown-title" className="font-display text-2xl font-bold text-heading">
          {t.results.breakdown}
        </h2>
        <div className="mt-4 flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-muted p-0.5" aria-hidden="true">
          {(Object.keys(counts) as SelfAssessment[]).map((k) =>
            counts[k] > 0 ? (
              <div
                key={k}
                className={cn("rounded-full transition-all", BAR[k])}
                style={{ width: `${(counts[k] / Math.max(1, rounds.length)) * 100}%` }}
              />
            ) : null,
          )}
        </div>
        <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
          {(Object.keys(counts) as SelfAssessment[]).map((k) => (
            <li
              key={k}
              className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/50 px-3 py-2"
            >
              <span className="flex items-center gap-2">
                <span className={cn("size-2.5 rounded-full", BAR[k])} aria-hidden="true" />
                <span className="text-muted-foreground">{t.assessment[k]}</span>
              </span>
              <span className="font-display text-lg font-bold tabular-nums text-heading">{counts[k]}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="review-title">
        <h2 id="review-title" className="mb-3 font-display text-2xl font-bold text-heading">
          {t.results.review}
        </h2>
        <Accordion type="multiple" className="grid gap-3">
          {rounds.map((r) => (
            <AccordionItem
              key={r.index}
              value={String(r.index)}
              className="atelier-card overflow-hidden px-5 last:border-b"
            >
              <AccordionTrigger className="gap-3 py-4 hover:no-underline">
                <span className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 text-start">
                  <span className="rounded-lg bg-secondary px-2.5 py-0.5 font-display text-base font-bold text-secondary-foreground">
                    {t.common.round} {r.index + 1}
                  </span>
                  <span className="text-sm font-medium text-heading">{passageReference(r.ayahs)}</span>
                  <SelfAssessmentBadge value={r.selfAssessment} />
                </span>
              </AccordionTrigger>
              <AccordionContent className="border-t border-border/60 pb-5 pt-4">
                <div className="rounded-2xl border border-gold/25 bg-mushaf p-4 sm:p-6">
                  <PassageText
                    ayahs={r.ayahs}
                    corrections={
                      r.assessment?.status === "completed" && r.assessment.corrections
                        ? reviewedCorrections(r.assessment.corrections, r.review)
                        : undefined
                    }
                  />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <AssessmentStatus result={r.assessment} />
                  {r.review?.confirmedAt != null && (
                    <span lang="ar" dir="rtl" className="rounded-full bg-muted px-2.5 py-0.5">
                      {format(ar.review.confirmedCount, {
                        count: detectedMistakes(r.ayahs, r.assessment, r.review).filter(
                          (m) => m.verdict === "mistake",
                        ).length,
                      })}
                    </span>
                  )}
                  {r.hadRecording && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5">
                      <Mic className="size-3.5 text-primary" aria-hidden="true" /> {t.results.recorded} · {formatDuration(r.recordingMs)}
                    </span>
                  )}
                  {r.hintUsed && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5">
                      <Eye className="size-3.5 text-gold" aria-hidden="true" /> {t.results.hintUsed}
                    </span>
                  )}
                </div>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
    </div>
  );
}
