import { createFileRoute } from "@tanstack/react-router";
import { BookOpen, Lock, Sparkles } from "lucide-react";

import { StarMark } from "@/components/hifz/star-mark";
import { format, useStrings } from "@/lib/i18n";
import { QURAN_SOURCE } from "@/lib/quran/service";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About & data sources — Hifz Challenge" },
      {
        name: "description",
        content: "How Hifz Challenge works, its privacy approach, and the source of its Quran text.",
      },
      { property: "og:title", content: "About Hifz Challenge" },
      { property: "og:description", content: "How the examination works, privacy, and Quran text sources." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AboutPage,
});

function AboutPage() {
  const t = useStrings();
  const [before, after] = t.about.sourcesBody.split("{source}");
  const [mid, end] = (after ?? "").split("{edition}");
  const sections = [
    { icon: Sparkles, title: t.about.aiTitle, body: <p>{t.about.aiBody}</p> },
    { icon: Lock, title: t.about.privacyTitle, body: <p>{t.about.privacyBody}</p> },
    {
      icon: BookOpen,
      title: t.about.sourcesTitle,
      body: (
        <>
          <p>
            {before}
            <a href={QURAN_SOURCE.url} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
              {QURAN_SOURCE.name}
            </a>
            {mid}
            <a href={QURAN_SOURCE.tanzilUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
              {QURAN_SOURCE.editionLabel}
            </a>
            {end}
          </p>
          <p className="mt-3">{t.about.promptNote}</p>
        </>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-3xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
      <header className="animate-rise relative overflow-hidden rounded-3xl border border-gold/25 bg-card/85 p-7 shadow-soft sm:p-10">
        <div
          className="pointer-events-none absolute inset-y-0 right-0 w-1/2 bg-geometric opacity-20 [mask-image:linear-gradient(to_left,black,transparent)]"
          aria-hidden="true"
        />
        <div className="relative">
          <span className="inline-flex size-13 items-center justify-center rounded-2xl border border-gold/35 bg-gold-soft/80 text-gold shadow-sm">
            <StarMark className="size-8" />
          </span>
          <h1 className="mt-5 font-display text-4xl font-bold tracking-tight text-heading sm:text-5xl">
            {t.about.title}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-muted-foreground sm:text-lg">{t.about.intro}</p>
          <p className="mt-3 inline-block rounded-full border border-border/70 bg-muted/50 px-3 py-1 text-xs text-muted-foreground">
            {t.app.disclaimer}
          </p>
        </div>
      </header>

      <div className="mt-8 grid gap-4">
        {sections.map(({ icon: Icon, title, body }) => (
          <section key={title} className="atelier-card p-6 sm:p-7">
            <h2 className="flex items-center gap-3 font-display text-2xl font-bold text-heading">
              <span className="flex size-9 items-center justify-center rounded-xl border border-gold/30 bg-gold-soft/70 text-gold">
                <Icon className="size-4.5" aria-hidden="true" />
              </span>
              {title}
            </h2>
            <div className="mt-4 text-sm leading-relaxed text-muted-foreground">{body}</div>
          </section>
        ))}
      </div>
      <p className="mt-8 text-center text-xs text-muted-foreground">
        {format("Version {v}", { v: "0.1 (MVP)" })}
      </p>
    </div>
  );
}
