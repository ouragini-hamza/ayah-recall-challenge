import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { BookOpen, Sparkles } from "lucide-react";
import { useEffect } from "react";

import { RoundView } from "@/components/hifz/round-view";
import { StarMark } from "@/components/hifz/star-mark";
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
import { Progress } from "@/components/ui/progress";
import { format, useStrings } from "@/lib/i18n";
import { useSession } from "@/lib/session/session-context";

export const Route = createFileRoute("/exam")({
  head: () => ({
    meta: [
      { title: "Examination — Hifz Challenge" },
      { name: "description", content: "Recite from memory, starting from a random ayah's opening words." },
      { property: "og:title", content: "Examination — Hifz Challenge" },
      { property: "og:description", content: "Recite from memory, starting from a random ayah's opening words." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ExamPage,
});

function ExamPage() {
  const t = useStrings();
  const navigate = useNavigate();
  const { session, completeSession, clearSession } = useSession();

  useEffect(() => {
    if (session?.status === "completed") navigate({ to: "/results" });
  }, [navigate, session?.status]);

  if (!session || session.status !== "in_progress") {
    return (
      <div className="mx-auto max-w-md px-4 py-20">
        <div className="atelier-card flex flex-col items-center p-8 text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl border border-gold/30 bg-gold-soft/75 text-gold">
            <StarMark className="size-8" />
          </span>
          <h1 className="mt-5 font-display text-3xl font-bold text-heading">{t.exam.noSession}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t.exam.noSessionBody}</p>
          <Button asChild variant="hero" size="lg" className="mt-6">
            <Link to="/">{t.exam.goSetup}</Link>
          </Button>
        </div>
      </div>
    );
  }

  const total = session.rounds.length;
  const done = session.rounds.filter((r) => r.finishedAt !== null).length;
  const { ayahsPerRound } = session.settings;
  const anySubmitted = done > 0;

  const finishSession = () => {
    completeSession();
    navigate({ to: "/results" });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-5 sm:px-6 lg:px-8">
      <div className="atelier-card mb-5 flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className="font-display text-2xl font-bold text-heading sm:text-3xl">
            {t.common.round} {session.currentIndex + 1}{" "}
            <span className="font-normal text-muted-foreground">
              {t.common.of} {total}
            </span>
          </h1>
          <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden="true" />
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <BookOpen className="size-3.5 text-gold" aria-hidden="true" />
            {session.rangeLabel}
          </p>
        </div>

        <div className="flex flex-1 items-center justify-between gap-4 sm:max-w-md sm:justify-end">
          <div className="flex flex-1 items-center gap-2.5 sm:max-w-48">
            <Progress
              value={(done / total) * 100}
              aria-label={`${done} of ${total} rounds completed`}
              className="h-2 flex-1"
            />
            <span className="text-xs font-semibold tabular-nums text-muted-foreground">
              {done}/{total}
            </span>
          </div>
          <p className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-gold/30 bg-gold-soft/75 px-3 py-1 text-xs font-semibold text-gold-foreground">
            <Sparkles className="size-3.5 text-gold" aria-hidden="true" />
            {format(t.exam.target, {
              count: ayahsPerRound,
              unit: ayahsPerRound === 1 ? t.common.ayah : t.common.ayahs,
            })}
          </p>
        </div>
      </div>

      <RoundView key={session.currentIndex} session={session} onFinishSession={finishSession} />

      <div className="mt-8 flex justify-center">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
              {t.exam.endSession}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t.exam.endSession}?</AlertDialogTitle>
              <AlertDialogDescription>
                {anySubmitted
                  ? "Submitted rounds will be saved to your history; the rest are discarded."
                  : "No rounds have been submitted, so nothing will be saved."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  if (anySubmitted) finishSession();
                  else {
                    clearSession();
                    navigate({ to: "/" });
                  }
                }}
              >
                {t.exam.endSession}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}
