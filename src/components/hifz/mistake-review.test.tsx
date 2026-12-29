// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { AssessmentResult } from "@/lib/assessment/adapter";
import { ar } from "@/lib/i18n/ar";
import type { Ayah } from "@/lib/quran/types";
import type { RoundReview } from "@/lib/review/review";
import { MistakeReview } from "./mistake-review";

const ayah = {
  key: "2:5",
  surahNumber: 2,
  ayahNumber: 5,
  surahNameArabic: "س",
  text: "ا ب ت",
} as unknown as Ayah;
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
    <MistakeReview ayahs={[ayah]} assessment={assessment} review={review} onChange={setReview} />
  );
}

afterEach(cleanup);

describe("MistakeReview", () => {
  it("accepts all, or lets a mistake be removed and confirmed again", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: ar.review.acceptAll }));
    expect(latest?.confirmedAt).not.toBeNull();
    expect(latest?.items[0]?.verdict).toBe("mistake");

    fireEvent.click(screen.getByRole("button", { name: `${ar.review.keep}: ب` }));
    expect(latest?.confirmedAt).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: ar.review.save }));
    expect(latest?.items[0]?.verdict).toBe("correct");
    expect(latest?.confirmedAt).not.toBeNull();
  });
});
