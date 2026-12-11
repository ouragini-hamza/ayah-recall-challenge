/** Local session history. Stores settings, results and passage text — never audio. */
import type { Ayah, Riwayah } from "@/lib/quran/types";
import type { ExamSession } from "./types";

const STORAGE_KEY = "hifz-challenge:history:v1";
const MAX_SESSIONS = 100;

function isBrowser() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function migrateSession(session: ExamSession): ExamSession {
  const legacy = session as ExamSession & {
    settings: ExamSession["settings"] & { riwayah?: Riwayah };
  };
  const riwayah = legacy.settings?.riwayah ?? "hafs";
  return {
    ...legacy,
    settings: { ...legacy.settings, riwayah },
    rounds: legacy.rounds.map((round) => ({
      ...round,
      ayahs: round.ayahs.map((ayah) => ({
        ...ayah,
        riwayah: (ayah as Ayah & { riwayah?: Riwayah }).riwayah ?? riwayah,
      })),
    })),
  };
}

export function loadHistory(): ExamSession[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as ExamSession[])
      .filter((s) => s && s.version === 1 && Array.isArray(s.rounds))
      .map(migrateSession);
  } catch {
    return [];
  }
}

function write(sessions: ExamSession[]) {
  if (!isBrowser()) return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions.slice(0, MAX_SESSIONS)));
}

function withoutObservation<T extends { observation?: unknown }>(result: T): T {
  const copy = { ...result };
  delete copy.observation;
  return copy;
}

export function saveSessionToHistory(session: ExamSession) {
  const rest = loadHistory().filter((s) => s.id !== session.id);
  // Raw observations live only in the active session; history retains no audio-derived arrays.
  const saved: ExamSession = {
    ...session,
    rounds: session.rounds.map((round) => ({
      ...round,
      assessment:
        round.assessment?.status === "observed"
          ? null
          : round.assessment?.status === "completed"
            ? withoutObservation(round.assessment)
            : round.assessment,
    })),
  };
  write([saved, ...rest]);
}

export function getSessionFromHistory(id: string): ExamSession | undefined {
  return loadHistory().find((s) => s.id === id);
}

export function deleteSessionFromHistory(id: string) {
  write(loadHistory().filter((s) => s.id !== id));
}

export function clearHistory() {
  if (!isBrowser()) return;
  window.localStorage.removeItem(STORAGE_KEY);
}
