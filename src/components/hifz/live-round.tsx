import type { TajweedEvent, TajweedModel, TajweedSession } from "@quran-lab/tajweedformer";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Lightbulb,
  Loader2,
  Mic,
  RotateCcw,
  Square,
  Volume2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import type { AssessmentResult } from "@/lib/assessment/adapter";
import { normalizeWord } from "@/lib/assessment/arabic";
import {
  mapAlignedCorrections,
  sourceWords,
  type AlignedAyahEvidence,
} from "@/lib/assessment/corrections";
import { headSetFrom, judgeFinal } from "@/lib/assessment/final-judge";
import { applyHints, nextHintWord, type HintedWord } from "@/lib/assessment/hints";
import { HeadAccumulator, judgeLive, LIVE_PRESET, type LiveJudgement } from "@/lib/assessment/live-judge";
import { downloadJson, LiveTrace } from "@/lib/assessment/live-trace";
import {
  classifyQuranLabError,
  quranLab,
  QuranLabFailure,
  type QuranLabError,
} from "@/lib/assessment/quranlab";
import type { ExpectedAyahUnits, UnitRun, WordRef } from "@/lib/assessment/unit-diff";
import type { Preset, WordScore } from "@/lib/assessment/word-readout";
import { beepState, playBeep, primeBeep } from "@/lib/audio/beep";
import { formatDuration } from "@/lib/format";
import { ar } from "@/lib/i18n/ar";
import type { Ayah } from "@/lib/quran/types";
import { cn } from "@/lib/utils";
import { LivePassage } from "./live-passage";
import { QuranLabStatus } from "./quranlab-status";

interface LiveRoundProps {
  ayahs: Ayah[];
  promptWords: number;
  /** How many words may be revealed in this round (the level's rule). */
  maxReveals?: number;
  onStart: () => void;
  onStartFailed: () => void;
  onDone: (assessment: AssessmentResult, recordingMs: number, trace?: unknown) => void;
}

interface Heard {
  id: number;
  confidence: number | null;
}

interface LiveView {
  evidence: AlignedAyahEvidence[];
  revealedUntil: number[];
  blocked: WordRef[];
  rereading: WordRef[];
  method: LiveJudgement["method"];
  heard: number;
  confirmed: number;
}

const PRESET_STORAGE_KEY = "hifz:live-preset";
const BASMALAH = ["بسم", "الله", "الرحمن", "الرحيم"];

const PRESET_OPTIONS: { value: Preset; label: string; hint: string }[] = [
  { value: "beginner", label: "مبتدئ", hint: "أكثر تساهلًا مع المدود والحركات" },
  { value: "general", label: "عادي", hint: "توازن بين الحروف والحركات (موصى به)" },
  { value: "strict", label: "متقن", hint: "تدقيق أعلى في النطق والمدود" },
];

const ERROR_AR: Record<QuranLabError, string> = {
  missing_key: "مفتاح Quran Lab غير مضبوط في الإعدادات.",
  origin_denied: "تم رفض مفتاح Quran Lab أو نطاق الموقع الحالي.",
  offline: "يتطلّب تحميل الموديل والتحقق منه اتصالًا بالإنترنت.",
  unsupported: "المتصفح الحالي لا يدعم تشغيل الموديل محليًا (يلزم HTTPS أو localhost).",
  download: "تعذّر تنزيل الموديل المحلي. تحقّق من الاتصال وحاول مجددًا.",
  storage: "مساحة التخزين في المتصفح غير متاحة أو ممتلئة.",
  interrupted: "تمت مقاطعة الاستماع قبل إكمال التلاوة.",
  mic_denied: "تم رفض إذن الميكروفون. اسمح للموقع باستخدام الميكروفون من إعدادات المتصفح.",
  mic_unavailable: "لم يتم العثور على ميكروفون متصل بهذا الجهاز.",
  inference: "حدث خطأ غير متوقع أثناء تشغيل الموديل.",
};

const serverSnapshot = () => ({ status: "idle" as const });
const serverState = serverSnapshot();

function readStoredPreset(): Preset {
  try {
    const raw = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (raw === "beginner" || raw === "general" || raw === "strict") return raw;
  } catch {
    /* storage unavailable */
  }
  return LIVE_PRESET;
}

function realWordIndexesOf(ayah: Ayah): number[] {
  const real = sourceWords(ayah.text)
    .map((token, index) => ({ index, norm: normalizeWord(token.text) }))
    .filter((token) => token.norm.length > 0);
  const hasBasmalah =
    ayah.ayahNumber === 1 &&
    ayah.surahNumber !== 1 &&
    real.length > BASMALAH.length &&
    BASMALAH.every((word, k) => real[k]?.norm === word);
  return (hasBasmalah ? real.slice(BASMALAH.length) : real).map((token) => token.index);
}

const describe = (error: unknown) => {
  if (error instanceof Error) {
    const code = "code" in error ? ` [${String((error as { code?: unknown }).code)}]` : "";
    return `${error.name}${code}: ${error.message}`.slice(0, 300);
  }
  return String(error).slice(0, 300);
};

/** Live correction: words appear as they are recited, each marked as soon as its sounds are confirmed. */
export function LiveRound({
  ayahs,
  promptWords,
  maxReveals = Infinity,
  onStart,
  onStartFailed,
  onDone,
}: LiveRoundProps) {
  const labState = useSyncExternalStore(quranLab.subscribe, quranLab.snapshot, () => serverState);
  const [phase, setPhase] = useState<"idle" | "starting" | "listening" | "finishing">("idle");
  const [preset, setPreset] = useState<Preset>(LIVE_PRESET);
  const [error, setError] = useState<{ reason: QuranLabError; detail: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState<LiveView | null>(null);
  const [hints, setHints] = useState<HintedWord[]>([]);
  // Counted over the whole round: starting the recitation again does not give the reveal back.
  const [revealsUsed, setRevealsUsed] = useState(0);
  const [sound, setSound] = useState<string | null>(null);
  const [speechActive, setSpeechActive] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    setPreset(readStoredPreset());
  }, []);

  const selectPreset = (next: Preset) => {
    setPreset(next);
    try {
      window.localStorage.setItem(PRESET_STORAGE_KEY, next);
    } catch {
      /* storage unavailable */
    }
  };

  const wordMap = useMemo(() => ayahs.map((a) => realWordIndexesOf(a)), [ayahs]);
  const totalRecitableWords = useMemo(
    () =>
      wordMap.reduce(
        (sum, indexes, a) => sum + Math.max(0, indexes.length - (a === 0 ? promptWords : 0)),
        0,
      ),
    [promptWords, wordMap],
  );

  const state = useRef({
    session: null as TajweedSession | null,
    model: null as TajweedModel | null,
    vocab: [] as (string | null)[],
    reference: [] as ExpectedAyahUnits[],
    lastTokens: [] as Heard[],
    startedAt: 0,
    closed: false,
    finishing: false,
    restarting: false,
    hints: [] as HintedWord[],
    /** The first held-back word the warning sound was played for. */
    beepedFor: null as string | null,
    /** The model's raw output of every chunk of this take, joined, for the calibrated readout. */
    heads: new HeadAccumulator(),
    calibration: null as Readonly<Record<string, unknown>> | null,
    judged: null as LiveJudgement | null,
    judgedFor: -1,
    /** How far the learner has got, so reading an earlier passage again does not drag them back. */
    frontier: 0,
    /** Scores of words said long ago: kept so each update scores only the last words, not the whole take. */
    scores: new Map<string, WordScore>(),
    /** A record of this take (no audio), for downloading and tuning the judge. */
    trace: new LiveTrace(),
    preset: LIVE_PRESET as Preset,
  });

  useEffect(() => {
    const s = state.current;
    s.closed = false;
    return () => {
      s.closed = true;
      void s.session?.cancel().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (phase !== "listening") return;
    const id = window.setInterval(() => {
      if (state.current.startedAt > 0) setElapsedMs(Date.now() - state.current.startedAt);
    }, 500);
    return () => window.clearInterval(id);
  }, [phase]);

  const runFor = (heard: Heard[]): UnitRun => {
    const { model, vocab, reference } = state.current;
    return {
      vocab,
      blankId: model!.tokens.blank,
      wordBarId: model!.tokens.wordBar,
      reference,
      heard,
    };
  };

  const handleSessionEvent = (event: TajweedEvent) => {
    const s = state.current;
    const { type, ...rest } = event;
    s.trace.addEvent(type, rest);
    if (s.closed || s.finishing || s.restarting) return;
    if (event.type === "speechStarted") {
      setSpeechActive(true);
    } else if (event.type === "speechEnded") {
      setSpeechActive(false);
    } else if (event.type === "interrupted") {
      setSpeechActive(false);
      setNote("انقطع التقاط الصوت مؤقتًا — جارٍ انتظار الاستئناف…");
    } else if (event.type === "resumed") {
      setNote(null);
    } else if (event.type === "ended") {
      setSpeechActive(false);
      if (event.reason === "hidden" || event.reason === "background") {
        setNote("توقّف الميكروفون لأن الصفحة أصبحت في الخلفية. يمكنك «إنهاء الجولة» أو «إعادة البدء».");
      } else if (event.reason === "interrupted") {
        setNote("توقّف الاستماع بسبب مقاطعة صوتية من الجهاز. اضغط «إنهاء الجولة» أو «إعادة البدء».");
      } else if (event.reason === "error") {
        setNote("توقّف الاستماع بسبب خطأ في الميكروفون أو المعالجة. يمكنك «إنهاء الجولة» أو «إعادة البدء».");
      }
    }
  };

  const start = async (chosenPreset = preset) => {
    const s = state.current;
    onStart();
    setError(null);
    setNote(null);
    setView(null);
    setHints([]);
    setSpeechActive(false);
    setElapsedMs(0);
    setPhase("starting");
    primeBeep();
    s.preset = chosenPreset;
    s.beepedFor = null;
    s.heads.reset();
    s.judged = null;
    s.judgedFor = -1;
    s.frontier = 0;
    s.scores.clear();
    s.restarting = false;
    try {
      const model = await quranLab.load();
      await quranLab.disableSharing();
      if (!model.reference) throw new Error("This model build has no expected sounds (reference).");
      await model.reference.fetch();
      const reference: ExpectedAyahUnits[] = [];
      for (const ayah of ayahs) {
        const u = await model.reference.units(ayah.surahNumber, ayah.ayahNumber);
        reference.push({
          ayahKey: ayah.key,
          units: [...u.units],
          words: [...u.words],
          wordCount: u.wordCount,
        });
      }
      if (s.closed) return;
      s.model = model;
      s.calibration = model.calibration ? model.calibration.context(model.defaultContext) : null;
      s.reference = reference;
      s.vocab = Array.from({ length: model.tokens.count }, (_, id) => model.tokens.name(id));
      s.lastTokens = [];
      s.hints = [];
      s.finishing = false;
      s.trace.start({
        modelVersion: model.version,
        context: model.defaultContext,
        chunkMs: model.chunkMs(),
        backend: model.backend,
        ayahs: ayahs.map((a) => a.key),
        promptWords,
        preset: chosenPreset,
        // What the judge was given, so a take can be judged again offline exactly as it was live.
        vocab: s.vocab,
        reference: s.reference,
        userAgent: typeof navigator === "undefined" ? null : navigator.userAgent,
        startedAt: new Date().toISOString(),
      });
      const session = await model.listen({
        onEvent: handleSessionEvent,
      });
      if (s.closed) {
        await session.cancel().catch(() => undefined);
        return;
      }
      s.session = session;
      s.startedAt = Date.now();
      setView({
        evidence: [],
        revealedUntil: ayahs.map(() => 0),
        blocked: [],
        rereading: [],
        method: "greedy",
        heard: 0,
        confirmed: 0,
      });
      setPhase("listening");
      void (async () => {
        try {
          for await (const chunk of session.chunks) {
            if (s.closed || s.restarting) break;
            setSpeechActive(chunk.speech);
            const decoded = chunk.decoded;
            s.lastTokens = decoded.tokens.map((t) => ({ id: t.id, confidence: t.confidence }));
            s.trace.addChunk(chunk, (id) => s.vocab[id] ?? `#${id}`);
            const confirmed = s.lastTokens.slice(0, decoded.settled);
            s.heads.add(
              chunk.heads.get("log_probs"),
              chunk.heads.get("inter1_log_probs"),
              decoded.frames.length,
            );
            // Judged again only when more sounds are confirmed: the readout is the costly part.
            if (!s.judged || s.judgedFor !== confirmed.length) {
              const last = decoded.settled > 0 ? decoded.tokens[decoded.settled - 1] : undefined;
              s.judged = judgeLive(
                ayahs,
                runFor(confirmed),
                promptWords,
                s.heads,
                s.calibration,
                last ? last.lastMs : null,
                s.scores,
                s.frontier,
                s.preset,
              );
              s.judgedFor = confirmed.length;
              s.trace.addVerdict({
                settled: confirmed.length,
                heardMs: last ? last.lastMs : null,
                method: s.judged.method,
                frontier: s.frontier,
                blocked: s.judged.blocked,
                revealedUntil: s.judged.revealedUntil,
                rereading: s.judged.rereading,
                wordsMeta: s.judged.wordsMeta,
                faulty: s.judged.faulty,
              });
              s.frontier = Math.max(s.frontier, s.judged.frontier);
            }
            const out = s.judged;
            // A word said wrongly: one soft warning sound, once, when it is first held back.
            const first = out.blocked[0];
            const heldKey = first ? `${first.ayahIndex}:${first.wordIndex}` : null;
            if (heldKey && heldKey !== s.beepedFor) {
              playBeep();
              s.trace.addEvent("beep", { word: heldKey });
            }
            s.beepedFor = heldKey;
            setView({
              evidence: out.evidence,
              revealedUntil: out.revealedUntil,
              blocked: out.blocked,
              rereading: out.rereading,
              method: out.method,
              heard: s.lastTokens.length,
              confirmed: confirmed.length,
            });
          }
          if (!s.closed && !s.finishing && !s.restarting) {
            setSpeechActive(false);
            setNote((prev) => prev ?? "توقّف الاستماع. اضغط «إنهاء الجولة» لعرض النتيجة.");
          }
        } catch (e) {
          console.error("[live] chunks failed", e);
          if (!s.closed && !s.finishing && !s.restarting) {
            setSpeechActive(false);
            setNote(`توقّف الاستماع: ${describe(e)}`);
          }
        }
      })();
    } catch (e) {
      console.error("[live] start failed", e);
      const reason =
        e instanceof QuranLabFailure ? e.reason : classifyQuranLabError(e);
      setError({ reason, detail: describe(e) });
      setPhase("idle");
      onStartFailed();
    }
  };

  const restart = async () => {
    const s = state.current;
    if (s.finishing || s.restarting) return;
    s.restarting = true;
    s.trace.addEvent("restartPressed");
    const session = s.session;
    s.session = null;
    setSpeechActive(false);
    if (session) await session.cancel().catch(() => undefined);
    if (!s.closed) await start(s.preset);
  };

  const finish = async () => {
    const s = state.current;
    const session = s.session;
    if (!session || s.finishing) return;
    s.finishing = true;
    s.trace.addEvent("finishPressed");
    setSpeechActive(false);
    setPhase("finishing");
    try {
      let tokens = s.lastTokens;
      let headSet: ReturnType<typeof headSetFrom> = null;
      try {
        const heads = await session.finish();
        const firstAyah = ayahs[0];
        const lastAyah = ayahs[ayahs.length - 1];
        if (
          firstAyah &&
          lastAyah &&
          ayahs.every((ayah) => ayah.surahNumber === firstAyah.surahNumber)
        ) {
          session.reportRecited(firstAyah.surahNumber, firstAyah.ayahNumber, lastAyah.ayahNumber);
        }
        const decoded = heads.decoded();
        if (decoded) tokens = decoded.tokens.map((t) => ({ id: t.id, confidence: t.confidence }));
        headSet = headSetFrom((name) => heads.get(name));
      } catch (e) {
        console.error("[live] finish failed, using accumulated heads", e);
      }
      // Keep calibrated readout when session.finish() failed or returned no heads, using live chunks.
      headSet ??= s.heads.headSet();
      s.session = null;
      const model = s.model;
      const calibration =
        (model?.calibration ? model.calibration.context(model.defaultContext) : null) ??
        s.calibration;
      const judged = judgeFinal(ayahs, runFor(tokens), promptWords, headSet, calibration, s.preset);
      const { evidence, mistakes } = applyHints(ayahs, judged.evidence, judged.mistakes, s.hints);
      const method = judged.method;
      onDone(
        {
          status: "completed",
          providerId: "tajweedformer-v4",
          transcript: "",
          mistakes,
          corrections: mapAlignedCorrections(ayahs, evidence),
          method,
          preset: s.preset,
          ...(judged.wordScores ? { wordScores: judged.wordScores } : {}),
          ...(model ? { modelVersion: model.version } : {}),
        },
        Date.now() - s.startedAt,
        s.trace.toJSON(),
      );
    } catch (e) {
      console.error("[live] judging failed", e);
      s.finishing = false;
      setError({ reason: classifyQuranLabError(e), detail: describe(e) });
      setPhase("listening");
    }
  };

  const testSound = () => {
    primeBeep();
    playBeep();
    setTimeout(() => setSound(beepState()), 400);
  };

  const revealNext = () => {
    if (revealsUsed >= maxReveals) return;
    const next = nextHintWord(ayahs, view?.revealedUntil ?? [], promptWords, hints);
    if (!next) return;
    const all = [...hints, next];
    state.current.hints = all;
    setRevealsUsed((n) => n + 1);
    state.current.trace.addEvent("hint", { ...next });
    setHints(all);
  };

  const wordsLeft = nextHintWord(ayahs, view?.revealedUntil ?? [], promptWords, hints) !== null;
  const revealAllowed = revealsUsed < maxReveals;
  const canReveal = phase === "listening" && wordsLeft && revealAllowed;

  const revealedCount = useMemo(() => {
    if (!view) return 0;
    return wordMap.reduce((sum, indexes, a) => {
      const until = view.revealedUntil[a] ?? 0;
      const start = a === 0 ? promptWords : 0;
      const count = indexes.slice(start).filter((wordIndex) => wordIndex < until).length;
      return sum + count;
    }, 0);
  }, [promptWords, view, wordMap]);

  const progressPct =
    totalRecitableWords > 0 ? Math.min(100, Math.round((revealedCount / totalRecitableWords) * 100)) : 0;
  const allRevealed =
    phase === "listening" &&
    totalRecitableWords > 0 &&
    !wordsLeft &&
    (view?.blocked.length ?? 0) === 0 &&
    revealedCount >= totalRecitableWords;

  const busy = phase === "starting" || phase === "finishing";

  return (
    <section
      lang="ar"
      dir="rtl"
      className={cn(
        "grid gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft",
        phase !== "idle" && "pb-[calc(7rem+env(safe-area-inset-bottom))]",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground" role="status">
            {phase === "idle" &&
              "اضغط «ابدأ الاستماع» ثم اقرأ بعد المقطع الظاهر. تظهر كل كلمة بعد أن تنطقها."}
            {phase === "starting" &&
              (labState.status === "loading" && labState.cached === false
                ? "جارٍ تنزيل الموديل المحلي لأول مرة (~57 MB)…"
                : "جارٍ تجهيز الموديل والميكروفون…")}
            {phase === "listening" && (
              <span className="inline-flex items-center gap-2 text-foreground">
                <span
                  className={cn(
                    "size-2.5 rounded-full transition-colors",
                    speechActive ? "animate-pulse bg-success" : "animate-pulse bg-destructive",
                  )}
                  aria-hidden="true"
                />
                {speechActive ? "يُسمع صوتك الآن… تابع القراءة" : "الميكروفون مفتوح — في انتظار القراءة…"}
              </span>
            )}
            {phase === "finishing" && "جارٍ إنهاء الجولة وإعداد المراجعة…"}
          </p>
          {phase === "listening" && (
            <span className="rounded-full bg-muted px-2.5 py-0.5 font-sans text-xs tabular-nums text-foreground">
              {formatDuration(elapsedMs)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {phase === "idle" && (
            <Button type="button" variant="outline" size="sm" onClick={testSound}>
              <Volume2 /> تجربة التنبيه
            </Button>
          )}
          {phase === "idle" && (
            <Button type="button" variant="hero" onClick={() => void start()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Mic />}
              {error ? "حاول مرة أخرى" : "ابدأ الاستماع"}
            </Button>
          )}
        </div>
      </div>

      {phase === "idle" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/50 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">حساسية التقييم:</span>
            <div className="inline-flex rounded-lg border border-border bg-card p-0.5" role="group" aria-label="حساسية التقييم">
              {PRESET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => selectPreset(opt.value)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    preset === opt.value
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="text-muted-foreground">
              {PRESET_OPTIONS.find((o) => o.value === preset)?.hint}
            </span>
          </div>
          {labState.status === "ready" && (
            <span className="text-muted-foreground" dir="ltr">
              TajweedFormer {labState.version}
            </span>
          )}
        </div>
      )}

      {view && (
        <>
          {totalRecitableWords > 0 && (
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  التقدّم: {revealedCount} من {totalRecitableWords} كلمة ({progressPct}%)
                </span>
                <span>
                  {view.method === "readout"
                    ? `مقياس Quran Lab (${PRESET_OPTIONS.find((o) => o.value === state.current.preset)?.label ?? "عادي"})`
                    : "مقارنة الحروف (احتياطية)"}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {view.blocked.length > 0 && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive-soft px-3.5 py-2.5 text-xs text-destructive"
            >
              <span className="flex items-center gap-2 font-medium">
                <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                توقفت المتابعة عند كلمة فيها خطأ — أعد قراءتها أو انتقل للكلمة التالية
                {revealAllowed ? "، أو استخدم «كشف الكلمة»." : "."}
              </span>
            </div>
          )}

          {allRevealed && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-success/30 bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success"
            >
              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              أحسنت! أتممت قراءة المقطع بالكامل — اضغط «إنهاء الجولة» للمراجعة وحفظ التقييم.
            </div>
          )}

          <div className="rounded-xl border border-border/70 bg-background/60 p-4 sm:p-5">
            <LivePassage
              ayahs={ayahs}
              revealedUntil={view.revealedUntil}
              evidence={view.evidence}
              blocked={view.blocked}
              rereading={view.rereading}
              hinted={hints}
              active={phase === "listening" && (speechActive || view.heard > view.confirmed)}
              completed={allRevealed}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
            <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5" aria-label="دليل الألوان">
              <li className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-success" aria-hidden="true" />
                صحيح
              </li>
              <li className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-destructive" aria-hidden="true" />
                خطأ (اضغط لعرض الصواب)
              </li>
              <li className="flex items-center gap-1.5">
                <span className="inline-block w-3 border-b-2 border-dashed border-gold" aria-hidden="true" />
                كُشفت بالمساعدة
              </li>
              <li className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-[#a47c52]" aria-hidden="true" />
                إعادة قراءة
              </li>
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <span>
                سُمع {view.heard} صوتًا · تأكّد {view.confirmed}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => downloadJson(`live-take-${Date.now()}.json`, state.current.trace)}
              >
                <Download className="size-3.5" /> تنزيل البيانات (JSON)
              </Button>
            </div>
          </div>
        </>
      )}

      {sound && (
        <p className="text-xs text-muted-foreground">
          حالة الصوت: {sound}.{" "}
          {sound === "running"
            ? "إن لم تسمع شيئًا فتحقق من مفتاح الكتم الجانبي ومستوى صوت الجهاز."
            : "المتصفح لا يسمح بالصوت الآن؛ اضغط الزر مرة أخرى."}
        </p>
      )}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {error && (
        <div className="grid gap-2 rounded-xl border border-destructive/30 bg-destructive-soft/50 p-3.5 text-sm">
          <p className="font-medium text-destructive">{ERROR_AR[error.reason]}</p>
          <div dir="ltr">
            <QuranLabStatus reason={error.reason} />
          </div>
          {error.reason === "inference" && (
            <p
              className="break-words rounded-md border border-border bg-muted px-3 py-2 font-mono text-xs text-muted-foreground"
              dir="ltr"
            >
              {error.detail}
            </p>
          )}
        </div>
      )}
      {phase !== "idle" && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/95 px-3 pt-3 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur supports-[backdrop-filter]:bg-background/85"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <div className="mx-auto flex max-w-3xl items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={restart}
              disabled={busy}
              className="min-w-0 flex-1 sm:flex-none"
            >
              <RotateCcw /> إعادة البدء
            </Button>
            <Button
              type="button"
              variant={allRevealed ? "gold" : "hero"}
              onClick={finish}
              className={cn("min-w-0 flex-1 sm:flex-none", allRevealed && "shadow-elevated")}
            >
              <Square /> إنهاء الجولة
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={revealNext}
              disabled={!canReveal}
              className="min-w-0 flex-1 sm:flex-none"
            >
              <Lightbulb />{" "}
              {maxReveals === 0
                ? ar.levels.revealForbidden
                : !revealAllowed
                  ? ar.levels.revealUsed
                  : maxReveals === 1
                    ? ar.levels.revealOnce
                    : ar.levels.revealNext}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
