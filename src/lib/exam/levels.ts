/** Difficulty levels: how much of the passage is shown and how often a word may be revealed. */
export type Level = "easy" | "medium" | "hard" | "expert";

export interface LevelRules {
  /** Words of the first ayah shown as the prompt (0: only the surah and ayah number). */
  promptWords: number;
  /** How many times "reveal the next word" may be used in one round. */
  reveals: number;
}

export const LEVELS: Record<Level, LevelRules> = {
  easy: { promptWords: 5, reveals: Infinity },
  medium: { promptWords: 3, reveals: Infinity },
  hard: { promptWords: 1, reveals: 1 },
  expert: { promptWords: 0, reveals: 0 },
};

export const LEVEL_ORDER: readonly Level[] = ["easy", "medium", "hard", "expert"];

/** Sessions saved before levels existed, and unknown values, count as medium (three words). */
export function levelRules(level: Level | undefined): LevelRules {
  return (level && LEVELS[level]) || LEVELS.medium;
}
