import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  Compass,
  Loader2,
  Mic,
  Repeat,
  SlidersHorizontal,
  Target,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LEVEL_ORDER, type Level } from "@/lib/exam/levels";
import { LIMITS, rangeBounds, toGlobal, validateSettings } from "@/lib/exam/range";
import { describeRange } from "@/lib/format";
import { format, useStrings } from "@/lib/i18n";
import { ar } from "@/lib/i18n/ar";
import { loadRangeAyahs } from "@/lib/quran/service";
import type { QuranMeta, RangeSelection, VersePosition } from "@/lib/quran/types";
import { weakSpots, type WeakSpot } from "@/lib/review/weak-spots";
import { loadHistory } from "@/lib/session/history";
import { useSession } from "@/lib/session/session-context";
import type { ExamSettings, RecitationMode } from "@/lib/session/types";
import { cn } from "@/lib/utils";
import { NumberStepper } from "./number-stepper";
import { StarMark } from "./star-mark";
import { validationMessage } from "./validation-message";

const LAST_SETTINGS_KEY = "hifz-challenge:last-settings:v1";

interface FormState {
  kind: "juz" | "surah";
  startJuz: number;
  endJuz: number;
  start: VersePosition;
  end: VersePosition;
  rounds: number;
  ayahsPerRound: number;
  avoidRepeats: boolean;
  mode: RecitationMode;
  level: Level;
  mistakesOnly: boolean;
}

const DEFAULTS: FormState = {
  kind: "juz",
  startJuz: 1,
  endJuz: 2,
  start: { surah: 2, ayah: 1 },
  end: { surah: 2, ayah: 141 },
  rounds: LIMITS.rounds.default,
  ayahsPerRound: LIMITS.ayahsPerRound.default,
  avoidRepeats: true,
  mode: "continuous",
  level: "medium",
  mistakesOnly: false,
};

const LEVEL_PIPS: Record<Level, number> = {
  easy: 1,
  medium: 2,
  hard: 3,
  expert: 4,
};

function toRange(s: FormState): RangeSelection {
  return s.kind === "juz"
    ? { kind: "juz", startJuz: s.startJuz, endJuz: s.endJuz }
    : { kind: "surah", start: s.start, end: s.end };
}

export function SetupForm({ meta }: { meta: QuranMeta }) {
  const t = useStrings();
  const navigate = useNavigate();
  const { startSession } = useSession();
  const [form, setForm] = useState<FormState>(DEFAULTS);

  const [spots, setSpots] = useState<WeakSpot[]>([]);

  useEffect(() => {
    setSpots(weakSpots(loadHistory()));
    try {
      const raw = window.localStorage.getItem(LAST_SETTINGS_KEY);
      if (raw) setForm({ ...DEFAULTS, ...(JSON.parse(raw) as Partial<FormState>) });
    } catch {
      /* ignore corrupt settings */
    }
  }, []);

  const update = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  const range = toRange(form);
  const validation = useMemo(
    () => validateSettings({ range, rounds: form.rounds, ayahsPerRound: form.ayahsPerRound }, meta),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(form), meta],
  );
  const willRepeat = validation.ok && form.avoidRepeats && validation.distinctStarts < form.rounds;

  const bounds = validation.available > 0 ? rangeBounds(range, meta) : null;
  const weakInRange = bounds
    ? spots.filter(({ ayah }) => {
        const at = toGlobal({ surah: ayah.surahNumber, ayah: ayah.ayahNumber }, meta);
        return at >= bounds.startGlobal && at <= bounds.endGlobal;
      }).length
    : 0;
  const mistakesOnly = form.mistakesOnly && weakInRange > 0;

  const start = useMutation({
    mutationFn: async () => {
      const settings: ExamSettings = {
        range,
        rounds: form.rounds,
        ayahsPerRound: form.ayahsPerRound,
        avoidRepeats: form.avoidRepeats,
        mode: form.mode,
        level: form.level,
        mistakesOnly,
      };
      const ayahs = await loadRangeAyahs(range, meta);
      return { settings, ayahs };
    },
    onSuccess: ({ settings, ayahs }) => {
      window.localStorage.setItem(LAST_SETTINGS_KEY, JSON.stringify(form));
      if (startSession(settings, ayahs, describeRange(settings.range, meta)) === null) {
        setSpots(weakSpots(loadHistory()));
        return;
      }
      navigate({ to: "/exam" });
    },
  });

  const renderSurahItems = (surahs: typeof meta.surahs) =>
    surahs.map((s) => (
      <SelectItem key={s.number} value={String(s.number)}>
        <span className="tabular-nums text-muted-foreground">{s.number}.</span> {s.nameEnglish}
        <span lang="ar" className="ms-2 font-arabic text-muted-foreground">
          {s.nameArabic.replace(/^سُورَةُ\s*/, "")}
        </span>
      </SelectItem>
    ));
  const fromSurahItems = renderSurahItems(meta.surahs);
  const toSurahItems = renderSurahItems(meta.surahs.filter((s) => s.number >= form.start.surah));

  const juzItems = meta.juzStarts.map((j) => (
    <SelectItem key={j.juz} value={String(j.juz)}>
      Juz {j.juz}
      <span className="ms-2 text-xs text-muted-foreground">
        from {meta.surahs[j.surah - 1]?.nameEnglish} {j.surah}:{j.ayah}
      </span>
    </SelectItem>
  ));

  return (
    <form
      className="grid gap-6 lg:grid-cols-[1fr_21.5rem]"
      onSubmit={(e) => {
        e.preventDefault();
        if (validation.ok && !start.isPending) start.mutate();
      }}
    >
      <div className="grid gap-6">
        {/* Section 01: Range */}
        <section
          className="atelier-card animate-rise p-5 sm:p-7"
          aria-labelledby="range-title"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl border border-gold/30 bg-gold-soft/70 text-gold-foreground">
                <BookOpen className="size-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  Step 01
                </p>
                <h2 id="range-title" className="font-display text-2xl font-bold text-heading">
                  {t.setup.rangeTitle}
                </h2>
              </div>
            </div>

            <Tabs
              value={form.kind}
              onValueChange={(v) => update({ kind: v as FormState["kind"] })}
              className="w-full sm:w-auto"
            >
              <TabsList className="grid w-full grid-cols-2 sm:inline-grid sm:w-auto">
                <TabsTrigger value="juz">
                  <Compass className="size-3.5" aria-hidden="true" />
                  {t.setup.byJuz}
                </TabsTrigger>
                <TabsTrigger value="surah">
                  <BookOpenCheck className="size-3.5" aria-hidden="true" />
                  {t.setup.bySurah}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {form.kind === "juz" ? (
            <div className="mt-6 grid gap-4 rounded-2xl border border-border/70 bg-muted/30 p-4 sm:grid-cols-2 sm:p-5">
              <div className="grid gap-2">
                <Label htmlFor="start-juz" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t.setup.fromJuz}
                </Label>
                <Select
                  value={String(form.startJuz)}
                  onValueChange={(v) => update({ startJuz: Number(v) })}
                >
                  <SelectTrigger id="start-juz" className="h-11 bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>{juzItems}</SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="end-juz" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t.setup.toJuz}
                </Label>
                <Select
                  value={String(form.endJuz)}
                  onValueChange={(v) => update({ endJuz: Number(v) })}
                >
                  <SelectTrigger id="end-juz" className="h-11 bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>{juzItems}</SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">{t.setup.juzExact}</p>
            </div>
          ) : (
            <div className="mt-6 grid gap-4 rounded-2xl border border-border/70 bg-muted/30 p-4 sm:p-5">
              {(["start", "end"] as const).map((which) => {
                const pos = form[which];
                const max = meta.surahs[pos.surah - 1]?.ayahCount ?? 1;
                return (
                  <div key={which} className="grid gap-3 sm:grid-cols-[1fr_7.5rem]">
                    <div className="grid gap-2">
                      <Label
                        htmlFor={`${which}-surah`}
                        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                      >
                        {which === "start" ? t.setup.fromSurah : t.setup.toSurah}
                      </Label>
                      <Select
                        value={String(pos.surah)}
                        onValueChange={(v) => {
                          const surah = Number(v);
                          const count = meta.surahs[surah - 1]?.ayahCount ?? 1;
                          if (which === "start") {
                            update({
                              start: { surah, ayah: 1 },
                              end: { surah, ayah: count },
                            });
                          } else {
                            update({ end: { surah, ayah: count } });
                          }
                        }}
                      >
                        <SelectTrigger id={`${which}-surah`} className="h-11 bg-card">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="max-h-80">
                          {which === "start" ? fromSurahItems : toSurahItems}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <Label
                        htmlFor={`${which}-ayah`}
                        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                      >
                        {t.setup.ayahNumber}{" "}
                        <span className="font-normal text-muted-foreground">(1–{max})</span>
                      </Label>
                      <Input
                        id={`${which}-ayah`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={max}
                        className="h-11 bg-card tabular-nums"
                        value={Number.isFinite(pos.ayah) ? pos.ayah : ""}
                        onChange={(e) => {
                          const ayah = e.target.value === "" ? NaN : Number(e.target.value);
                          if (which === "start") {
                            const end =
                              form.end.surah === pos.surah &&
                              Number.isFinite(ayah) &&
                              ayah > form.end.ayah
                                ? { ...form.end, ayah: max }
                                : form.end;
                            update({ start: { ...pos, ayah }, end });
                          } else {
                            update({ end: { ...pos, ayah } });
                          }
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 02: Examination settings */}
        <section
          className="atelier-card animate-rise p-5 [animation-delay:60ms] sm:p-7"
          aria-labelledby="exam-title"
        >
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl border border-primary/25 bg-secondary text-secondary-foreground">
              <SlidersHorizontal className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                Step 02
              </p>
              <h2 id="exam-title" className="font-display text-2xl font-bold text-heading">
                {t.setup.examTitle}
              </h2>
            </div>
          </div>

          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <div className="grid gap-2.5 rounded-2xl border border-border/70 bg-muted/25 p-4">
              <Label htmlFor="rounds" className="text-sm font-medium text-heading">
                {t.setup.rounds}
              </Label>
              <NumberStepper
                id="rounds"
                label={t.setup.rounds}
                value={form.rounds}
                min={LIMITS.rounds.min}
                max={LIMITS.rounds.max}
                onChange={(rounds) => update({ rounds })}
                describedBy="rounds-hint"
              />
              <p id="rounds-hint" className="text-xs text-muted-foreground">
                {t.setup.roundsHint}
              </p>
            </div>
            <div className="grid gap-2.5 rounded-2xl border border-border/70 bg-muted/25 p-4">
              <Label htmlFor="ayahs-per-round" className="text-sm font-medium text-heading">
                {t.setup.ayahsPerRound}
              </Label>
              <NumberStepper
                id="ayahs-per-round"
                label={t.setup.ayahsPerRound}
                value={form.ayahsPerRound}
                min={LIMITS.ayahsPerRound.min}
                max={LIMITS.ayahsPerRound.max}
                onChange={(ayahsPerRound) => update({ ayahsPerRound })}
                describedBy="apr-hint"
              />
              <p id="apr-hint" className="text-xs text-muted-foreground">
                {t.setup.ayahsPerRoundHint}
              </p>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-border/70 bg-muted/35 p-4 transition-colors hover:bg-muted/50">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-card text-primary shadow-sm">
                <Repeat className="size-4" aria-hidden="true" />
              </span>
              <div>
                <Label htmlFor="avoid-repeats" className="cursor-pointer text-sm font-medium text-heading">
                  {t.setup.avoidRepeats}
                </Label>
                <p className="mt-0.5 text-xs text-muted-foreground">{t.setup.avoidRepeatsHint}</p>
              </div>
            </div>
            <Switch
              id="avoid-repeats"
              checked={form.avoidRepeats}
              onCheckedChange={(avoidRepeats) => update({ avoidRepeats })}
            />
          </div>

          {/* Difficulty Levels (Arabic) */}
          <div lang="ar" dir="rtl" className="mt-6 grid gap-4 border-t border-border/60 pt-6">
            <fieldset>
              <legend className="font-arabic text-sm font-semibold text-heading">
                {ar.levels.title}
              </legend>
              <RadioGroup
                dir="rtl"
                value={form.level}
                onValueChange={(v) => update({ level: v as Level })}
                className="mt-3 grid gap-3 sm:grid-cols-2"
              >
                {LEVEL_ORDER.map((level) => {
                  const pips = LEVEL_PIPS[level];
                  return (
                    <Label
                      key={level}
                      htmlFor={`level-${level}`}
                      className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border/80 bg-background/40 p-4 font-normal transition-all hover:border-primary/40 hover:bg-accent/35 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent/70 has-[[data-state=checked]]:shadow-soft"
                    >
                      <RadioGroupItem id={`level-${level}`} value={level} className="mt-1" />
                      <span className="grid flex-1 gap-1.5">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-heading">
                            {ar.levels.names[level]}
                          </span>
                          <span className="flex items-center gap-1" aria-hidden="true">
                            {[1, 2, 3, 4].map((dot) => (
                              <span
                                key={dot}
                                className={cn(
                                  "h-1.5 w-3 rounded-full transition-colors",
                                  dot <= pips ? "bg-gold" : "bg-border",
                                )}
                              />
                            ))}
                          </span>
                        </span>
                        <span className="text-xs leading-relaxed text-muted-foreground">
                          {ar.levels.hints[level]}
                        </span>
                      </span>
                    </Label>
                  );
                })}
              </RadioGroup>
            </fieldset>

            <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/70 bg-muted/35 p-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-card text-gold shadow-sm">
                  <Target className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <Label htmlFor="mistakes-only" className="cursor-pointer text-sm font-medium text-heading">
                    {ar.weak.onlyTitle}
                  </Label>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {weakInRange > 0
                      ? format(ar.weak.onlyHint, { count: weakInRange })
                      : ar.weak.none}
                  </p>
                </div>
              </div>
              <Switch
                id="mistakes-only"
                dir="ltr"
                checked={mistakesOnly}
                disabled={weakInRange === 0}
                onCheckedChange={(value) => update({ mistakesOnly: value })}
              />
            </div>
          </div>

          {/* Recitation mode */}
          <fieldset className="mt-6 border-t border-border/60 pt-6">
            <legend className="text-sm font-semibold text-heading">{t.setup.modeTitle}</legend>
            <RadioGroup
              value={form.mode}
              onValueChange={(v) => update({ mode: v as RecitationMode })}
              className="mt-3 grid gap-3 sm:grid-cols-2"
            >
              {(
                [
                  ["continuous", t.setup.modeContinuous, t.setup.modeContinuousHint, Mic],
                  ["prompt-only", t.setup.modePromptOnly, t.setup.modePromptOnlyHint, BookOpenCheck],
                ] as const
              ).map(([value, label, hint, Icon]) => (
                <Label
                  key={value}
                  htmlFor={`mode-${value}`}
                  className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border/80 bg-background/40 p-4 font-normal transition-all hover:border-primary/40 hover:bg-accent/35 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent/70 has-[[data-state=checked]]:shadow-soft"
                >
                  <RadioGroupItem id={`mode-${value}`} value={value} className="mt-1" />
                  <span className="grid gap-1">
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-heading">
                      <Icon className="size-3.5 text-primary" aria-hidden="true" />
                      {label}
                    </span>
                    <span className="text-xs leading-relaxed text-muted-foreground">{hint}</span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
        </section>
      </div>

      {/* Sticky Emerald & Gold Atelier Summary */}
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="animate-rise relative overflow-hidden rounded-3xl bg-hero p-6 text-white shadow-elevated ring-1 ring-gold/35 [animation-delay:120ms]">
          <div
            className="pointer-events-none absolute inset-0 bg-geometric opacity-55"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -right-12 -top-12 size-44 rounded-full bg-gold/15 blur-2xl"
            aria-hidden="true"
          />
          <div className="relative">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-bold tracking-tight text-white">
                {t.setup.summaryTitle}
              </h2>
              <StarMark className="size-6 text-gold/90" />
            </div>

            <div className="mt-4 h-px bg-gradient-to-r from-gold/50 via-gold/20 to-transparent" />

            <dl className="mt-5 grid gap-4 text-sm">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-xs">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-white/65">
                  {t.setup.summaryRange}
                </dt>
                <dd className="mt-1 font-display text-xl font-semibold text-white">
                  {validation.available > 0 ? describeRange(range, meta) : "—"}
                </dd>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                  <dt className="text-[11px] font-medium uppercase tracking-wider text-white/65">
                    {t.setup.summaryAvailable}
                  </dt>
                  <dd className="mt-1 font-display text-3xl font-bold tabular-nums text-white">
                    {validation.available || "—"}
                  </dd>
                </div>
                <div className="rounded-2xl border border-gold/25 bg-gold/10 p-3.5">
                  <dt className="text-[11px] font-medium uppercase tracking-wider text-gold">
                    {t.setup.summaryTotal}
                  </dt>
                  <dd className="mt-1 font-display text-3xl font-bold tabular-nums text-gold">
                    {Number.isFinite(form.rounds * form.ayahsPerRound)
                      ? form.rounds * form.ayahsPerRound
                      : "—"}
                  </dd>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/75">
                <span className="tabular-nums">
                  {Number.isFinite(form.rounds) ? form.rounds : "—"} ×{" "}
                  {Number.isFinite(form.ayahsPerRound) ? form.ayahsPerRound : "—"} {t.common.ayahs}
                </span>
                <span className="tabular-nums">
                  {t.setup.summaryStarts}: {validation.distinctStarts || "—"}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                <span lang="ar" dir="rtl" className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 font-arabic text-white/90">
                  {ar.levels.names[form.level]}
                </span>
                <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-white/90">
                  {form.mode === "continuous" ? t.setup.modeContinuous : t.setup.modePromptOnly}
                </span>
              </div>
            </dl>

            {validation.issues.length > 0 && (
              <ul
                className="mt-5 grid gap-2 rounded-2xl border border-destructive/30 bg-card p-3.5 text-sm text-destructive shadow-soft"
                role="alert"
              >
                {validation.issues.map((issue, i) => (
                  <li key={i} className="flex gap-2">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {validationMessage(issue, t)}
                  </li>
                ))}
              </ul>
            )}
            {willRepeat && (
              <p className="mt-5 rounded-2xl border border-gold/40 bg-gold-soft p-3 text-xs text-gold-foreground">
                {format(t.setup.repeatsWarning, { starts: validation.distinctStarts })}
              </p>
            )}
            {start.isError && (
              <p className="mt-5 rounded-2xl bg-card p-3.5 text-sm text-destructive" role="alert">
                {start.error instanceof Error ? start.error.message : String(start.error)}
              </p>
            )}

            <Button
              type="submit"
              variant="gold"
              size="xl"
              className="mt-6 w-full"
              disabled={!validation.ok || start.isPending}
            >
              {start.isPending ? (
                <>
                  <Loader2 className="animate-spin" /> {t.setup.starting}
                </>
              ) : (
                <>
                  {t.setup.start} <ArrowRight />
                </>
              )}
            </Button>
          </div>
        </div>
      </aside>
    </form>
  );
}
