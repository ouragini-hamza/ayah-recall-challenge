import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import type { AssessmentResult } from "@/lib/assessment/adapter";
import { recitedPassages } from "@/lib/exam/coverage";
import { selectAlternativeStartIndex, selectPassages, selectSmartPassages } from "@/lib/exam/selection";
import type { Ayah } from "@/lib/quran/types";
import type { RoundReview } from "@/lib/review/review";
import { isDue, mistakePassages, weakSpots } from "@/lib/review/weak-spots";
import { loadHistory, saveSessionToHistory } from "./history";
import type { ExamSession, ExamSettings, RoundRecord, SelfAssessment } from "./types";

interface SessionContextValue {
  session: ExamSession | null;
  canRerollPosition: boolean;
  startSession: (settings: ExamSettings, rangeAyahs: Ayah[], rangeLabel: string) => ExamSession | null;
  restartSession: () => ExamSession | null;
  rerollCurrentPosition: () => void;
  submitRound: (
    index: number,
    data: { recordingMs: number; hadRecording: boolean; assessment: AssessmentResult },
  ) => void;
  markHintUsed: (index: number) => void;
  rateRound: (index: number, value: SelfAssessment) => void;
  reviewRound: (index: number, review: RoundReview) => void;
  advance: () => void;
  completeSession: () => void;
  clearSession: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `s-${Date.now()}-${Math.round(Math.random() * 1e9)}`;
}

/** Null when "my mistakes only" is asked and there is nothing left to practise in the range. */
function buildSession(settings: ExamSettings, rangeAyahs: Ayah[], rangeLabel: string): ExamSession | null {
  const history = loadHistory();
  const spots = weakSpots(history);
  const { ayahsPerRound, rounds: wanted } = settings;
  // "Avoid repeats" also looks at past tests: passages the learner has already recited are chosen less, and the
  // rounds of this test are spread out and do not overlap. Ayahs with confirmed mistakes come back more often.
  const weakKeys = new Set(spots.filter((s) => isDue(s, Date.now())).map((s) => s.ayah.key));
  const passages = settings.mistakesOnly
    ? mistakePassages(rangeAyahs, spots, { ayahsPerRound, rounds: wanted })
    : settings.avoidRepeats
      ? selectSmartPassages(rangeAyahs, {
          ayahsPerRound,
          rounds: wanted,
          history: recitedPassages(history),
          weakKeys,
        })
      : selectPassages(rangeAyahs, { ayahsPerRound, rounds: wanted, avoidRepeats: false });
  if (passages.length === 0) return null;
  const now = Date.now();
  const rounds: RoundRecord[] = passages.map((ayahs, index) => ({
    index,
    ayahs,
    startedAt: index === 0 ? now : null,
    finishedAt: null,
    recordingMs: 0,
    hadRecording: false,
    hintUsed: false,
    assessment: null,
    selfAssessment: null,
  }));
  return {
    id: newId(),
    version: 1,
    // There may be fewer weak places than the rounds asked for.
    settings: settings.mistakesOnly ? { ...settings, rounds: passages.length } : settings,
    rangeLabel,
    startedAt: now,
    finishedAt: null,
    currentIndex: 0,
    status: "in_progress",
    rounds,
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<ExamSession | null>(null);
  const [rangeCache, setRangeCache] = useState<{ ayahs: Ayah[]; label: string } | null>(null);

  const updateRound = useCallback((index: number, patch: Partial<RoundRecord>) => {
    setSession((s) =>
      s ? { ...s, rounds: s.rounds.map((r) => (r.index === index ? { ...r, ...patch } : r)) } : s,
    );
  }, []);

  const startSession = useCallback<SessionContextValue["startSession"]>(
    (settings, rangeAyahs, rangeLabel) => {
      const next = buildSession(settings, rangeAyahs, rangeLabel);
      if (!next) return null;
      setRangeCache({ ayahs: rangeAyahs, label: rangeLabel });
      setSession(next);
      return next;
    },
    [],
  );

  const restartSession = useCallback(() => {
    if (!session || !rangeCache) return null;
    const next = buildSession(session.settings, rangeCache.ayahs, rangeCache.label);
    if (next) setSession(next);
    return next;
  }, [rangeCache, session]);

  const rerollCurrentPosition = useCallback(() => {
    if (!rangeCache) return;
    setSession((s) => {
      if (!s) return s;
      const current = s.rounds[s.currentIndex];
      const currentAyah = current?.ayahs[0];
      if (!current || !currentAyah || current.finishedAt !== null) return s;

      const currentStartIndex = rangeCache.ayahs.findIndex((ayah) => ayah.key === currentAyah.key);
      if (currentStartIndex < 0) return s;
      const otherStartIndices = s.rounds
        .filter((round) => round.index !== current.index)
        .map((round) => rangeCache.ayahs.findIndex((ayah) => ayah.key === round.ayahs[0]?.key))
        .filter((index) => index >= 0);
      const nextStartIndex = selectAlternativeStartIndex({
        rangeLength: rangeCache.ayahs.length,
        ayahsPerRound: s.settings.ayahsPerRound,
        currentStartIndex,
        otherStartIndices,
        avoidRepeats: s.settings.avoidRepeats,
      });
      if (nextStartIndex === null) return s;

      const ayahs = rangeCache.ayahs.slice(
        nextStartIndex,
        nextStartIndex + s.settings.ayahsPerRound,
      );
      return {
        ...s,
        rounds: s.rounds.map((round) =>
          round.index === current.index
            ? {
                ...round,
                ayahs,
                finishedAt: null,
                recordingMs: 0,
                hadRecording: false,
                hintUsed: false,
                assessment: null,
                selfAssessment: null,
                review: null,
              }
            : round,
        ),
      };
    });
  }, [rangeCache]);

  const submitRound = useCallback<SessionContextValue["submitRound"]>(
    (index, data) => updateRound(index, { ...data, finishedAt: Date.now() }),
    [updateRound],
  );

  const markHintUsed = useCallback((index: number) => updateRound(index, { hintUsed: true }), [updateRound]);

  const rateRound = useCallback(
    (index: number, value: SelfAssessment) => updateRound(index, { selfAssessment: value }),
    [updateRound],
  );

  const reviewRound = useCallback(
    (index: number, review: RoundReview) => updateRound(index, { review }),
    [updateRound],
  );

  const advance = useCallback(() => {
    setSession((s) => {
      if (!s) return s;
      const nextIndex = Math.min(s.currentIndex + 1, s.rounds.length - 1);
      return {
        ...s,
        currentIndex: nextIndex,
        rounds: s.rounds.map((r) =>
          r.index === nextIndex && r.startedAt === null ? { ...r, startedAt: Date.now() } : r,
        ),
      };
    });
  }, []);

  const completeSession = useCallback(() => {
    setSession((s) => {
      if (!s) return s;
      // Only rounds that were actually submitted count toward the report.
      const done: ExamSession = {
        ...s,
        status: "completed",
        finishedAt: Date.now(),
        rounds: s.rounds.filter((r) => r.finishedAt !== null),
      };
      saveSessionToHistory(done);
      return done;
    });
  }, []);

  const clearSession = useCallback(() => setSession(null), []);

  const canRerollPosition = Boolean(
    session &&
      rangeCache &&
      !session.settings.mistakesOnly &&
      session.rounds[session.currentIndex]?.finishedAt === null &&
      rangeCache.ayahs.length > session.settings.ayahsPerRound,
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      canRerollPosition,
      startSession,
      restartSession,
      rerollCurrentPosition,
      submitRound,
      markHintUsed,
      rateRound,
      reviewRound,
      advance,
      completeSession,
      clearSession,
    }),
    [
      session,
      canRerollPosition,
      startSession,
      restartSession,
      rerollCurrentPosition,
      submitRound,
      markHintUsed,
      rateRound,
      reviewRound,
      advance,
      completeSession,
      clearSession,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
