// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QuranMeta } from "@/lib/quran/types";
import { SetupForm } from "./setup-form";

class ResizeObserverMock implements ResizeObserver {
  constructor(_callback: ResizeObserverCallback) {}
  observe(_target: Element, _options?: ResizeObserverOptions) {}
  unobserve(_target: Element) {}
  disconnect() {}
}

globalThis.ResizeObserver = ResizeObserverMock;
Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("@/lib/session/session-context", () => ({
  useSession: () => ({ startSession: vi.fn() }),
}));

const meta: QuranMeta = {
  surahs: Array.from({ length: 33 }, (_, index) => {
    const number = index + 1;
    return {
      number,
      nameArabic: "",
      nameEnglish:
        number === 31
          ? "Luqman"
          : number === 32
            ? "As-Sajdah"
            : number === 33
              ? "Al-Ahzab"
              : `Surah ${number}`,
      translation: "",
      ayahCount: number === 31 ? 34 : number === 32 ? 30 : number === 33 ? 73 : 10,
    };
  }),
  juzStarts: [],
};

async function chooseOption(label: string, optionName: RegExp) {
  const trigger = screen.getByRole("combobox", { name: label });
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  const option = await screen.findByRole("option", { name: optionName });
  fireEvent.click(option);
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("SetupForm surah range", () => {
  it("defaults the end to the selected start and offers only that surah and later ones", async () => {
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    window.localStorage.setItem(
      "hifz-challenge:last-settings:v1",
      JSON.stringify({ kind: "surah" }),
    );
    render(
      <QueryClientProvider client={queryClient}>
        <SetupForm meta={meta} />
      </QueryClientProvider>,
    );

    await chooseOption("From surah", /31\. Luqman/);

    expect(screen.getByRole("combobox", { name: "To surah" })).toHaveTextContent("31. Luqman");
    expect(document.getElementById("start-ayah")).toHaveValue(1);
    expect(document.getElementById("end-ayah")).toHaveValue(34);

    fireEvent.keyDown(screen.getByRole("combobox", { name: "To surah" }), { key: "ArrowDown" });
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent).join(" ")).toContain("31. Luqman");
    expect(options.map((option) => option.textContent).join(" ")).toContain("32. As-Sajdah");
    expect(options.map((option) => option.textContent).join(" ")).not.toContain("30. Surah 30");

    fireEvent.click(screen.getByRole("option", { name: /32\. As-Sajdah/ }));
    expect(screen.getByRole("combobox", { name: "To surah" })).toHaveTextContent("32. As-Sajdah");
    expect(document.getElementById("end-ayah")).toHaveValue(30);
    expect(screen.getByRole("button", { name: "Begin examination" })).toBeEnabled();

    await chooseOption("From surah", /32\. As-Sajdah/);
    expect(screen.getByRole("combobox", { name: "To surah" })).toHaveTextContent("32. As-Sajdah");
    expect(document.getElementById("start-ayah")).toHaveValue(1);
    expect(document.getElementById("end-ayah")).toHaveValue(30);
  });
});
