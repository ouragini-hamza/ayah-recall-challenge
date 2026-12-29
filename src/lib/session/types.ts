import type { AssessmentResult } from "@/lib/assessment/adapter";
import type { Level } from "@/lib/exam/levels";
import type { RoundReview } from "@/lib/review/review";
import type { Ayah, RangeSelection } from "@/lib/quran/types";

export type RecitationMode = "continuous" | "prompt-only";
export type SelfAssessment = "correct" | "minor" | "revise";

export interface ExamSettings {
  range: RangeSelection;
  rounds: number;
  ayahsPerRound: number;
  avoidRepeats: boolean;
  mode: RecitationMode;
  /** Absent in sessions saved before levels existed (they were "medium"). */
  level?: Level;
  /** Passages built only from ayahs with confirmed mistakes. */
  mistakesOnly?: boolean;
}

export interface RoundRecord {
  index: number;
  /** Target passage; hidden in the UI until the round is submitted. */
  ayahs: Ayah[];
  startedAt: number | null;
  finishedAt: number | null;
  recordingMs: number;
  hadRecording: boolean;
  hintUsed: boolean;
  assessment: AssessmentResult | null;
  selfAssessment: SelfAssessment | null;
  /** The learner's verdict on each mistake the model found. */
  review?: RoundReview | null;
}

export interface ExamSession {
  id: string;
  version: 1;
  settings: ExamSettings;
  rangeLabel: string;
  startedAt: number;
  finishedAt: number | null;
  currentIndex: number;
  status: "in_progress" | "completed";
  rounds: RoundRecord[];
}
