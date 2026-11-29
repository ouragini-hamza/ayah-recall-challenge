import type { TajweedModel, TajweedSession } from "@quran-lab/tajweedformer";
import { Loader2, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { AssessmentResult } from "@/lib/assessment/adapter";
import { mapAlignedCorrections, type AlignedAyahEvidence } from "@/lib/assessment/corrections";
import { headSetFrom, judgeFinal } from "@/lib/assessment/final-judge";
import { quranLab } from "@/lib/assessment/quranlab";
import {
  unitDiffToEvidence,
  type ExpectedAyahUnits,
  type UnitRun,
} from "@/lib/assessment/unit-diff";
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
  const state = useRef({
    session: null as TajweedSession | null,
    model: null as TajweedModel | null,
    vocab: [] as (string | null)[],
    reference: [] as ExpectedAyahUnits[],
    lastTokens: [] as Heard[],
    startedAt: 0,
    closed: false,
    finishing: false,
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
    setPhase("starting");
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
      s.reference = reference;
      s.vocab = Array.from({ length: model.tokens.count }, (_, id) => model.tokens.name(id));
      s.lastTokens = [];
      s.finishing = false;
      const session = await model.listen();
      if (s.closed) {
        await session.cancel().catch(() => undefined);
        return;
      }
      s.session = session;
      s.startedAt = Date.now();
      setPhase("listening");
      void (async () => {
        try {
          for await (const chunk of session.chunks) {
            if (s.closed) break;
            const decoded = chunk.decoded;
            s.lastTokens = decoded.tokens.map((t) => ({ id: t.id, confidence: t.confidence }));
            const confirmed = s.lastTokens.slice(0, decoded.settled);
            const out = unitDiffToEvidence(ayahs, runFor(confirmed), promptWords, {
              openEnd: true,
            });
            setView({
              evidence: out.evidence,
              revealedUntil: out.revealedUntil,
              heard: s.lastTokens.length,
              confirmed: confirmed.length,
            });
          }
          if (!s.closed && !s.finishing)
            setNote("Listening stopped. Press “Finish round” to see your results.");
        } catch (e) {
          console.error("[live] chunks failed", e);
          if (!s.closed && !s.finishing) setNote(`Listening stopped: ${describe(e)}`);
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
    setPhase("finishing");
    try {
      let tokens = s.lastTokens;
      let headSet: ReturnType<typeof headSetFrom> = null;
      try {
        const heads = await session.finish();
        const decoded = heads.decoded();
        if (decoded) tokens = decoded.tokens.map((t) => ({ id: t.id, confidence: t.confidence }));
        headSet = headSetFrom((name) => heads.get(name));
      } catch (e) {
        console.error("[live] finish failed, using what was heard", e);
      }
      s.session = null;
      const model = s.model;
      const calibration = model?.calibration
        ? model.calibration.context(model.defaultContext)
        : null;
      const { evidence, mistakes, method } = judgeFinal(
        ayahs,
        runFor(tokens),
        promptWords,
        headSet,
        calibration,
      );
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

  const busy = phase === "starting" || phase === "finishing";
  return (
    <section className="grid gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" role="status">
          {phase === "idle" &&
            "Press start, then recite from the prompt. Each word appears when you have said it."}
          {phase === "starting" && "Preparing the model… the first time this downloads it."}
          {phase === "listening" && (
            <span className="inline-flex items-center gap-2 text-foreground">
              <span
                className="size-2.5 animate-pulse rounded-full bg-destructive"
                aria-hidden="true"
              />
              Listening… keep reciting
            </span>
          )}
          {phase === "finishing" && "Finishing…"}
        </p>
        {phase === "listening" ? (
          <Button type="button" variant="hero" onClick={finish}>
            <Square /> Finish round
          </Button>
        ) : (
          <Button type="button" variant="hero" onClick={start} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Mic />}
            {error ? "Try again" : "Start listening"}
          </Button>
        )}
      </div>
      {view && (
        <>
          <LivePassage ayahs={ayahs} revealedUntil={view.revealedUntil} evidence={view.evidence} />
          <p className="text-xs text-muted-foreground">
            Heard {view.heard} sounds, {view.confirmed} confirmed. Words appear once confirmed; tap
            or hover a marked word for the reason.
          </p>
        </>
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
