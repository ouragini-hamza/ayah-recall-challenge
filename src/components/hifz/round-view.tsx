import {
  AlertTriangle,
  ArrowRight,
  AudioLines,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Flag,
  Loader2,
  RotateCcw,
  Shuffle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useRecorder } from "@/hooks/use-recorder";
import { getAssessmentProvider } from "@/lib/assessment/adapter";
import { downloadJson } from "@/lib/assessment/live-trace";
import { levelRules } from "@/lib/exam/levels";
import { buildPromptExcerpt } from "@/lib/exam/selection";
import { formatDuration, passageReference, toArabicNumerals } from "@/lib/format";
import { format, useStrings } from "@/lib/i18n";
import { ar } from "@/lib/i18n/ar";
import type { ExamSession, SelfAssessment } from "@/lib/session/types";
import { useSession } from "@/lib/session/session-context";
import { cn } from "@/lib/utils";
import { PassageText } from "./ayah-text";
import { AssessmentStatus, selfAssessmentTone } from "./assessment-status";
import { LiveRound } from "./live-round";
import { MistakeReview } from "./mistake-review";
import { ModelObservations } from "./model-observations";
import { QuranLabStatus } from "./quranlab-status";
import { RecorderPanel } from "./recorder-panel";
import { StarMark } from "./star-mark";

interface RoundViewProps {
  session: ExamSession;
  onFinishSession: () => void;
}

const ASSESSMENT_ICONS: Record<SelfAssessment, typeof CheckCircle2> = {
  correct: CheckCircle2,
  minor: AlertTriangle,
  revise: RotateCcw,
};

export function RoundView({ session, onFinishSession }: RoundViewProps) {
  const t = useStrings();
  const {
    submitRound,
    rateRound,
    reviewRound,
    advance,
    markHintUsed,
    canRerollPosition,
    rerollCurrentPosition,
  } = useSession();
  const round = session.rounds[session.currentIndex];
  const isLast = session.currentIndex === session.rounds.length - 1;
  const submitted = round?.finishedAt != null;
  const continuous = session.settings.mode === "continuous";
  const recorder = useRecorder();
  const [submitting, setSubmitting] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [liveTrace, setLiveTrace] = useState<unknown>(null);
  const [lockedRoundIndex, setLockedRoundIndex] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => { abortRef.current?.abort(); }, []);
  const [live, setLive] = useState(true);
  useEffect(() => {
    try { if (window.localStorage.getItem("hifz:live") === "0") setLive(false); } catch { /* storage unavailable */ }
  }, []);
  const toggleLive = (value: boolean) => {
    setLive(value);
    try { window.localStorage.setItem("hifz:live", value ? "1" : "0"); } catch { /* storage unavailable */ }
  };

  useEffect(() => {
    setNow(Date.now());
    if (submitted) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [submitted]);

  const first = round?.ayahs[0];
  if (!round || !first) return null;
  const rules = levelRules(session.settings.level);
  const prompt = buildPromptExcerpt(first, rules.promptWords);
  const promptWordCount = prompt.words.split(/\s+/u).filter(Boolean).length;
  const roundElapsed =
    round.startedAt && now ? (round.finishedAt ?? now) - round.startedAt : 0;
  const positionLocked =
    lockedRoundIndex === round.index ||
    (recorder.status !== "idle" && recorder.status !== "error");

  const finish = async () => {
    if (submitting) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setSubmitting(true);
    try {
      const audio = continuous ? await recorder.stop() : null;
      const provider = getAssessmentProvider();
      const assessment = await provider.assess({
        audio,
        expected: round.ayahs,
        signal: controller.signal,
        promptWords: promptWordCount,
      });
      submitRound(round.index, {
        recordingMs: continuous ? recorder.elapsedMs : 0,
        hadRecording: !!audio,
        assessment,
      });
    } catch {
      submitRound(round.index, {
        recordingMs: continuous ? recorder.elapsedMs : 0,
        hadRecording: !!recorder.audioUrl,
        assessment: { status: "error", providerId: getAssessmentProvider().id, message: "Assessment failed" },
      });
    } finally {
      setSubmitting(false);
    }
  };

  const options: { value: SelfAssessment; label: string; hint: string }[] = [
    { value: "correct", label: t.assessment.correct, hint: t.assessment.correctHint },
    { value: "minor", label: t.assessment.minor, hint: t.assessment.minorHint },
    { value: "revise", label: t.assessment.revise, hint: t.assessment.reviseHint },
  ];

  const compactPromptCard = (
    <div className="rounded-2xl border border-gold/25 bg-mushaf/80 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-gold-foreground">
          <StarMark className="size-3 text-gold" />
          {t.exam.beginFrom}
        </span>
        {promptWordCount > 0 &&
          (round.hintUsed ? (
            <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
              {first.surahNameEnglish}{" "}
              <span lang="ar" className="font-arabic">
                {first.surahNameArabic}
              </span>
            </span>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 rounded-full px-2 text-[11px]"
              onClick={() => markHintUsed(round.index)}
            >
              <Eye className="size-3" /> {t.exam.showHint}
            </Button>
          ))}
      </div>
      {promptWordCount > 0 ? (
        <p lang="ar" dir="rtl" className="quran-text mt-1.5 text-xl leading-relaxed text-heading">
          {prompt.words}
          {prompt.truncated && <span className="text-gold/80"> …</span>}
        </p>
      ) : (
        <p lang="ar" dir="rtl" className="mt-1.5 font-arabic text-base font-semibold text-heading">
          {first.surahNameArabic} ·{" "}
          {format(ar.levels.ayahPrompt, { number: toArabicNumerals(first.ayahNumber) })}
        </p>
      )}
    </div>
  );

  const widePromptSection = (
    <section
      aria-label={t.exam.beginFrom}
      className="mushaf-page animate-rise flex min-h-[20rem] flex-col justify-center px-6 py-12 text-center sm:px-12 sm:py-16"
    >
      <div className="ornament-divider mx-auto w-full max-w-xs">
        <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold-soft/75 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-foreground">
          <StarMark className="size-3.5 text-gold" />
          {t.exam.beginFrom}
        </span>
      </div>

      {promptWordCount > 0 ? (
        <p
          lang="ar"
          dir="rtl"
          className="quran-text mt-8 text-4xl text-heading sm:text-5xl xl:text-6xl"
        >
          {prompt.words}
          {prompt.truncated && <span className="text-gold/80"> …</span>}
        </p>
      ) : (
        // No words at this level: the surah and the ayah number say where to start.
        <div lang="ar" dir="rtl" className="mt-8">
          <p className="font-arabic text-2xl text-muted-foreground">{first.surahNameArabic}</p>
          <p className="mt-2 font-arabic text-4xl font-semibold text-heading sm:text-5xl">
            {format(ar.levels.ayahPrompt, { number: toArabicNumerals(first.ayahNumber) })}
          </p>
        </div>
      )}

      <p className="mt-10 text-sm text-muted-foreground">{t.exam.continueHint}</p>
      {prompt.basmalahOmitted && (
        <p className="mt-1 text-xs text-muted-foreground/80">{t.exam.basmalahNote}</p>
      )}

      <div className="mt-7 flex flex-wrap justify-center gap-2.5">
        {promptWordCount === 0 ? null : round.hintUsed || submitted ? (
          <p className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-secondary px-4 py-1.5 text-sm font-medium text-secondary-foreground shadow-sm">
            <span className="text-muted-foreground">{t.exam.hintLabel}:</span> {first.surahNameEnglish}{" "}
            <span lang="ar" className="font-arabic font-semibold">
              {first.surahNameArabic}
            </span>
          </p>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => markHintUsed(round.index)}
          >
            <Eye /> {t.exam.showHint}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-full"
          onClick={rerollCurrentPosition}
          disabled={!canRerollPosition || positionLocked || submitted}
        >
          <Shuffle /> {t.exam.changeStartingPoint}
        </Button>
      </div>
    </section>
  );

  const liveToggleCard = continuous ? (
    <label className="atelier-card flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-sm transition-colors hover:border-primary/40">
      <span className="flex items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
          <AudioLines className="size-4" aria-hidden="true" />
        </span>
        <span>
          <span className="font-medium text-heading">Live correction</span>{" "}
          <span className="ms-1 rounded-full bg-gold-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-gold-foreground">
            Beta
          </span>
          <span className="block text-xs text-muted-foreground">
            Real-time word reveal &amp; highlights
          </span>
        </span>
      </span>
      <input
        type="checkbox"
        checked={live}
        onChange={(e) => toggleLive(e.target.checked)}
        className="size-4.5 cursor-pointer accent-primary"
      />
    </label>
  ) : null;

  /* Single mounted LiveRound instance for continuous+live mode so starting never unmounts the session */
  if (!submitted && continuous && live) {
    return (
      <LiveRound
        key={round.index}
        ayahs={round.ayahs}
        promptWords={promptWordCount}
        maxReveals={rules.reveals}
        roundLabel={`${t.common.round} ${session.currentIndex + 1} ${t.common.of} ${session.rounds.length}`}
        idlePrompt={widePromptSection}
        idleToggle={liveToggleCard}
        promptCard={compactPromptCard}
        onStart={() => setLockedRoundIndex(round.index)}
        onStartFailed={() => setLockedRoundIndex(null)}
        onDone={(assessment, ms, trace) => {
          setLiveTrace(trace ?? null);
          submitRound(round.index, { recordingMs: ms, hadRecording: false, assessment });
        }}
      />
    );
  }

  return (
    <div className="grid gap-6">
      {/* Before submission (non-live continuous recorder or prompt-only): 2-column widescreen layout */}
      {!submitted && (
        <div className="grid gap-6 lg:grid-cols-[1fr_22.5rem] lg:items-start">
          {widePromptSection}

          <aside className="grid gap-4 lg:sticky lg:top-24">
            {liveToggleCard}
            {continuous ? (
              <RecorderPanel recorder={recorder} locked={submitting} />
            ) : (
              <div className="atelier-card p-5 text-sm text-muted-foreground">
                {t.setup.modePromptOnlyHint}
              </div>
            )}
            <div className="atelier-card flex flex-col gap-3 p-4 sm:p-5">
              <p className="inline-flex items-center justify-between text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <Clock className="size-4 text-gold" aria-hidden="true" />
                  {t.exam.roundTime}
                </span>
                <span className="font-display text-2xl font-bold tabular-nums text-heading">
                  {formatDuration(roundElapsed)}
                </span>
              </p>
              <Button
                type="button"
                variant="hero"
                size="lg"
                className="w-full"
                onClick={finish}
                disabled={submitting || recorder.status === "requesting"}
              >
                {submitting ? <Loader2 className="animate-spin" /> : <Flag />}
                {t.exam.finishRound}
              </Button>
            </div>
            {submitting && (
              <div className="atelier-card grid gap-2 p-4">
                <p role="status" className="text-sm text-muted-foreground">{t.quranlab.processing}</p>
                <Button variant="ghost" size="sm" className="w-fit" onClick={() => abortRef.current?.abort()}>
                  {t.quranlab.cancel}
                </Button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Post-Round Review: 2-column widescreen layout (Wide Mushaf Passage on left, Self-Assessment on right) */}
      {submitted && (
        <div className="animate-rise grid gap-6 lg:grid-cols-[1fr_23rem] lg:items-start">
          <section className="mushaf-page p-6 sm:p-10" aria-labelledby="revealed-title">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gold/25 pb-4">
              <div className="flex items-center gap-2.5">
                <StarMark className="size-5 text-gold" />
                <h2 id="revealed-title" className="font-display text-2xl font-bold text-heading sm:text-3xl">
                  {t.exam.revealedTitle}
                </h2>
              </div>
              <span className="rounded-full border border-gold/30 bg-gold-soft/75 px-3.5 py-1 text-xs font-semibold text-gold-foreground sm:text-sm">
                {passageReference(round.ayahs)}
              </span>
            </div>

            <MistakeReview
              ayahs={round.ayahs}
              assessment={round.assessment}
              review={round.review}
              onChange={(review) => reviewRound(round.index, review)}
            >
              <PassageText
                ayahs={round.ayahs}
                corrections={
                  round.assessment?.status === "completed" ? round.assessment.corrections : undefined
                }
                className="mt-6"
              />
            </MistakeReview>

            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border/60 pt-4">
              <AssessmentStatus result={round.assessment} />
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock className="size-3.5 text-gold" aria-hidden="true" />
                {t.exam.roundTime}: {formatDuration(roundElapsed)}
              </span>
            </div>

            {round.assessment?.status === "setup_needed" && (
              <div className="mt-4">
                <QuranLabStatus reason="missing_key" />
              </div>
            )}
            {round.assessment?.status === "error" && (
              <div className="mt-4 grid gap-2">
                {round.assessment.providerId === "quran-asr-word-diff" ? (
                  <>
                    <p role="status" className="text-sm text-muted-foreground">
                      Speech recognition could not finish. Your recording and manual assessment are still available.
                    </p>
                    <p
                      className="break-words rounded-xl border border-border bg-muted px-3 py-2 font-mono text-xs text-foreground"
                      dir="ltr"
                    >
                      {round.assessment.message}
                    </p>
                  </>
                ) : (
                  <QuranLabStatus reason={round.assessment.reason ?? "inference"} />
                )}
              </div>
            )}
            {round.assessment?.status === "observed" && (
              <ModelObservations observation={round.assessment.observation} />
            )}
            {liveTrace != null && (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => downloadJson(`live-take-${Date.now()}.json`, liveTrace)}
                >
                  <Download /> Download live take trace (JSON, no audio)
                </Button>
              </div>
            )}
            {recorder.audioUrl && (
              <div className="mt-5 grid gap-2 rounded-2xl border border-border/70 bg-background/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t.recorder.playback}
                </p>
                <audio controls src={recorder.audioUrl} className="w-full" />
              </div>
            )}
          </section>

          <section className="atelier-card p-6 lg:sticky lg:top-24" aria-labelledby="rate-title">
            <h2 id="rate-title" className="font-display text-2xl font-bold text-heading">
              {t.exam.rateTitle}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t.exam.rateHint}</p>
            <div role="radiogroup" aria-labelledby="rate-title" className="mt-5 grid gap-3">
              {options.map((o) => {
                const selected = round.selfAssessment === o.value;
                const Icon = ASSESSMENT_ICONS[o.value];
                return (
                  <Button
                    key={o.value}
                    type="button"
                    variant="outline"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => rateRound(round.index, o.value)}
                    className={cn(
                      "h-auto flex-col items-start gap-1 whitespace-normal rounded-2xl border p-4 text-start transition-all",
                      selected
                        ? cn(selfAssessmentTone[o.value], "shadow-soft ring-2 ring-current/25")
                        : "border-border bg-background/40 hover:border-primary/40 hover:bg-muted/50",
                    )}
                  >
                    <span className="flex items-center gap-2 font-semibold">
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      {o.label}
                    </span>
                    <span className="text-xs leading-relaxed opacity-85">{o.hint}</span>
                  </Button>
                );
              })}
            </div>
            <div className="mt-6 grid gap-3">
              {!round.selfAssessment && (
                <p className="text-center text-xs text-muted-foreground">{t.exam.rateRequired}</p>
              )}
              <Button
                type="button"
                variant="hero"
                size="lg"
                className="w-full"
                disabled={!round.selfAssessment}
                onClick={() => (isLast ? onFinishSession() : advance())}
              >
                {isLast ? t.exam.seeResults : t.exam.nextRound} <ArrowRight />
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
