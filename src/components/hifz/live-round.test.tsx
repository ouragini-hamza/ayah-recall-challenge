// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import { SessionProvider, useSession } from "@/lib/session/session-context";
import { RoundView } from "./round-view";

const listenSpy = vi.fn();
const cancelSpy = vi.fn(async () => undefined);

vi.mock("@/lib/assessment/quranlab", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/assessment/quranlab")>();
  const idleSnapshot = { status: "idle" as const };
  return {
    ...actual,
    quranLab: {
      snapshot: () => idleSnapshot,
      subscribe: () => () => undefined,
      disableSharing: vi.fn(async () => undefined),
      load: vi.fn(async () => ({
        version: "4.1.0-test",
        defaultContext: "continuous",
        backend: "wasm",
        chunkMs: () => 200,
        tokens: { count: 2, blank: 0, wordBar: 1, name: (id: number) => (id === 0 ? "<blk>" : "|") },
        calibration: null,
        reference: {
          fetch: async () => undefined,
          units: async () => ({ units: [1], words: [0], wordCount: 1 }),
        },
        listen: async () => {
          listenSpy();
          return {
            chunks: {
              [Symbol.asyncIterator]: () => ({
                // Keep stream open until cancelled on unmount.
                next: () => new Promise(() => undefined),
              }),
            },
            cancel: cancelSpy,
            finish: async () => ({ decoded: () => null, get: () => null }),
            reportRecited: () => undefined,
          };
        },
      })),
    },
  };
});

const ayahs = [
  {
    key: "2:5",
    surahNumber: 2,
    ayahNumber: 5,
    surahNameArabic: "البقرة",
    surahNameEnglish: "Al-Baqarah",
    text: "أُولَٰئِكَ عَلَىٰ هُدًى مِّن رَّبِّهِمْ",
  },
] as unknown as Ayah[];

function ContinuousExam() {
  const { session, startSession, completeSession } = useSession();
  useEffect(() => {
    startSession(
      {
        range: { kind: "juz", startJuz: 1, endJuz: 1 },
        rounds: 1,
        ayahsPerRound: 1,
        avoidRepeats: true,
        mode: "continuous",
        level: "medium",
      },
      ayahs,
      "Juz 1",
    );
  }, [startSession]);
  return session ? <RoundView session={session} onFinishSession={completeSession} /> : null;
}

afterEach(() => {
  cleanup();
  listenSpy.mockClear();
  cancelSpy.mockClear();
  window.localStorage.clear();
});

describe("RoundView with LiveRound", () => {
  it("stays mounted and enters the active listening studio when Start Listening is tapped", async () => {
    render(
      <SessionProvider>
        <ContinuousExam />
      </SessionProvider>,
    );

    const startBtn = await screen.findByRole("button", { name: "ابدأ الاستماع" });
    fireEvent.click(startBtn);

    await waitFor(() => expect(listenSpy).toHaveBeenCalledTimes(1));
    expect(cancelSpy).not.toHaveBeenCalled();
    expect(await screen.findByText("في انتظار القراءة…")).toBeTruthy();
  });
});
