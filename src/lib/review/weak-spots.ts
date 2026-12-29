/**
 * Weak spots: ayahs where the learner confirmed a mistake. One is mastered after two clean reads far enough
 * apart. Derived from the saved history, so deleting a session also removes what it taught. Pure.
 */
import { realWordIndexes } from "@/lib/assessment/hints";
import { levelRules } from "@/lib/exam/levels";
import { buildPromptExcerpt, type Rng } from "@/lib/exam/selection";
import type { Ayah, AyahKey } from "@/lib/quran/types";
import type { ExamSession, RoundRecord } from "@/lib/session/types";
import { detectedMistakes, reviewedCorrections } from "./review";

/** Two clean reads count only when at least this far apart (about a day). */
export const MASTERY_GAP_MS = 20 * 60 * 60 * 1000;

export interface WeakSpot {
  ayah: Ayah;
  /** The words mistaken, by source word index. */
  words: { wordIndex: number; word: string }[];
  /** Confirmed mistakes since it was last mastered. */
  count: number;
  lastMistakeAt: number;
  /** When the first clean read after the last mistake happened; null if none yet. */
  cleanAt: number | null;
}

/** How many words of the first ayah were shown in a round. */
export function shownWords(session: Pick<ExamSession, "settings">, ayah: Ayah): number {
  const { promptWords } = levelRules(session.settings.level);
  return buildPromptExcerpt(ayah, promptWords).words.split(/\s+/u).filter(Boolean).length;
}

/** The ayahs still to be mastered. */
export function weakSpots(sessions: readonly ExamSession[]): WeakSpot[] {
  const rounds: { session: ExamSession; round: RoundRecord; at: number }[] = sessions.flatMap(
    (session) =>
      session.rounds.flatMap((round) =>
        round.finishedAt === null ? [] : [{ session, round, at: round.finishedAt }],
      ),
  );
  rounds.sort((a, b) => a.at - b.at);

  const spots = new Map<AyahKey, WeakSpot>();
  for (const { session, round, at } of rounds) {
    const assessment = round.assessment;
    if (assessment?.status !== "completed" || !assessment.corrections) continue;
    const detected = detectedMistakes(round.ayahs, assessment, round.review);
    const confirmed = round.review?.confirmedAt != null;
    const mistaken = new Set(detected.filter((m) => m.verdict === "mistake").map((m) => m.ayahKey));
    const report = reviewedCorrections(assessment.corrections, confirmed ? round.review : null);

    if (confirmed)
      for (const item of detected) {
        if (item.verdict !== "mistake") continue;
        const ayah = round.ayahs.find((a) => a.key === item.ayahKey);
        if (!ayah) continue;
        const spot = spots.get(ayah.key) ?? {
          ayah,
          words: [],
          count: 0,
          lastMistakeAt: at,
          cleanAt: null,
        };
        if (!spot.words.some((w) => w.wordIndex === item.wordIndex))
          spot.words.push({ wordIndex: item.wordIndex, word: item.word });
        spot.count += 1;
        spot.lastMistakeAt = at;
        spot.cleanAt = null;
        spots.set(ayah.key, spot);
      }

    round.ayahs.forEach((ayah, index) => {
      const spot = spots.get(ayah.key);
      if (!spot || report.ayahs[index]?.state !== "correct") return;
      // Still red in this round (an unconfirmed review): not a clean read.
      if (!confirmed && mistaken.has(ayah.key)) return;
      // A weak word that was shown in the prompt was not tested.
      if (index === 0) {
        const shown = realWordIndexes(ayah).slice(0, shownWords(session, ayah));
        if (spot.words.some((w) => shown.includes(w.wordIndex))) return;
      }
      if (spot.cleanAt === null) spot.cleanAt = at;
      else if (at - spot.cleanAt >= MASTERY_GAP_MS) spots.delete(ayah.key);
    });
  }
  return [...spots.values()];
}

/** Not read cleanly in the last day: worth asking again now. */
export function isDue(spot: WeakSpot, now: number): boolean {
  return spot.cleanAt === null || now - spot.cleanAt >= MASTERY_GAP_MS;
}

/**
 * Passages for "my mistakes only": each holds at least one weak ayah not covered by another, due ones and the
 * most mistaken first. A passage starts one ayah early when it can, so the prompt does not give the mistake away.
 * May return fewer than `rounds`.
 */
export function mistakePassages(
  rangeAyahs: Ayah[],
  spots: readonly WeakSpot[],
  {
    ayahsPerRound,
    rounds,
    now = Date.now(),
    rng = Math.random,
  }: { ayahsPerRound: number; rounds: number; now?: number; rng?: Rng },
): Ayah[][] {
  const lastStart = rangeAyahs.length - ayahsPerRound;
  if (lastStart < 0) return [];
  const indexOf = new Map(rangeAyahs.map((ayah, i) => [ayah.key, i]));
  const ordered = [...spots].sort(
    (a, b) =>
      Number(isDue(b, now)) - Number(isDue(a, now)) ||
      b.count - a.count ||
      a.lastMistakeAt - b.lastMistakeAt,
  );
  const covered = new Set<AyahKey>();
  const passages: Ayah[][] = [];
  for (const spot of ordered) {
    if (passages.length >= rounds) break;
    const at = indexOf.get(spot.ayah.key);
    if (at === undefined || covered.has(spot.ayah.key)) continue;
    const start = Math.max(0, Math.min(lastStart, ayahsPerRound > 1 ? at - 1 : at));
    const passage = rangeAyahs.slice(start, start + ayahsPerRound);
    passage.forEach((ayah) => covered.add(ayah.key));
    passages.push(passage);
  }
  // Asked in a random order, so the learner cannot tell which place comes next.
  for (let i = passages.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [passages[i], passages[j]] = [passages[j]!, passages[i]!];
  }
  return passages;
}

/** Every confirmed verdict with what the judge measured, for tuning thresholds. No audio. */
export function reviewData(sessions: readonly ExamSession[]) {
  return sessions.flatMap((session) =>
    session.rounds.flatMap((round) => {
      const { assessment, review } = round;
      if (assessment?.status !== "completed" || review?.confirmedAt == null) return [];
      return review.items.map((item) => ({
        ...item,
        at: review.confirmedAt,
        level: session.settings.level ?? "medium",
        method: assessment.method ?? null,
        preset: assessment.preset ?? null,
        modelVersion: assessment.modelVersion ?? null,
      }));
    }),
  );
}
