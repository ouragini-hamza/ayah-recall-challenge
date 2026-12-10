import type { TajweedModel, TajweedSession } from "@quran-lab/tajweedformer";
import { Download, Lightbulb, Loader2, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { AssessmentResult } from "@/lib/assessment/adapter";
import { mapAlignedCorrections, type AlignedAyahEvidence } from "@/lib/assessment/corrections";
import { headSetFrom, judgeFinal } from "@/lib/assessment/final-judge";
import { applyHints, nextHintWord, type HintedWord } from "@/lib/assessment/hints";
import { quranLab } from "@/lib/assessment/quranlab";
import { HeadAccumulator, judgeLive, type LiveJudgement } from "@/lib/assessment/live-judge";
import { downloadJson, LiveTrace } from "@/lib/assessment/live-trace";
import type { ExpectedAyahUnits, UnitRun, WordRef } from "@/lib/assessment/unit-diff";
import type { WordScore } from "@/lib/assessment/word-readout";
import { beepState, playBeep, primeBeep } from "@/lib/audio/beep";
import type { Ayah } from "@/lib/quran/types";
import { LivePassage } from "./live-passage";

interface LiveRoundProps {
  ayahs: Ayah[];
  promptWords: number;
  onDone: (assessment: AssessmentResult, recordingMs: number) => void;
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

const describe = (error: unknown) => {
  if (error instanceof Error) {
    const code = "code" in error ? ` [${String((error as { code?: unknown }).code)}]` : "";
    return `${error.name}${code}: ${error.message}`.slice(0, 300);
  }
  return String(error).slice(0, 300);
};

/** Live correction: words appear as they are recited, each marked as soon as its sounds are confirmed. */
export function LiveRound({ ayahs, promptWords, onDone }: LiveRoundProps) {
  const [phase, setPhase] = useState<"idle" | "starting" | "listening" | "finishing">("idle");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState<LiveView | null>(null);
  const [hints, setHints] = useState<HintedWord[]>([]);
  const [sound, setSound] = useState<string | null>(null);
  const state = useRef({
    session: null as TajweedSession | null,
    model: null as TajweedModel | null,
    vocab: [] as (string | null)[],
    reference: [] as ExpectedAyahUnits[],
    lastTokens: [] as Heard[],
    startedAt: 0,
    closed: false,
    finishing: false,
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
  });

  useEffect(() => {
    const s = state.current;
    s.closed = false;
    return () => {
      s.closed = true;
      void s.session?.cancel().catch(() => undefined);
    };
  }, []);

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

  const start = async () => {
    const s = state.current;
    setError(null);
    setNote(null);
    setView(null);
    setHints([]);
    setPhase("starting");
    primeBeep();
    s.beepedFor = null;
    s.heads.reset();
    s.judged = null;
    s.judgedFor = -1;
    s.frontier = 0;
    s.scores.clear();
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
        preset: "general",
        // What the judge was given, so a take can be judged again offline exactly as it was live.
        vocab: s.vocab,
        reference: s.reference,
        userAgent: typeof navigator === "undefined" ? null : navigator.userAgent,
        startedAt: new Date().toISOString(),
      });
      const session = await model.listen({
        heads: "all",
        onEvent: (event) => {
          const { type, ...rest } = event;
          s.trace.addEvent(type, rest);
        },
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
            if (s.closed) break;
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

            // Stop only after a complete attempt at the final target word.
            // Merely touching/partially decoding that word is not enough.
            const finalAyahIndex = ayahs.length - 1;
            const finalWord = [...out.wordsMeta]
              .reverse()
              .find((word) => word.ayahIndex === finalAyahIndex);
            const finalWordCompleted =
              finalWord !== undefined &&
              out.attempts.some((attempt) =>
                attempt.some((part) =>
                  part.ayahIndex === finalAyahIndex &&
                  part.refWord === finalWord.refWord &&
                  part.complete,
                ),
              );
            if (finalWordCompleted && !s.finishing) {
              s.trace.addEvent("autoFinish", {
                reason: "selected_passage_completed",
                ayah: ayahs[finalAyahIndex]?.key,
                word: finalWord.text,
              });
              void finish();
              break;
            }
          }
          if (!s.closed && !s.finishing)
            setNote("توقّف الاستماع. اضغط «إنهاء الجولة» لعرض النتيجة.");
        } catch (e) {
          console.error("[live] chunks failed", e);
          if (!s.closed && !s.finishing) setNote(`توقّف الاستماع: ${describe(e)}`);
        }
      })();
    } catch (e) {
      console.error("[live] start failed", e);
      setError(describe(e));
      setPhase("idle");
    }
  };

  const finish = async () => {
    const s = state.current;
    const session = s.session;
    if (!session || s.finishing) return;
    s.finishing = true;
    s.trace.addEvent("finishPressed");
    setPhase("finishing");
    try {
      let tokens = s.lastTokens;
      let headSet: ReturnType<typeof headSetFrom> = null;
      try {
        const heads = await session.finish();
        const decoded = heads.decoded();
        if (decoded) tokens = decoded.tokens.map((t) => ({ id: t.id, confidence: t.confidence }));
        headSet = headSetFrom((name) => heads.get(name));
        s.trace.addEvent("finalHeads", {
          names: heads.names,
          heads: heads.names.flatMap((name) => {
            const head = heads.get(name);
            return head ? [{ name, frameMs: head.frameMs, frames: head.frames, classes: head.classes }] : [];
          }),
        });
        // The SDK can count the selected range without trying to rediscover it.
        // Its report API accepts one surah at a time; do not guess across surah boundaries.
        const firstAyah = ayahs[0];
        const lastAyah = ayahs[ayahs.length - 1];
        if (firstAyah && lastAyah && ayahs.every((ayah) => ayah.surahNumber === firstAyah.surahNumber)) {
          session.reportRecited(firstAyah.surahNumber, firstAyah.ayahNumber, lastAyah.ayahNumber);
        }
      } catch (e) {
        console.error("[live] finish failed, using what was heard", e);
      }
      s.session = null;
      const model = s.model;
      const calibration = model?.calibration
        ? model.calibration.context(model.defaultContext)
        : null;
      const judged = judgeFinal(ayahs, runFor(tokens), promptWords, headSet, calibration);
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
        },
        Date.now() - s.startedAt,
      );
    } catch (e) {
      console.error("[live] judging failed", e);
      s.finishing = false;
      setError(describe(e));
      setPhase("listening");
    }
  };

  const testSound = () => {
    primeBeep();
    playBeep();
    setTimeout(() => setSound(beepState()), 400);
  };
  const revealNext = () => {
    const next = nextHintWord(ayahs, view?.revealedUntil ?? [], promptWords, hints);
    if (!next) return;
    const all = [...hints, next];
    state.current.hints = all;
    setHints(all);
  };
  const canReveal =
    phase === "listening" &&
    nextHintWord(ayahs, view?.revealedUntil ?? [], promptWords, hints) !== null;
  const busy = phase === "starting" || phase === "finishing";
  return (
    <section
      lang="ar"
      dir="rtl"
      className="grid gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" role="status">
          {phase === "idle" &&
            "اضغط «ابدأ الاستماع» ثم اقرأ بعد المقطع الظاهر. تظهر الكلمات لتوضيح تقدّم القراءة."}
          {phase === "starting" && "جارٍ تجهيز الموديل… في أول مرة يتم تنزيله."}
          {phase === "listening" && (
            <span className="inline-flex items-center gap-2 text-foreground">
              <span
                className="size-2.5 animate-pulse rounded-full bg-destructive"
                aria-hidden="true"
              />
              أستمع إليك… تابع القراءة
            </span>
          )}
          {phase === "finishing" && "جارٍ إنهاء الجولة…"}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={testSound}>
            تجربة صوت التنبيه
          </Button>
          {phase === "listening" && (
            <Button
              type="button"
              variant="outline"
              onClick={() => downloadJson(`live-take-${Date.now()}.json`, state.current.trace)}
            >
              <Download /> تنزيل بيانات الجولة (JSON بلا صوت)
            </Button>
          )}
          {phase === "listening" && (
            <Button type="button" variant="outline" onClick={revealNext} disabled={!canReveal}>
              <Lightbulb /> كشف الكلمة التالية
            </Button>
          )}
          {phase === "listening" ? (
            <Button type="button" variant="hero" onClick={finish}>
              <Square /> إنهاء الجولة
            </Button>
          ) : (
            <Button type="button" variant="hero" onClick={start} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Mic />}
              {error ? "حاول مرة أخرى" : "ابدأ الاستماع"}
            </Button>
          )}
        </div>
      </div>
      {view && (
        <>
          <LivePassage
            ayahs={ayahs}
            revealedUntil={view.revealedUntil}
            evidence={view.evidence}
            blocked={view.blocked}
            rereading={view.rereading}
            hinted={hints}
          />
          <p className="text-xs text-muted-foreground">
            سُمع {view.heard} صوتًا، تأكّد منها {view.confirmed}. تظهر الكلمة الصحيحة بعد التأكد من
            نطقها. الكلمة التي تنطقها خطأ لا تظهر: يبقى مكانها فارغًا بخط أحمر مع تنبيه صوتي، ولا
            تستطيع المواصلة إلا بقراءة الكلمة التي بعدها صحيحة، فتظهر عندها حمراء. مرّر المؤشر على
            الكلمة الحمراء لرؤية الصواب وما سُمع منك. الكلمات التي كشفتَها بالمساعدة عليها خط ذهبي
            متقطع. الكلمات التي تعيد قراءتها من الخلف تظهر بلون بني فاتح ولا يعاد الحكم عليها.
          </p>
          <p className="text-xs text-muted-foreground">
            طريقة الحكم الآن:{" "}
            "عرض تقدّم القراءة فقط؛ لم تُفعّل بعد أحكام الأخطاء الآلية غير المتحقّق منها."
          </p>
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
        <p
          className="break-words rounded-md border border-border bg-muted px-3 py-2 font-mono text-xs"
          dir="ltr"
        >
          {error}
        </p>
      )}
    </section>
  );
}
