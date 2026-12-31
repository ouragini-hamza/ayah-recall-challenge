import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { BookOpen, CheckCircle2, RotateCcw, Settings2 } from "lucide-react";

import { SessionReport } from "@/components/hifz/session-report";
import { StarMark } from "@/components/hifz/star-mark";
import { Button } from "@/components/ui/button";
import { useStrings } from "@/lib/i18n";
import { useSession } from "@/lib/session/session-context";

export const Route = createFileRoute("/results")({
  head: () => ({
    meta: [
      { title: "Session results — Hifz Challenge" },
      { name: "description", content: "Review each round's passage and your self-assessment." },
      { property: "og:title", content: "Session results — Hifz Challenge" },
      { property: "og:description", content: "Review each round's passage and your self-assessment." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResultsPage,
});

function ResultsPage() {
  const t = useStrings();
  const navigate = useNavigate();
  const { session, restartSession } = useSession();

  if (!session || session.status !== "completed") {
    return (
      <div className="mx-auto max-w-md px-4 py-20">
        <div className="atelier-card flex flex-col items-center p-8 text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl border border-gold/30 bg-gold-soft/75 text-gold">
            <StarMark className="size-8" />
          </span>
          <h1 className="mt-5 font-display text-3xl font-bold text-heading">{t.results.noSession}</h1>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button asChild variant="hero">
              <Link to="/">{t.exam.goSetup}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/history">{t.nav.history}</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
      <header className="animate-rise relative mb-8 overflow-hidden rounded-3xl border border-gold/30 bg-card/90 p-6 shadow-soft sm:p-8">
        <div
          className="pointer-events-none absolute inset-y-0 right-0 w-1/2 bg-geometric opacity-20 [mask-image:linear-gradient(to_left,black,transparent)]"
          aria-hidden="true"
        />
        <div className="relative">
          <div className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold-soft/75 px-3 py-1 text-xs font-semibold uppercase tracking-[0.15em] text-gold-foreground">
            <BookOpen className="size-3.5 text-gold" aria-hidden="true" />
            {session.rangeLabel}
          </div>
          <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-heading sm:text-5xl">
            {t.results.title}
          </h1>
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
            {t.results.savedNote}
          </p>
        </div>
      </header>

      <SessionReport session={session} />

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Button
          variant="hero"
          size="lg"
          onClick={() => {
            // Nothing left to practise ("my mistakes only"): back to the setup, which says so.
            navigate({ to: restartSession() ? "/exam" : "/" });
          }}
        >
          <RotateCcw /> {t.results.restart}
        </Button>
        <Button asChild variant="outline" size="lg">
          <Link to="/">
            <Settings2 /> {t.results.newSetup}
          </Link>
        </Button>
      </div>
    </div>
  );
}
