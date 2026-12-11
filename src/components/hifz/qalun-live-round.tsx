import type { TajweedDecoded, TajweedModel, TajweedSession } from "@quran-lab/tajweedformer";
import { Loader2, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { AssessmentResult, WordMistake } from "@/lib/assessment/adapter";
import { judgeQalunLiveText } from "@/lib/assessment/qalun-live-judge";
import { quranLab } from "@/lib/assessment/quranlab";
import type { RawObservation } from "@/lib/assessment/quranlab-inference";
import type { Ayah } from "@/lib/quran/types";

interface QalunLiveRoundProps {
  ayahs: Ayah[];
  promptWords: number;
  onDone: (assessment: AssessmentResult, recordingMs: number) => void;
}

type Phase = "idle" | "starting" | "listening" | "finishing";

function describe(error: unknown) {
  if (error instanceof Error) {
    const code = "code" in error ? ` [${String((error as { code?: unknown }).code)}]` : "";
    return `${error.name}${code}: ${error.message}`.slice(0, 300);
  }
  return String(error).slice(0, 300);
}

/**
 * Qalun uses the live V4 microphone stream and a conservative word-text candidate list.
 * The published expected-unit reference and calibration are Hafs-only, so candidates
 * remain review prompts; never compare a Qalun take with Hafs units.
 */
export function QalunLiveRound({ ayahs, promptWords, onDone }: QalunLiveRoundProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [heardText, setHeardText] = useState("");
  const [candidates, setCandidates] = useState<WordMistake[]>([]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const sessionRef = useRef<TajweedSession | null>(null);
  const modelRef = useRef<TajweedModel | null>(null);
  const latestRef = useRef<TajweedDecoded | null>(null);
  const startedAtRef = useRef(0);
  const closedRef = useRef(false);
  const finishingRef = useRef(false);

  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
      void sessionRef.current?.cancel().catch(() => undefined);
      sessionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (phase !== "listening") return;
    const timer = window.setInterval(() => setElapsedMs(Date.now() - startedAtRef.current), 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  const start = async () => {
    setError(null);
    setHeardText("");
    setCandidates([]);
    setElapsedMs(0);
    latestRef.current = null;
    finishingRef.current = false;
    setPhase("starting");
    try {
      const model = await quranLab.load();
      await quranLab.disableSharing();
      const session = await model.listen({ heads: "all" });
      if (closedRef.current) {
        await session.cancel().catch(() => undefined);
        return;
      }
      modelRef.current = model;
      sessionRef.current = session;
      startedAtRef.current = Date.now();
      setPhase("listening");

      void (async () => {
        try {
          for await (const chunk of session.chunks) {
            if (closedRef.current || finishingRef.current) break;
            latestRef.current = chunk.decoded;
            setHeardText(chunk.decoded.text);
            setCandidates(judgeQalunLiveText(ayahs, chunk.decoded.text, promptWords));
          }
        } catch (cause) {
          if (!closedRef.current && !finishingRef.current) setError(describe(cause));
        }
      })();
    } catch (cause) {
      if (!closedRef.current) {
        setError(describe(cause));
        setPhase("idle");
      }
    }
  };

  const finish = async () => {
    const session = sessionRef.current;
    const model = modelRef.current;
    if (!session || !model || finishingRef.current) return;
    finishingRef.current = true;
    setPhase("finishing");
    try {
      const heads = await session.finish();
      const decoded = heads.decoded() ?? latestRef.current;
      if (!decoded) throw new Error("لم تصل أي نتيجة من النموذج. حاول مرة أخرى.");
      const round = (value: number) => Math.round(value * 1000) / 1000;
      const fullHeads: RawObservation["capture"]["heads"] = {};
      for (const name of heads.names) {
        const head = heads.get(name);
        if (head && name !== "id_log_probs") {
          fullHeads[name] = {
            frameMs: head.frameMs,
            frames: head.frames,
            classes: head.classes,
            values: Array.from(head.values, round),
          };
        }
      }
      const observation: RawObservation = {
        text: decoded.text,
        tokens: decoded.tokens.map((token) => ({ ...token })),
        settled: decoded.settled,
        isFinal: decoded.isFinal,
        heads: heads.names.flatMap((name) => {
          const head = heads.get(name);
          return head
            ? [{
                name,
                frameMs: head.frameMs,
                frames: head.frames,
                classes: head.classes,
                sample: Array.from(head.values.slice(0, 8)),
              }]
            : [];
        }),
        modelVersion: model.version,
        referenceAvailable: false,
        capture: {
          vocab: Array.from({ length: model.tokens.count }, (_, id) => model.tokens.name(id)),
          blankId: model.tokens.blank,
          wordBarId: model.tokens.wordBar,
          words: decoded.words.map((word) => ({
            index: word.index,
            text: word.text,
            tokenIds: word.tokens.map((token) => token.id),
            confidence: word.confidence,
          })),
          frames: decoded.frames.map((frame) => [
            frame.top1,
            round(frame.top1LogProb),
            round(frame.margin),
          ]),
          reference: null,
          referenceError: "Qalun-specific expected units are not published by Quran Lab; Hafs reference was not used.",
          referenceDetails: null,
          referenceDetailsError: "Qalun-specific Tajweed reference and calibration are not available.",
          referenceNames: [],
          heads: fullHeads,
        },
        // Quran Lab calibration is Hafs-specific; do not present it as a Qalun calibration.
        calibration: null,
      };
      sessionRef.current = null;
      onDone(
        { status: "observed", providerId: "tajweedformer-v4", observation },
        Date.now() - startedAtRef.current,
      );
    } catch (cause) {
      finishingRef.current = false;
      setError(describe(cause));
      setPhase("listening");
    } finally {
      if (finishingRef.current) sessionRef.current = null;
    }
  };

  return (
    <section lang="ar" dir="rtl" className="grid gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" role="status">
          {phase === "idle" && "اضغط «ابدأ الاستماع» ثم ابدأ تلاوة قالون. سيظهر ما يسمعه النموذج أثناء القراءة."}
          {phase === "starting" && "جارٍ تجهيز النموذج وفتح الميكروفون…"}
          {phase === "listening" && (
            <span className="inline-flex items-center gap-2 text-foreground">
              <span className="size-2.5 animate-pulse rounded-full bg-destructive" aria-hidden="true" />
              أستمع إليك الآن… تابع التلاوة
            </span>
          )}
          {phase === "finishing" && "جارٍ إنهاء الاختبار…"}
        </p>
        {phase === "listening" ? (
          <Button type="button" variant="hero" onClick={finish}>
            <Square /> إنهاء الاختبار
          </Button>
        ) : (
          <Button type="button" variant="hero" onClick={start} disabled={phase === "starting" || phase === "finishing"}>
            {phase === "starting" || phase === "finishing" ? <Loader2 className="animate-spin" /> : <Mic />}
            {error ? "حاول مرة أخرى" : "ابدأ الاستماع"}
          </Button>
        )}
      </div>

      {phase === "listening" && (
        <p className="text-sm tabular-nums text-muted-foreground">مدة القراءة: {Math.floor(elapsedMs / 60000)}:{String(Math.floor(elapsedMs / 1000) % 60).padStart(2, "0")}</p>
      )}

      <div className="rounded-xl border border-border bg-muted/40 p-3">
        <p className="mb-2 text-xs font-semibold text-muted-foreground">ما يسمعه النموذج مباشرة</p>
        <p lang="ar" dir="rtl" className="min-h-12 font-arabic text-lg leading-loose text-foreground">
          {heardText || "ستظهر الأصوات هنا أثناء التلاوة…"}
        </p>
      </div>

      {candidates.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
          <p className="mb-2 text-xs font-semibold text-foreground">ملاحظات محتملة أثناء القراءة</p>
          <ul className="grid gap-2 text-sm">
            {candidates.map((item, index) => (
              <li key={`${item.ayahKey}:${item.wordIndex}:${item.kind}:${index}`} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-arabic font-semibold">{item.expected}</span>
                <span className="text-muted-foreground">
                  {item.kind === "missed" ? "لم يتعرّف النموذج عليها" : item.kind === "substituted" ? "سمع بدلًا منها:" : item.kind === "repeated" ? "تكرار محتمل:" : "كلمة زائدة محتملة:"}
                </span>
                {item.heard && <span className="font-arabic text-amber-700 dark:text-amber-300">{item.heard}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-6 text-muted-foreground">
        هذه مؤشرات نصية أولية من الكلمات التي فكّها النموذج، وليست أحكامًا مؤكدة على التلاوة أو التجويد. قد يخطئ النموذج في التعرّف على بعض أوجه قالون؛ لذلك لا نلوّن الكلمات بالأحمر قبل اعتماد مرجع قالون الصوتي ومعايرته.
      </p>
      {error && <p role="alert" className="break-words rounded-xl bg-destructive-soft p-3 text-sm text-destructive" dir="ltr">{error}</p>}
      <p className="text-xs text-muted-foreground">الصوت يُحلّل محليًا على جهازك، ومشاركة التسجيلات معطّلة.</p>
    </section>
  );
}
