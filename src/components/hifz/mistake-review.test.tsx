// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { AssessmentResult } from "@/lib/assessment/adapter";
import { ar } from "@/lib/i18n/ar";
import type { Ayah } from "@/lib/quran/types";
import type { RoundReview } from "@/lib/review/review";
import { PassageText } from "./ayah-text";
import { MistakeReview } from "./mistake-review";

const ayah = { key: "2:5", surahNumber: 2, ayahNumber: 5, text: "ا ب ت" } as unknown as Ayah;
const assessment: AssessmentResult = {
  status: "completed",
  providerId: "test",
  transcript: "",
  mistakes: [],
  corrections: {
    ayahs: [
      {
        ayahKey: ayah.key,
        referenceText: ayah.text,
        state: "issues",
        issues: [
          {
            id: "a",
            category: "substituted",
            ayahKey: ayah.key,
            wordSpan: { start: 1, end: 2 },
            sourceSpan: { start: 2, end: 3, text: "ب" },
            explanation: "x",
            confidence: null,
            reviewNeeded: false,
          },
        ],
      },
    ],
  },
};

let latest: RoundReview | null = null;
function Harness() {
  const [review, setReview] = useState<RoundReview | null>(null);
  latest = review;
  return (
    <MistakeReview ayahs={[ayah]} assessment={assessment} review={review} onChange={setReview}>
      <PassageText
        ayahs={[ayah]}
        corrections={assessment.status === "completed" ? assessment.corrections : undefined}
      />
    </MistakeReview>
  );
}

afterEach(cleanup);

describe("MistakeReview", () => {
  it("cancels and confirms a mistake from the red word's own window", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /^ب:/ }));
    fireEvent.click(screen.getByRole("button", { name: ar.review.cancel }));
    expect(latest?.items[0]).toMatchObject({ verdict: "correct", decided: true });
    // The word stays in place, so the decision can be taken back.
    fireEvent.click(screen.getByRole("button", { name: ar.review.confirm }));
    expect(latest?.items[0]).toMatchObject({ verdict: "mistake", decided: true });
  });
});
