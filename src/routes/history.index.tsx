import { createFileRoute, Link } from "@tanstack/react-router";
import { format as formatDate } from "date-fns";
import { Calendar, ChevronRight, Clock, History, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { SelfAssessmentBadge } from "@/components/hifz/assessment-status";
import { StarMark } from "@/components/hifz/star-mark";
import { WeakSpots } from "@/components/hifz/weak-spots";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDuration } from "@/lib/format";
import { useStrings } from "@/lib/i18n";
import { clearHistory, deleteSessionFromHistory, loadHistory } from "@/lib/session/history";
import type { ExamSession, SelfAssessment } from "@/lib/session/types";

export const Route = createFileRoute("/history/")({
  head: () => ({
    meta: [
      { title: "Session history — Hifz Challenge" },
      { name: "description", content: "Review your past Quran memorization examinations, saved on this device." },
      { property: "og:title", content: "Session history — Hifz Challenge" },
      { property: "og:description", content: "Review your past Quran memorization examinations." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HistoryPage,
});

function ConfirmDelete({ title, body, onConfirm, trigger }: { title: string; body: string; onConfirm: () => void; trigger: ReactNode }) {
  const t = useStrings();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{t.common.delete}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function HistoryPage() {
  const t = useStrings();
  const [sessions, setSessions] = useState<ExamSession[] | null>(null);

  useEffect(() => {
    setSessions(loadHistory());
  }, []);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
      <header className="animate-rise mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold-soft/75 px-3 py-1 text-xs font-medium text-gold-foreground">
            <History className="size-3.5 text-gold" aria-hidden="true" />
            <span>{t.nav.history}</span>
          </div>
          <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-heading sm:text-5xl">
            {t.history.title}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{t.history.body}</p>
        </div>
        {sessions && sessions.length > 0 && (
          <ConfirmDelete
            title={t.history.clearConfirmTitle}
            body={t.history.clearConfirmBody}
            onConfirm={() => {
              clearHistory();
              setSessions([]);
            }}
            trigger={
              <Button variant="outline" size="sm" className="hover:border-destructive/40 hover:text-destructive">
                <Trash2 /> {t.history.clear}
              </Button>
            }
          />
        )}
      </header>

      {sessions && <WeakSpots sessions={sessions} />}

      {sessions === null ? (
        <div className="grid gap-3">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </div>
      ) : sessions.length === 0 ? (
        <div className="atelier-card flex flex-col items-center border-dashed px-6 py-16 text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl border border-gold/30 bg-gold-soft/75 text-gold">
            <StarMark className="size-8" />
          </span>
          <p className="mt-5 font-display text-2xl font-bold text-heading">{t.history.empty}</p>
          <p className="mt-1.5 text-sm text-muted-foreground">{t.history.emptyBody}</p>
          <Button asChild variant="hero" size="lg" className="mt-6">
            <Link to="/">{t.exam.goSetup}</Link>
          </Button>
        </div>
      ) : (
        <ul className="grid gap-3">
          {sessions.map((s) => {
            const counts: Record<SelfAssessment, number> = { correct: 0, minor: 0, revise: 0 };
            s.rounds.forEach((r) => r.selfAssessment && (counts[r.selfAssessment] += 1));
            return (
              <li
                key={s.id}
                className="atelier-card group flex items-stretch gap-2 overflow-hidden transition-all hover:border-primary/40 hover:shadow-elevated"
              >
                <Link
                  to="/history/$sessionId"
                  params={{ sessionId: s.id }}
                  className="flex flex-1 items-center gap-4 p-4 transition-colors hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5"
                >
                  <div className="flex-1">
                    <p className="font-display text-2xl font-bold text-heading transition-colors group-hover:text-primary">
                      {s.rangeLabel}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="size-3.5 text-gold" aria-hidden="true" />
                        {formatDate(s.startedAt, "PPp")}
                      </span>
                      <span>
                        {s.rounds.length} {t.common.round.toLowerCase()}s × {s.settings.ayahsPerRound} {t.common.ayahs}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5 text-gold" aria-hidden="true" />
                        {formatDuration((s.finishedAt ?? s.startedAt) - s.startedAt)}
                      </span>
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(Object.keys(counts) as SelfAssessment[])
                        .filter((k) => counts[k] > 0)
                        .map((k) => (
                          <span key={k} className="inline-flex items-center gap-1.5">
                            <SelfAssessmentBadge value={k} />
                            <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                              ×{counts[k]}
                            </span>
                          </span>
                        ))}
                    </div>
                  </div>
                  <ChevronRight className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
                  <span className="sr-only">{t.history.view}</span>
                </Link>
                <div className="flex items-center border-s border-border/60 px-2.5">
                  <ConfirmDelete
                    title={t.history.deleteConfirmTitle}
                    body={t.history.deleteConfirmBody}
                    onConfirm={() => {
                      deleteSessionFromHistory(s.id);
                      setSessions(loadHistory());
                    }}
                    trigger={
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                        aria-label={`${t.common.delete} ${s.rangeLabel}`}
                      >
                        <Trash2 />
                      </Button>
                    }
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
