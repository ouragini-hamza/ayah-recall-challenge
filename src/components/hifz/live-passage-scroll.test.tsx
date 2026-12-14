// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Ayah } from "@/lib/quran/types";
import { centerInView } from "@/lib/scroll-center";
import { LivePassage } from "./live-passage";

vi.mock("@/lib/scroll-center", () => ({ centerInView: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Plain letters, no vowel marks: three words.
const ayah = {
  key: "16:4",
  surahNumber: 16,
  ayahNumber: 4,
  text: "خلق الانسان علمه",
} as unknown as Ayah;

let root: Root | null = null;
let host: HTMLElement | null = null;

function render(revealedUntil: number[], extra: Record<string, unknown> = {}) {
  act(() => {
    root!.render(
      <LivePassage ayahs={[ayah]} revealedUntil={revealedUntil} evidence={[]} {...extra} />,
    );
  });
}

beforeEach(() => {
  vi.mocked(centerInView).mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
});

describe("LivePassage keeps the line being read in the middle", () => {
  it("does not move the page while nothing has been shown yet", () => {
    render([0], { active: true });
    expect(centerInView).not.toHaveBeenCalled();
  });

  it("brings the last word shown to the middle", () => {
    render([2]);
    expect(centerInView).toHaveBeenCalledTimes(1);
    const el = vi.mocked(centerInView).mock.calls[0]![0];
    expect(el.textContent?.trim()).toBe("الانسان");
  });

  it("follows the learner as more words are shown", () => {
    render([1]);
    render([2]);
    render([3]);
    expect(centerInView).toHaveBeenCalledTimes(3);
    const last = vi.mocked(centerInView).mock.calls[2]![0];
    expect(last.textContent?.trim()).toBe("علمه");
  });

  it("does not move again when nothing changed", () => {
    render([2]);
    render([2]);
    expect(centerInView).toHaveBeenCalledTimes(1);
  });
});
