import { createFileRoute, Link } from "@tanstack/react-router";
import { format as formatDate } from "date-fns";
import { ArrowLeft, Calendar } from "lucide-react";
import { useEffect, useState } from "react";

import { SessionReport } from "@/components/hifz/session-report";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useStrings } from "@/lib/i18n";
import { getSessionFromHistory } from "@/lib/session/history";
import type { ExamSession } from "@/lib/session/types";

export const Route = createFileRoute("/history/$sessionId")({
  head: () => ({
    meta: [
      { title: "Past session — Hifz Challenge" },
      { name: "description", content: "Review a past memorization session saved on this device." },
      { property: "og:title", content: "Past session — Hifz Challenge" },
      { property: "og:description", content: "Review a past memorization session saved on this device." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: HistoryDetailPage,
});

function HistoryDetailPage() {
  const t = useStrings();
  const { sessionId } = Route.useParams();
  const [session, setSession] = useState<ExamSession | null | undefined>(undefined);

  useEffect(() => {
    setSession(getSessionFromHistory(sessionId) ?? null);
  }, [sessionId]);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
      <Button asChild variant="outline" size="sm" className="mb-6 rounded-full">
        <Link to="/history">
          <ArrowLeft /> {t.nav.history}
        </Link>
      </Button>
      {session === undefined ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : session === null ? (
        <div className="atelier-card p-10 text-center text-muted-foreground">{t.history.notFound}</div>
      ) : (
        <>
          <header className="animate-rise mb-8 rounded-3xl border border-gold/25 bg-card/85 p-6 shadow-soft sm:p-8">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              <Calendar className="size-3.5 text-gold" aria-hidden="true" />
              {formatDate(session.startedAt, "PPPp")}
            </p>
            <h1 className="mt-2 font-display text-4xl font-bold tracking-tight text-heading sm:text-5xl">
              {session.rangeLabel}
            </h1>
          </header>
          <SessionReport session={session} />
        </>
      )}
    </div>
  );
}
