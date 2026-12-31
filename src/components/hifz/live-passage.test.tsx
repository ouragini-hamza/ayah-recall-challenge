// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import type { AlignedAyahEvidence } from "@/lib/assessment/corrections";
import type { Ayah } from "@/lib/quran/types";
import { LivePassage } from "./live-passage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ayah = {
  key: "16:4",
  surahNumber: 16,
  ayahNumber: 4,
  text: "خَلَقَ ٱلْإِنسَٰنَ",
} as unknown as Ayah;

const evidence: AlignedAyahEvidence[] = [
  {
    ayahKey: "16:4" as AlignedAyahEvidence["ayahKey"],
    referenceText: ayah.text,
    complete: false,
    reviewNeeded: false,
    issues: [
      {
        id: "u0-1",
        category: "pronunciation",
        wordSpan: { start: 0, end: 1 },
        explanation: "شرح الخطأ",
        detail: { expected: "خَلَقَ", expectedWrong: [], heard: [{ text: "خَلَ", wrong: false }] },
        confidence: null,
        reviewNeeded: false,
      },
    ],
  },
];

let root: Root | null = null;
let host: HTMLElement | null = null;

function show() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(<LivePassage ayahs={[ayah]} revealedUntil={[2]} evidence={evidence} />);
  });
}

const hover = (el: Element) =>
  act(() => {
    const event = new Event("pointerover", { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: "mouse" });
    el.dispatchEvent(event);
    const enter = new Event("pointerenter", { bubbles: false });
    Object.defineProperty(enter, "pointerType", { value: "mouse" });
    el.dispatchEvent(enter);
  });

const wordNamed = (text: string) =>
  [...document.querySelectorAll("span")].find((s) => s.textContent?.trim() === text);

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
});

describe("LivePassage", () => {
  it("opens the same window as the result when a red word is hovered", () => {
    show();
    const word = wordNamed("خَلَقَ")!;
    expect(document.body.textContent).not.toContain("Incorrect word");
    hover(word);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Incorrect word");
    expect(text).toContain("Expected");
    expect(text).toContain("Recited");
    expect(text).toContain("شرح الخطأ");
  });

  it("gives no window to a word without a mistake", () => {
    show();
    hover(wordNamed("ٱلْإِنسَٰنَ")!);
    expect(document.body.textContent).not.toContain("Incorrect word");
  });

  it("shows a blocked word when the learner reveals it with a hint", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        <LivePassage
          ayahs={[ayah]}
          revealedUntil={[0]}
          evidence={[]}
          blocked={[{ ayahIndex: 0, wordIndex: 0 }]}
          hinted={[{ ayahIndex: 0, wordIndex: 0 }]}
          active
        />,
      );
    });
    expect(wordNamed("خَلَقَ")).toBeDefined();
    expect(document.querySelector('[aria-label="كلمة نُطقت خطأ"]')).toBeNull();
  });

  it("auto-centers the active recitation line inside a scrollable Mushaf container", () => {
    host = document.createElement("div");
    host.setAttribute("data-mushaf-scroll", "");
    Object.defineProperty(host, "scrollHeight", { value: 600, configurable: true });
    Object.defineProperty(host, "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(host, "scrollTop", { value: 0, writable: true, configurable: true });
    host.getBoundingClientRect = () =>
      ({ top: 100, height: 200, left: 0, right: 400, bottom: 300, width: 400, x: 0, y: 100, toJSON: () => ({}) }) as DOMRect;
    let scrolledTo: ScrollToOptions | undefined;
    host.scrollTo = ((opts?: ScrollToOptions | number) => {
      if (typeof opts === "object") scrolledTo = opts;
    }) as typeof host.scrollTo;
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(<LivePassage ayahs={[ayah]} revealedUntil={[2]} evidence={[]} active />);
    });
    expect(scrolledTo).toEqual({ top: expect.any(Number), behavior: "smooth" });
  });
});
