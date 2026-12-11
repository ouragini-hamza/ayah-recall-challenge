/**
 * Conservative live, word-level comparison for Qālūn.
 *
 * This is only a candidate finder over TajweedFormer's decoded Arabic text.
 * It is NOT a Qālūn phonetic reference and must never be presented as a
 * calibrated phoneme/Tajweed verdict. The unfinished last word and trailing
 * unrecited passage are held back during live listening.
 */
import type { Ayah } from "@/lib/quran/types";
import type { WordMistake } from "./adapter";
import { alignWords, diffToEvidence, diffTranscript } from "./word-diff";

export function judgeQalunLiveText(
  ayahs: readonly Ayah[],
  transcript: string,
  promptWords: number,
  complete = false,
): WordMistake[] {
  const diff = diffTranscript(ayahs, transcript, promptWords);
  if (diff.heard.length === 0) return [];

  // The newest decoded word may still be changing while the learner speaks.
  const heard = complete ? diff.heard : diff.heard.slice(0, -1);
  if (heard.length === 0) return [];

  const ops = alignWords(
    diff.reference.map((word) => word.norm),
    heard,
  );

  // During a live take, an unspoken suffix is "not reached yet", not an omission.
  let stableOps = ops;
  if (!complete) {
    let lastExplained = stableOps.length - 1;
    while (lastExplained >= 0 && stableOps[lastExplained]?.type === "del") lastExplained--;
    stableOps = stableOps.slice(0, lastExplained + 1);
  }

  return diffToEvidence(ayahs, { ...diff, heard, ops: stableOps }).mistakes;
}
