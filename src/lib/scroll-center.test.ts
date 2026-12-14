import { describe, expect, it } from "vitest";

import { centerDelta } from "./scroll-center";

describe("centering the line being read", () => {
  it("is zero when the line is already in the middle of the visible area", () => {
    // A 1000px screen with 200px pinned at the top: the visible middle is at 600.
    expect(centerDelta(580, 40, 200, 1000)).toBe(0);
  });

  it("asks to scroll down (positive) when the line is below the middle", () => {
    expect(centerDelta(880, 40, 200, 1000)).toBe(300);
  });

  it("asks to scroll up (negative) when the line is above the middle", () => {
    expect(centerDelta(280, 40, 200, 1000)).toBe(-300);
  });

  it("takes the middle of the whole screen when nothing is pinned", () => {
    expect(centerDelta(480, 40, 0, 1000)).toBe(0);
  });

  it("measures from the middle of the line, not from its top", () => {
    expect(centerDelta(500, 200, 0, 1000)).toBe(100);
  });
});
