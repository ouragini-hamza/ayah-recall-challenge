// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ar } from "@/lib/i18n/ar";
import type { Ayah } from "@/lib/quran/types";
import { weakSpots } from "@/lib/review/weak-spots";
import { loadHistory } from "@/lib/session/history";
import { SessionProvider, useSession } from "@/lib/session/session-context";
import { RoundView } from "./round-view";

// A judge that finds one wrong word, so the whole round can be walked without a microphone or a model.
vi.mock("@/lib/assessment/adapter", () => ({
  getAssessmentProvider: () => ({
    id: "test",
    assess: async ({ expected }: { expected: Ayah[] }) => ({
      status: "completed",
      providerId: "test",
      transcript: "",
      mistakes: [],
      corrections: {
        ayahs: expected.map((a) => ({
          ayahKey: a.key,
          referenceText: a.text,
          state: "issues",
          issues: [
            {
              id: a.key,
              category: "substituted",
              ayahKey: a.key,
              wordSpan: { start: 1, end: 2 },
              sourceSpan: { start: 2, end: 3, text: "ب" },
              explanation: "x",
              confidence: null,
              reviewNeeded: false,
            },
          ],
        })),
      },
    }),
  }),
}));

// Placeholder tokens, not Quran text.
const ayahs = [
  {
    key: "2:5",
    surahNumber: 2,
    ayahNumber: 5,
    surahNameArabic: "س",
    surahNameEnglish: "S",
    text: "ا ب ت ث",
  },
] as unknown as Ayah[];

function Exam() {
  const { session, startSession, completeSession } = useSession();
  useEffect(() => {
    startSession(
      {
        range: { kind: "juz", startJuz: 1, endJuz: 1 },
        rounds: 1,
        ayahsPerRound: 1,
        avoidRepeats: true,
        mode: "prompt-only",
        level: "expert",
      },
      ayahs,
      "range",
    );
  }, [startSession]);
  return session ? <RoundView session={session} onFinishSession={completeSession} /> : null;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("a round from prompt to saved weak spot", () => {
  it("shows no words at expert level, needs the review confirmed, then remembers the mistake", async () => {
    render(
      <SessionProvider>
        <Exam />
      </SessionProvider>,
    );
    expect(screen.getByText("ابدأ من الآية ٥")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Finish this round/ }));
    await screen.findByRole("button", { name: ar.review.acceptAll });
    fireEvent.click(screen.getByRole("radio", { name: /Minor mistakes/ }));
    const next = screen.getByRole("button", { name: /See results/ }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: ar.review.acceptAll }));
    expect(next.disabled).toBe(false);
    fireEvent.click(next);
    expect(weakSpots(loadHistory())).toMatchObject([{ ayah: { key: "2:5" }, count: 1 }]);
  });
});
