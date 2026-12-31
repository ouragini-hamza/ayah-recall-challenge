import type { TajweedEvent, TajweedModel, TajweedSession } from "@quran-lab/tajweedformer";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Lightbulb,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  RotateCcw,
  Square,
  Volume2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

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
import { StarMark } from "./star-mark";

type LivePhase = "idle" | "starting" | "listening" | "finishing";

interface LiveRoundProps {
  ayahs: Ayah[];
  promptWords: number;
  /** How many words may be revealed in this round (the level's rule). */
  maxReveals?: number;
  roundLabel?: string;
  /** Wide Mushaf prompt rendered beside the idle start card before listening begins. */
  idlePrompt?: ReactNode;
  /** Live-correction toggle rendered above the idle start card before listening begins. */
  idleToggle?: ReactNode;
  /** Optional prompt reminder rendered inside the side control rail during active recitation. */
  promptCard?: ReactNode;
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

function ProgressRing({ pct }: { pct: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;
  return (
    <div className="relative flex size-12 shrink-0 items-center justify-center" aria-hidden="true">
      <svg viewBox="0 0 48 48" className="-rotate-90 size-12">
        <circle cx="24" cy="24" r={r} fill="none" stroke="currentColor" strokeWidth="4" className="text-primary/15" />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className="text-gold transition-all duration-300"
        />
      </svg>
      <span className="absolute font-sans text-[11px] font-bold tabular-nums text-heading">{pct}%</span>
    </div>
  );
}

/** Live correction: wide Mushaf reading stage + side telemetry/command rail on desktop, clean 3-zone stack on mobile. */
export function LiveRound({
  ayahs,
  promptWords,
  maxReveals = Infinity,
  roundLabel,
  idlePrompt,
  idleToggle,
  promptCard,
  onStart,
  onStartFailed,
  onDone,
}: LiveRoundProps) {
  const labState = useSyncExternalStore(quranLab.subscribe, quranLab.snapshot, () => serverState);
  const [phase, setPhase] = useState<LivePhase>("idle");
  const [focused, setFocused] = useState(false);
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
  const studioRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setPreset(readStoredPreset());
  }, []);

  useEffect(() => {
    if (!focused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFocused(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focused]);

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
    window.requestAnimationFrame(() => {
      studioRef.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    });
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
      setFocused(false);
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
      setFocused(false);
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

  /* Pre-start setup card: sits cleanly in the right rail beside the Mushaf prompt */
  if (phase === "idle") {
    return (
      <div className="grid gap-6 lg:grid-cols-[1fr_22.5rem] lg:items-start">
        {idlePrompt}
        <aside className="grid gap-4 lg:sticky lg:top-24">
          {idleToggle}
          <section lang="ar" dir="rtl" className="atelier-card grid gap-4 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-heading">التصحيح المباشر بالصوت</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground" role="status">
                  اضغط «ابدأ الاستماع» ثم اقرأ بعد المقطع الظاهر. تظهر كل كلمة فور نطقها.
                </p>
              </div>
              {labState.status === "ready" && (
                <span
                  className="shrink-0 rounded-full border border-gold/30 bg-gold-soft/75 px-2.5 py-0.5 text-[10px] font-medium text-gold-foreground"
                  dir="ltr"
                >
                  TajweedFormer {labState.version}
                </span>
              )}
            </div>

            <div className="grid gap-2 rounded-2xl border border-border/80 bg-muted/35 p-3.5 text-xs">
              <span className="font-semibold text-heading">حساسية التقييم:</span>
              <div
                className="grid grid-cols-3 rounded-xl border border-border bg-background/70 p-1 shadow-inner"
                role="group"
                aria-label="حساسية التقييم"
              >
                {PRESET_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => selectPreset(opt.value)}
                    className={cn(
                      "cursor-pointer rounded-lg px-2 py-1.5 text-xs font-semibold transition-all",
                      preset === opt.value
                        ? "bg-primary text-primary-foreground shadow-soft"
                        : "text-muted-foreground hover:text-heading",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-muted-foreground">
                {PRESET_OPTIONS.find((o) => o.value === preset)?.hint}
              </span>
            </div>

            <div className="grid gap-2">
              <Button type="button" variant="hero" size="xl" className="w-full" onClick={() => void start()} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Mic />}
                {error ? "حاول مرة أخرى" : "ابدأ الاستماع"}
              </Button>
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={testSound}>
                <Volume2 /> تجربة التنبيه
              </Button>
            </div>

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
              <div className="grid gap-2 rounded-2xl border border-destructive/30 bg-destructive-soft/50 p-3.5 text-sm">
                <p className="font-semibold text-destructive">{ERROR_AR[error.reason]}</p>
                <div dir="ltr">
                  <QuranLabStatus reason={error.reason} />
                </div>
                {error.reason === "inference" && (
                  <p
                    className="break-words rounded-xl border border-border bg-muted px-3 py-2 font-mono text-xs text-muted-foreground"
                    dir="ltr"
                  >
                    {error.detail}
                  </p>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
    );
  }

  /* Active 2-column widescreen studio (wide Mushaf stage on left, telemetry + command rail on right) */
  return (
    <>
      {focused && (
        <div
          className="fixed inset-0 z-40 bg-background/85 backdrop-blur-md"
          aria-hidden="true"
          onClick={() => setFocused(false)}
        />
      )}

      <section
        ref={studioRef}
        dir="ltr"
        className={cn(
          "grid grid-cols-1 gap-3 lg:grid-cols-[1fr_21.5rem] lg:grid-rows-[auto_1fr] lg:items-stretch lg:gap-5",
          focused && "fixed inset-2 z-50 rounded-3xl bg-background/95 p-3 shadow-elevated ring-1 ring-gold/40 sm:inset-5 sm:p-5",
        )}
      >
        {/* RIGHT TOP RAIL (Mobile top HUD): Acoustic equalizer, timer, circular progress ring, focus toggle */}
        <div
          lang="ar"
          dir="rtl"
          className="atelier-card order-1 flex flex-col gap-3 border-gold/25 p-4 lg:col-start-2 lg:row-start-1"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {totalRecitableWords > 0 ? (
                <ProgressRing pct={progressPct} />
              ) : (
                <span className="flex size-10 items-center justify-center rounded-xl border border-gold/30 bg-gold-soft/75 text-gold">
                  <StarMark className="size-5" />
                </span>
              )}
              <div>
                <p className="text-xs font-semibold text-heading" role="status">
                  {phase === "starting" && (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                      {labState.status === "loading" && labState.cached === false
                        ? "جارٍ تنزيل الموديل (~57 MB)…"
                        : "جارٍ تجهيز الموديل والميكروفون…"}
                    </span>
                  )}
                  {phase === "listening" && (
                    <span className="inline-flex items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex h-4 items-end gap-0.5 rounded-md border px-1 py-0.5",
                          speechActive
                            ? "border-success/35 bg-success-soft text-success"
                            : "border-recording/30 bg-destructive-soft/60 text-recording",
                        )}
                        aria-hidden="true"
                      >
                        <span className={cn("w-0.5 rounded-full bg-current", speechActive ? "h-full animate-eq" : "h-1 opacity-70")} />
                        <span className={cn("w-0.5 rounded-full bg-current", speechActive ? "h-full animate-eq [animation-delay:180ms]" : "h-2 opacity-70")} />
                        <span className={cn("w-0.5 rounded-full bg-current", speechActive ? "h-full animate-eq [animation-delay:340ms]" : "h-1 opacity-70")} />
                      </span>
                      {speechActive ? "يُسمع صوتك الآن…" : "في انتظار القراءة…"}
                    </span>
                  )}
                  {phase === "finishing" && (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                      جارٍ إعداد المراجعة…
                    </span>
                  )}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  {phase === "listening" && (
                    <span className="rounded-full border border-gold/30 bg-gold-soft/70 px-2 py-0.5 font-sans font-bold tabular-nums text-gold-foreground">
                      {formatDuration(elapsedMs)}
                    </span>
                  )}
                  {roundLabel && <span className="font-sans">{roundLabel}</span>}
                </div>
              </div>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 shrink-0 rounded-lg border border-border/70 text-muted-foreground hover:text-heading"
              onClick={() => setFocused((f) => !f)}
              aria-label={focused ? "إنهاء وضع التركيز" : "وضع التركيز"}
              title={focused ? "إنهاء وضع التركيز" : "وضع التركيز"}
            >
              {focused ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </Button>
          </div>
        </div>

        {/* LEFT MAIN STAGE: Wide Illuminated Mushaf Reading Canvas with pinned top progress ribbon */}
        <div
          lang="ar"
          dir="rtl"
          className={cn(
            "mushaf-page order-2 flex flex-col overflow-hidden lg:col-start-1 lg:row-start-1 lg:row-span-2",
            focused ? "h-[52dvh] min-h-[16rem] lg:h-full" : "h-[54dvh] min-h-[19rem] lg:h-[min(78dvh,46rem)]",
          )}
        >
          {/* Pinned top progress & status ribbon directly above the Quran text */}
          <div className="shrink-0 border-b border-gold/25 bg-mushaf/95 px-5 py-3 backdrop-blur-sm sm:px-8">
            {view && totalRecitableWords > 0 ? (
              <div className="grid gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 font-semibold text-heading">
                    <span>
                      التقدّم: {revealedCount} من {totalRecitableWords} كلمة
                    </span>
                    <span className="rounded-full bg-primary/12 px-2 py-0.5 font-sans text-[11px] font-bold tabular-nums text-primary">
                      {progressPct}%
                    </span>
                  </span>
                  <span className="text-muted-foreground">
                    {view.method === "readout"
                      ? `مقياس Quran Lab (${PRESET_OPTIONS.find((o) => o.value === state.current.preset)?.label ?? "عادي"})`
                      : "مقارنة الحروف (احتياطية)"}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-primary/15" aria-hidden="true">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-primary via-primary to-gold transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>المصحف المباشر</span>
                <span>{totalRecitableWords} كلمة مستهدفة</span>
              </div>
            )}

            {view && view.blocked.length > 0 && (
              <div
                role="status"
                className="mt-2.5 flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive-soft px-3.5 py-2 text-xs font-medium text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                توقفت المتابعة عند كلمة فيها خطأ — أعد قراءتها أو انتقل للكلمة التالية
                {revealAllowed ? "، أو استخدم «كشف الكلمة»." : "."}
              </div>
            )}

            {allRevealed && (
              <div
                role="status"
                className="mt-2.5 flex items-center gap-2 rounded-xl border border-success/35 bg-success-soft px-3.5 py-2 text-xs font-medium text-success"
              >
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                أحسنت! أتممت قراءة المقطع بالكامل — اضغط «إنهاء الجولة» للمراجعة وحفظ التقييم.
              </div>
            )}
          </div>

          {/* Wide Auto-Centering Mushaf Viewport */}
          <div
            data-mushaf-scroll
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-10 sm:px-10 lg:px-14 lg:py-12"
          >
            {view ? (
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
            ) : (
              <div className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
                <Loader2 className="size-8 animate-spin text-gold" aria-hidden="true" />
                <p>
                  {labState.status === "loading" && labState.cached === false
                    ? "جارٍ تنزيل الموديل المحلي لأول مرة (~57 MB)…"
                    : "جارٍ تجهيز المصحف والميكروفون…"}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT BOTTOM RAIL (Mobile bottom dock): Starting prompt, primary actions, legend & telemetry */}
        <div
          lang="ar"
          dir="rtl"
          className="atelier-card order-3 flex flex-col justify-between gap-4 p-4 sm:p-5 lg:col-start-2 lg:row-start-2"
        >
          {promptCard && <div dir="ltr">{promptCard}</div>}

          <div className="grid gap-2.5">
            <Button
              type="button"
              variant={allRevealed ? "gold" : "hero"}
              size="lg"
              onClick={finish}
              className={cn("w-full", allRevealed && "shadow-elevated")}
            >
              <Square /> إنهاء الجولة
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={revealNext}
                disabled={!canReveal}
                className="h-10 rounded-xl"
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
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={restart}
                disabled={busy}
                className="h-10 rounded-xl"
              >
                <RotateCcw /> إعادة البدء
              </Button>
            </div>
          </div>

          {note && (
            <p className="rounded-xl border border-border/70 bg-muted/35 p-3 text-xs text-muted-foreground">
              {note}
            </p>
          )}
          {error && (
            <div className="grid gap-2 rounded-2xl border border-destructive/30 bg-destructive-soft/50 p-3 text-xs">
              <p className="font-semibold text-destructive">{ERROR_AR[error.reason]}</p>
              <div dir="ltr">
                <QuranLabStatus reason={error.reason} />
              </div>
              {error.reason === "inference" && (
                <p
                  className="break-words rounded-xl border border-border bg-muted px-2.5 py-2 font-mono text-[11px] text-muted-foreground"
                  dir="ltr"
                >
                  {error.detail}
                </p>
              )}
            </div>
          )}

          {view && (
            <div className="grid gap-3 border-t border-border/60 pt-3.5 text-[11px] text-muted-foreground">
              <ul className="grid grid-cols-2 gap-x-2 gap-y-2" aria-label="دليل الألوان">
                <li className="flex items-center gap-1.5">
                  <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
                  صحيح
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="size-2 shrink-0 rounded-full bg-destructive" aria-hidden="true" />
                  خطأ (اضغط للصواب)
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="inline-block w-3 shrink-0 border-b-2 border-dashed border-gold" aria-hidden="true" />
                  كُشفت بالمساعدة
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="size-2 shrink-0 rounded-full bg-[#a47c52]" aria-hidden="true" />
                  إعادة قراءة
                </li>
              </ul>
              <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                <span>
                  سُمع {view.heard} صوتًا · تأكّد {view.confirmed}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => downloadJson(`live-take-${Date.now()}.json`, state.current.trace)}
                >
                  <Download className="size-3" /> JSON
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
