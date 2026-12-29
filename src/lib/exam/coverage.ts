/**
 * What the learner has already recited, and how fresh each ayah is. Pure: the history is passed in.
 *
 * Used to choose passages that are new to them: an ayah recited today is nearly spent, one recited two months ago is
 * almost as good as new, and an ayah never recited is fully fresh.
 */
import type { ExamSession } from "@/lib/session/types";

export interface RecitedPassage {
  /** Keys of the ayahs of the passage, e.g. "2:22". */
  ayahKeys: readonly string[];
  /** When the round was finished (ms since epoch). */
  at: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Every this many days a past recitation counts half as much as when it was fresh. */
export const FRESHNESS_HALF_LIFE_DAYS = 14;
/** How strongly one recent recitation uses an ayah up: exp(-STRENGTH * weight). One recitation today leaves ~22%. */
export const REPEAT_STRENGTH = 1.5;

/** The passages the learner recited in finished rounds of past sessions. */
export function recitedPassages(sessions: readonly ExamSession[]): RecitedPassage[] {
  const out: RecitedPassage[] = [];
  for (const session of sessions)
    for (const round of session.rounds)
      if (round.finishedAt !== null && round.ayahs.length > 0)
        out.push({ ayahKeys: round.ayahs.map((ayah) => ayah.key), at: round.finishedAt });
  return out;
}

/** Freshness of every ayah in `keys`: 1 when never recited, lower the more and the more recently it was. */
export function ayahFreshness(
  history: readonly RecitedPassage[],
  keys: readonly string[],
  now: number,
  halfLifeDays = FRESHNESS_HALF_LIFE_DAYS,
): Map<string, number> {
  const wanted = new Set(keys);
  const used = new Map<string, number>();
  for (const passage of history) {
    const days = Math.max(0, (now - passage.at) / DAY_MS);
    const weight = Math.pow(0.5, days / halfLifeDays);
    for (const key of passage.ayahKeys)
      if (wanted.has(key)) used.set(key, (used.get(key) ?? 0) + weight);
  }
  return new Map(keys.map((key) => [key, Math.exp(-REPEAT_STRENGTH * (used.get(key) ?? 0))]));
}
