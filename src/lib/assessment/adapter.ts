/**
 * Recitation assessment adapter.
 *
 * Local SDK observations are not assessments. Only reliable aligned evidence
 * may enter the completed correction contract. Manual self-assessment stays available.
 */
import { buildPromptExcerpt } from "@/lib/exam/selection";
import type { Ayah } from "@/lib/quran/types";
import { mapAlignedCorrections, type PassageCorrections } from "./corrections";
import { hasQuranLabKey, QuranLabFailure, type QuranLabError } from "./quranlab";
import { inferRecording, type RawObservation } from "./quranlab-inference";
import { transcribeRecording } from "./transcriber";
import { headSetFrom, judgeFinal, type JudgeMethod, type WordScores } from "./final-judge";
import type { Preset } from "./word-readout";
import { diffToEvidence, diffTranscript } from "./word-diff";

export interface WordMistake {
  ayahKey: string;
  wordIndex: number;
  expected: string;
  heard?: string;
  kind: "missed" | "substituted" | "added" | "repeated";
}

export type AssessmentResult =
  | { status: "not_connected"; providerId: string }
  | { status: "no_recording"; providerId: string }
  | { status: "setup_needed"; providerId: string }
  | { status: "observed"; providerId: string; observation: RawObservation }
  | {
      status: "completed";
      providerId: string;
      transcript: string;
      mistakes: WordMistake[];
      /** 0..1 as reported by the provider; never computed locally. */
      accuracy?: number;
      corrections?: PassageCorrections;
      /** How the faults were found: Quran Lab's word readout, or the plain sound comparison. */
      method?: JudgeMethod;
      /** Sensitivity preset used by the word readout. */
      preset?: Preset;
      /** Readout scores and model version, only to annotate the learner's review verdicts. */
      wordScores?: WordScores;
      modelVersion?: string;
      /** Raw model output, kept only in the live session (for the optional data download). */
      observation?: RawObservation;
    }
  | { status: "error"; providerId: string; message: string; reason?: QuranLabError };

export interface AssessmentInput {
  audio: Blob | null;
  expected: Ayah[];
  signal?: AbortSignal;
  /** How many words of the first ayah were shown (they are not judged). Defaults to the usual prompt. */
  promptWords?: number;
}

export interface RecitationAssessmentProvider {
  id: string;
  label: string;
  isConfigured: boolean;
  assess(input: AssessmentInput): Promise<AssessmentResult>;
}

export const notConnectedProvider: RecitationAssessmentProvider = {
  id: "none",
  label: "No assessment provider",
  isConfigured: false,
  async assess({ audio }) {
    return audio
      ? { status: "not_connected", providerId: "none" }
      : { status: "no_recording", providerId: "none" };
  },
};

/** TajweedFormer by default; add ?provider=words to the address to use the speech-to-text word comparison. */
export function getAssessmentProvider(): RecitationAssessmentProvider {
  if (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("provider") === "words"
  )
    return wordDiffProvider;
  return tajweedFormerProvider;
}

/**
 * Quran speech-to-text, then a word-level comparison with the reference passage.
 * Finds missing, extra and wrong words. It does not judge tajweed rules.
 */
export const wordDiffProvider: RecitationAssessmentProvider = {
  id: "quran-asr-word-diff",
  label: "Quran speech-to-text word comparison",
  isConfigured: true,
  async assess({ audio, expected, signal, promptWords: shownWords }) {
    const providerId = "quran-asr-word-diff";
    if (!audio) return { status: "no_recording", providerId };
    const first = expected[0];
    if (!first) return { status: "error", providerId, message: "empty_passage" };
    try {
      const transcript = await transcribeRecording(audio, signal);
      const promptWords =
        shownWords ?? buildPromptExcerpt(first).words.split(/\s+/u).filter(Boolean).length;
      const diff = diffTranscript(expected, transcript, promptWords);
      const { evidence, mistakes } = diffToEvidence(expected, diff);
      return {
        status: "completed",
        providerId,
        transcript,
        mistakes,
        corrections: mapAlignedCorrections(expected, evidence),
      };
    } catch (error) {
      console.error("[quran-asr-word-diff] failed", error);
      const reason = error instanceof QuranLabFailure ? error.reason : "inference";
      const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      return { status: "error", providerId, message: detail.slice(0, 300), reason };
    }
  },
};

/**
 * TajweedFormer: compares the sounds heard with the expected sounds of each ayah and projects
 * the differences onto the Uthmani words. Without expected sounds it only reports observations.
 */
export const tajweedFormerProvider: RecitationAssessmentProvider = {
  id: "tajweedformer-v4",
  label: "TajweedFormer V4",
  get isConfigured() {
    return hasQuranLabKey();
  },
  async assess({ audio, expected, signal, promptWords: shownWords }) {
    const providerId = "tajweedformer-v4";
    if (!audio) return { status: "no_recording", providerId };
    if (!hasQuranLabKey()) return { status: "setup_needed", providerId };
    try {
      const observation = await inferRecording(audio, signal, expected);
      const { capture } = observation;
      const first = expected[0];
      if (!capture.reference || !first) return { status: "observed", providerId, observation };
      const promptWords =
        shownWords ?? buildPromptExcerpt(first).words.split(/\s+/u).filter(Boolean).length;
      const { evidence, mistakes, method, wordScores } = judgeFinal(
        expected,
        {
          vocab: capture.vocab,
          blankId: capture.blankId,
          wordBarId: capture.wordBarId,
          reference: capture.reference,
          heard: observation.tokens.map((token) => ({
            id: token.id,
            confidence: token.confidence,
          })),
        },
        promptWords,
        headSetFrom((name) => capture.heads[name] ?? null),
        observation.calibration?.data,
      );
      return {
        status: "completed",
        providerId,
        transcript: "",
        mistakes,
        corrections: mapAlignedCorrections(expected, evidence),
        method,
        ...(wordScores ? { wordScores } : {}),
        modelVersion: observation.modelVersion,
        observation,
      };
    } catch (error) {
      const reason = error instanceof QuranLabFailure ? error.reason : "inference";
      return { status: "error", providerId, message: reason, reason };
    }
  },
};
