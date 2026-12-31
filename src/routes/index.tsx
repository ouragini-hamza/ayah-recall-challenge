import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ChevronDown, RefreshCw } from "lucide-react";

import { SetupForm } from "@/components/hifz/setup-form";
import { StarMark } from "@/components/hifz/star-mark";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useStrings } from "@/lib/i18n";
import { quranMetaQuery } from "@/lib/quran/queries";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Hifz Challenge — Quran memorization self-examination" },
      {
        name: "description",
        content:
          "Test your Quran memorization: pick a Juz or Surah range, get a random ayah's opening words and recite from memory.",
      },
      { property: "og:title", content: "Hifz Challenge — اختبار الحفظ" },
      {
        property: "og:description",
        content: "Random-start Quran memorization tests with recording, review and self-assessment.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PracticePage,
});

function PracticePage() {
  const t = useStrings();
  const meta = useQuery(quranMetaQuery);

  return (
    <div className="mx-auto max-w-5xl px-4 pb-20 pt-6 sm:px-6 sm:pt-10">
      <header className="animate-rise relative mb-8 overflow-hidden rounded-3xl border border-gold/25 bg-card/85 px-6 py-7 shadow-soft backdrop-blur-sm sm:px-9 sm:py-8">
        <div
          className="pointer-events-none absolute -right-12 -top-12 size-56 rounded-full bg-gold/10 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-y-0 right-0 w-1/2 bg-geometric opacity-25 [mask-image:linear-gradient(to_left,black,transparent)]"
          aria-hidden="true"
        />
        <div className="relative flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-gold/35 bg-gold-soft/80 px-3 py-1 text-xs font-medium text-gold-foreground">
              <StarMark className="size-3.5 text-gold" />
              <span lang="ar" dir="rtl" className="font-arabic">
                {t.app.subtitleAr}
              </span>
              <span className="opacity-40">·</span>
              <span>{t.nav.practice}</span>
            </div>
            <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-heading sm:text-5xl">
              {t.setup.heroTitle}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {t.setup.heroBody}
            </p>
          </div>
        </div>
      </header>

      {meta.isPending ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_21rem]" aria-busy="true" aria-label={t.common.loading}>
          <div className="grid gap-6">
            <Skeleton className="h-60 rounded-3xl" />
            <Skeleton className="h-96 rounded-3xl" />
          </div>
          <Skeleton className="h-96 rounded-3xl" />
        </div>
      ) : meta.isError ? (
        <div
          className="rounded-3xl border border-destructive/30 bg-destructive-soft p-8 text-center shadow-soft"
          role="alert"
        >
          <p className="font-display text-2xl font-semibold text-destructive">{t.setup.metaError}</p>
          <p className="mt-2 text-sm text-muted-foreground">{meta.error.message}</p>
          <Button className="mt-5" onClick={() => meta.refetch()}>
            <RefreshCw /> {t.common.retry}
          </Button>
        </div>
      ) : (
        <SetupForm meta={meta.data} />
      )}

      <details className="group mt-8 overflow-hidden rounded-2xl border border-border/80 bg-card/85 shadow-soft transition-colors open:border-gold/35">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-medium text-heading transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2.5">
            <StarMark className="size-4 text-gold" />
            <span className="font-display text-lg font-semibold">{t.setup.howTitle}</span>
          </span>
          <ChevronDown className="size-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
        </summary>
        <div className="border-t border-border/60 bg-muted/25 px-5 py-5">
          <ol className="grid gap-3 sm:grid-cols-2">
            {t.setup.howSteps.map((step, index) => (
              <li
                key={step}
                className="flex items-start gap-3 rounded-xl border border-border/70 bg-card/90 p-3.5 text-sm text-muted-foreground"
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-gold-soft font-display text-sm font-bold text-gold-foreground">
                  {index + 1}
                </span>
                <span className="leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        </div>
      </details>
    </div>
  );
}
