import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import vectors from "./fixtures/engine-v4.json";
import { runEngine, type EngineCalibration, type EngineHeads, type EngineInput } from "./engine";

interface VectorCase {
  id: string;
  context: string;
  input: EngineInput;
  heads?: Record<string, { frames: number; classes: number; float32le_base64: string }>;
  heads_from?: string | null;
  calibration_changes: Record<string, unknown>;
  opt_in: string[];
  path: unknown;
  path_word: unknown;
  sites: unknown;
  words: unknown;
  spans: unknown;
  madd: unknown;
  qalqalah: unknown;
  gemination: unknown;
  must_flag: unknown;
}

const cases = vectors.cases as unknown as VectorCase[];
const casesWithHeads = cases.filter((item) => item.heads || item.heads_from);
function headsFor(item: VectorCase): EngineHeads {
  const source = item.heads ? item : cases.find((other) => other.id === item.heads_from);
  if (!source?.heads) throw new Error(`Missing official heads: ${item.id}`);
  const heads = Object.fromEntries(
    Object.entries(source.heads).map(([name, head]) => {
      const bytes = Buffer.from(head.float32le_base64, "base64");
      const values = Array.from({ length: bytes.length / 4 }, (_, index) =>
        bytes.readFloatLE(index * 4),
      );
      return [name, { frames: head.frames, classes: head.classes, values }];
    }),
  );
  return heads as unknown as EngineHeads;
}

function calibrationFor(item: VectorCase): EngineCalibration {
  const calibration: Record<string, unknown> = JSON.parse(vectors.calibration);
  for (const [path, value] of Object.entries(item.calibration_changes)) {
    const keys = path.split(".");
    let target = calibration;
    for (const key of keys.slice(0, -1)) {
      const next = target[key];
      if (!next || typeof next !== "object" || Array.isArray(next))
        throw new Error(`Invalid vector patch: ${path}`);
      target = next as Record<string, unknown>;
    }
    const key = keys.at(-1);
    if (key === undefined) throw new Error("Missing patch key");
    target[key] = value;
  }
  return calibration as unknown as EngineCalibration;
}

/** Compare every published value, preserving the official tolerances and all exact flags. */
function compare(actual: unknown, expected: unknown, path: string): void {
  if (typeof expected === "number") {
    const tolerance = /llr_|fused/.test(path)
      ? vectors.tolerance.llr
      : /p_burst|p_held/.test(path)
        ? vectors.tolerance.probability
        : /\.ratio$/.test(path)
          ? vectors.tolerance.ratio
          : 0;
    expect(typeof actual, path).toBe("number");
    expect(Math.abs(Number(actual) - expected), path).toBeLessThanOrEqual(tolerance);
  } else if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true);
    if (!Array.isArray(actual)) return;
    expect(actual.length, path).toBe(expected.length);
    expected.forEach((value, index) => compare(actual[index], value, `${path}[${index}]`));
  } else if (expected !== null && typeof expected === "object") {
    expect(actual !== null && typeof actual === "object", path).toBe(true);
    if (actual === null || typeof actual !== "object") return;
    for (const [key, value] of Object.entries(expected))
      compare((actual as Record<string, unknown>)[key], value, `${path}.${key}`);
  } else {
    expect(actual, path).toEqual(expected);
  }
}

describe("Official whole-take engine vectors (not learner accuracy)", () => {
  it("uses the exact published calibration", () => {
    expect(createHash("sha256").update(vectors.calibration).digest("hex")).toBe(
      vectors.model.calibration_sha256,
    );
    expect(casesWithHeads.length).toBe(29);
  });
  for (const item of casesWithHeads) {
    it(
      item.id,
      () => {
        const result = runEngine(
          item.input,
          headsFor(item),
          calibrationFor(item),
          item.context,
          item.opt_in,
        );
        for (const key of [
          "path",
          "path_word",
          "sites",
          "words",
          "spans",
          "madd",
          "qalqalah",
          "gemination",
          "must_flag",
        ] as const) {
          compare(result[key], item[key], key);
        }
      },
      30000,
    );
  }
});
