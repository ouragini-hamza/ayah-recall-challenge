import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";

import { SetupForm } from "@/components/hifz/setup-form";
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
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-8 sm:px-6">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold text-primary-deep">{t.setup.heroTitle}</h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">{t.setup.heroBody}</p>
      </header>

      {meta.isPending ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]" aria-busy="true" aria-label={t.common.loading}>
          <div className="grid gap-6">
            <Skeleton className="h-56 rounded-2xl" />
            <Skeleton className="h-80 rounded-2xl" />
          </div>
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      ) : meta.isError ? (
        <div className="rounded-2xl border border-destructive/30 bg-destructive-soft p-8 text-center" role="alert">
          <p className="font-display text-2xl text-destructive">{t.setup.metaError}</p>
          <p className="mt-2 text-sm text-muted-foreground">{meta.error.message}</p>
          <Button className="mt-5" onClick={() => meta.refetch()}>
            <RefreshCw /> {t.common.retry}
          </Button>
        </div>
      ) : (
        <SetupForm meta={meta.data} />
      )}

      <details className="mt-6 rounded-lg border border-border bg-card p-4">
        <summary className="cursor-pointer rounded-md font-medium text-primary-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t.setup.howTitle}
        </summary>
        <ol className="mt-3 grid list-inside list-decimal gap-2 text-sm text-muted-foreground">
          {t.setup.howSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}
