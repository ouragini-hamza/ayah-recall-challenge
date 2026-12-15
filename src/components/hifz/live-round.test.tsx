import { act } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ayah } from "@/lib/quran/types";

// SDK lifecycle doubles only. No model-accuracy or recitation judgement is simulated here.
const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  sharing: vi.fn(),
  live: vi.fn(),
  final: vi.fn(),
}));
vi.mock("@/lib/assessment/quranlab", () => ({
  quranLab: { load: mocks.load, disableSharing: mocks.sharing },
}));
vi.mock("@/lib/assessment/live-judge", async (original) => ({
  ...(await original<typeof import("@/lib/assessment/live-judge")>()),
  judgeLive: mocks.live,
}));
vi.mock("@/lib/assessment/final-judge", async (original) => ({
  ...(await original<typeof import("@/lib/assessment/final-judge")>()),
  judgeFinal: mocks.final,
}));
vi.mock("@/lib/audio/beep", () => ({
  primeBeep: vi.fn(),
  playBeep: vi.fn(),
  beepState: () => "running",
}));
import { LiveRound } from "./live-round";

const ayah: Ayah = {
  key: "16:59",
  surahNumber: 16,
  ayahNumber: 59,
  text: "",
  globalNumber: 1960,
  surahNameArabic: "النحل",
  surahNameEnglish: "An-Nahl",
  juz: 14,
};
function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error("Deferred not initialized");
  };
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function modelFixture() {
  const done = deferred<void>();
  const finalHeads = deferred<{ decoded: () => null; get: () => null }>();
  const session = {
    chunks: {
      [Symbol.asyncIterator]() {
        return {
          next: async () => {
            await done.promise;
            return { done: true as const, value: undefined };
          },
        };
      },
    },
    cancel: vi.fn().mockImplementation(async () => {
      done.resolve();
    }),
    finish: vi.fn().mockImplementation(() => finalHeads.promise),
  };
  const calibration = { word: { status: "validated" } };
  const model = {
    defaultContext: "c16_l64",
    version: "control-test",
    backend: "cpu",
    chunkMs: () => 640,
    tokens: { count: 2, blank: 0, wordBar: 1, name: () => null },
    reference: {
      fetch: vi.fn().mockResolvedValue(undefined),
      units: vi.fn().mockResolvedValue({ units: [], words: [], wordCount: 0 }),
    },
    calibration: { context: vi.fn().mockReturnValue(calibration) },
    listen: vi.fn().mockResolvedValue(session),
  };
  return { model, session, done, finalHeads, calibration };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sharing.mockResolvedValue(undefined);
  mocks.final.mockReturnValue({ evidence: [], mistakes: [], method: "greedy" });
});
afterEach(cleanup);

describe("Live round lifecycle, not model accuracy", () => {
  it("opens exactly one take with the same context used for calibration", async () => {
    const { model, session } = modelFixture();
    mocks.load.mockResolvedValue(model);
    const view = render(<LiveRound ayahs={[ayah]} promptWords={0} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "ابدأ الاستماع" }));
    await waitFor(() => expect(model.listen).toHaveBeenCalledTimes(1));
    expect(model.listen.mock.calls[0]?.[0]).toMatchObject({
      context: "c16_l64",
      heads: ["log_probs", "inter1_log_probs", "timing_log_probs", "gem", "attr_qalqalah", "conf"],
    });
    expect(model.calibration.context).toHaveBeenCalledWith("c16_l64");
    expect(mocks.sharing).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(session.cancel).toHaveBeenCalledTimes(1);
  });
  it("does not open a microphone after leaving during model loading", async () => {
    const { model } = modelFixture();
    const loading = deferred<typeof model>();
    mocks.load.mockReturnValue(loading.promise);
    const view = render(<LiveRound ayahs={[ayah]} promptWords={0} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "ابدأ الاستماع" }));
    view.unmount();
    await act(async () => {
      loading.resolve(model);
    });
    expect(model.listen).not.toHaveBeenCalled();
    expect(model.reference.fetch).not.toHaveBeenCalled();
  });
  it("cancels a take that finishes opening after leaving", async () => {
    const { model, session } = modelFixture();
    const opening = deferred<typeof session>();
    model.listen.mockReturnValue(opening.promise);
    mocks.load.mockResolvedValue(model);
    const view = render(<LiveRound ayahs={[ayah]} promptWords={0} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "ابدأ الاستماع" }));
    await waitFor(() => expect(model.listen).toHaveBeenCalledTimes(1));
    view.unmount();
    await act(async () => {
      opening.resolve(session);
    });
    expect(session.cancel).toHaveBeenCalledTimes(1);
  });
  it("does not submit a stale result after leaving during finish", async () => {
    const { model, session, finalHeads } = modelFixture();
    mocks.load.mockResolvedValue(model);
    const onDone = vi.fn();
    const view = render(<LiveRound ayahs={[ayah]} promptWords={0} onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: "ابدأ الاستماع" }));
    fireEvent.click(await screen.findByRole("button", { name: "إنهاء الجولة" }));
    expect(session.finish).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => {
      finalHeads.resolve({ decoded: () => null, get: () => null });
    });
    expect(mocks.final).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });
  it("uses the captured calibration at finish rather than rereading changed config", async () => {
    const { model, finalHeads, calibration } = modelFixture();
    mocks.load.mockResolvedValue(model);
    const onDone = vi.fn();
    render(<LiveRound ayahs={[ayah]} promptWords={0} onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: "ابدأ الاستماع" }));
    const finish = await screen.findByRole("button", { name: "إنهاء الجولة" });
    model.calibration.context.mockReturnValue({ word: { status: "changed" } });
    fireEvent.click(finish);
    await act(async () => {
      finalHeads.resolve({ decoded: () => null, get: () => null });
    });
    expect(mocks.final.mock.calls[0]?.[4]).toBe(calibration);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(model.calibration.context).toHaveBeenCalledTimes(1);
  });
});
