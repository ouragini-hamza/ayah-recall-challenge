/** Quran Lab's whole-take engine, steps 1–14. No decoded-token diff or copied calibration thresholds. */
import { ctcLogLik, logAddExp, type Posteriors } from "./ctc";
export type SitePreset = "strict" | "balanced" | "sensitive" | "very_sensitive";
export type WordPreset = "strict" | "general" | "beginner";
export const SITE_PRESET: SitePreset = "very_sensitive";
export const ENGINE_WORD_PRESET: WordPreset = "beginner";
const sets: SitePreset[] = ["strict", "balanced", "sensitive", "very_sensitive"];
const wordSets: WordPreset[] = ["strict", "general", "beginner"];
const durationSets = ["strict", "balanced"] as const;
export interface EngineInput {
  units: number[];
  words: number[];
  lengthening: { unit: number; class: string; scoring: number[] }[];
  geminate: number[];
}
export interface EngineCalibration {
  classes: string[];
  contexts: Record<
    string,
    {
      fusion: { a: Record<string, number>; clip: [number, number] };
      sites: Record<string, { status: string; thresholds: Record<string, number> }>;
      word?: { status: string; floor: number; presets: Record<string, { tau: number }> };
      madd: {
        status: string;
        min_short_vowels: number;
        cuts: Record<string, Record<string, number | string>>;
        preset_cuts?: Record<string, Record<string, Record<string, number>>>;
      };
      qalqalah: { status: string; tau: number; preset_tau?: Record<string, number> };
      gemination: { status: string; tau: number; preset_tau?: Record<string, number> };
    }
  >;
}
export interface EngineHeads {
  log_probs: Posteriors;
  inter1_log_probs: Posteriors;
  timing_log_probs: Posteriors;
  attr_qalqalah?: Posteriors;
  gem?: Posteriors;
}
interface Alternative {
  alternative: number[];
  label: string;
  kind: string;
  llr_log_probs: number;
  llr_inter1: number;
  fused: number;
}
const vowel = (id: number) => id >= 31 && id <= 36;
const consonant = (id: number) => id >= 2 && id <= 30;
const names = ["", "|", "ت", "ب"];
// Names used only to explain an alternative, never to decide a flag. Runtime callers pass model.tokens names.
export const ENGINE_NAMES = [
  "",
  "|",
  "ء",
  "ب",
  "ت",
  "ث",
  "ج",
  "ح",
  "خ",
  "د",
  "ذ",
  "ر",
  "ز",
  "س",
  "ش",
  "ص",
  "ض",
  "ط",
  "ظ",
  "ع",
  "غ",
  "ف",
  "ق",
  "ك",
  "ل",
  "م",
  "ن",
  "ه",
  "و",
  "ي",
  "N",
  "a",
  "i",
  "u",
  "aa",
  "ii",
  "uu",
  "?",
];
void names;
function* alternatives(window: number[]) {
  for (let p = 0; p < window.length; p++) {
    const token = window[p];
    if (token === undefined) continue;
    const lo = vowel(token) ? 31 : 2,
      hi = vowel(token) ? 36 : 30;
    for (let id = lo; id <= hi; id++) {
      if (id === token) continue;
      const changed = [...window];
      changed[p] = id;
      const kind = vowel(token)
        ? Math.abs(id - token) === 3
          ? token <= 33
            ? "short_to_long"
            : "long_to_short"
          : "vowel_sub"
        : "cons_sub";
      yield { alternative: changed, kind, label: `sub${p}:${ENGINE_NAMES[id] ?? id}` };
    }
    yield {
      alternative: window.filter((_, i) => i !== p),
      kind: vowel(token) ? "vowel_del" : "cons_del",
      label: `del${p}`,
    };
    const next = window[p + 1];
    if (consonant(token) && (next === undefined || !vowel(next)))
      for (let id = 31; id <= 36; id++)
        yield {
          alternative: [...window.slice(0, p + 1), id, ...window.slice(p + 1)],
          kind: "vowel_ins",
          label: `ins${p}:${ENGINE_NAMES[id] ?? id}`,
        };
  }
}
function mergeBar(head: Posteriors): Posteriors {
  const values = Float64Array.from(head.values);
  for (let t = 0; t < head.frames; t++) {
    const i = t * head.classes;
    values[i] = logAddExp(values[i] ?? -Infinity, values[i + 1] ?? -Infinity);
    values[i + 1] = -Infinity;
  }
  return { ...head, values };
}
/** Timing head: blanks only between words, with stay > move > jump tie ordering. */
function timingSpans(head: Posteriors, path: number[], words: number[]): number[][] {
  if (!path.length || !head.frames) return [];
  const labels = [0],
    index = [-1];
  path.forEach((id, i) => {
    if (i && words[i] !== words[i - 1]) {
      labels.push(0);
      index.push(-1);
    }
    labels.push(id);
    index.push(i);
  });
  labels.push(0);
  index.push(-1);
  const S = labels.length,
    T = head.frames,
    back = new Uint8Array(T * S);
  let prev = new Float64Array(S).fill(-Infinity);
  prev[0] = head.values[0] ?? -Infinity;
  prev[1] = head.values[labels[1] ?? 0] ?? -Infinity;
  for (let t = 1; t < T; t++) {
    const cur = new Float64Array(S).fill(-Infinity);
    for (let s = 0; s < S; s++) {
      let best = prev[s] ?? -Infinity,
        from = 0;
      if (s > 0 && (prev[s - 1] ?? -Infinity) > best) {
        best = prev[s - 1] ?? -Infinity;
        from = 1;
      }
      if (s > 1 && labels[s] !== 0 && labels[s - 1] === 0 && (prev[s - 2] ?? -Infinity) > best) {
        best = prev[s - 2] ?? -Infinity;
        from = 2;
      }
      cur[s] = best + (head.values[t * head.classes + (labels[s] ?? 0)] ?? -Infinity);
      back[t * S + s] = from;
    }
    prev = cur;
  }
  let s = (prev[S - 1] ?? -Infinity) >= (prev[S - 2] ?? -Infinity) ? S - 1 : S - 2;
  if (!Number.isFinite(prev[s])) return [];
  const starts = path.map(() => -1),
    ends = path.map(() => -1);
  for (let t = T - 1; t >= 0; t--) {
    const i = index[s] ?? -1;
    if (i >= 0) {
      starts[i] = t;
      if (ends[i] === -1) ends[i] = t + 1;
    }
    s -= back[t * S + s] ?? 0;
  }
  return path.map((_, i) => [i, starts[i] ?? -1, ends[i] ?? -1]);
}
export function runEngine(
  input: EngineInput,
  heads: EngineHeads,
  calibration: EngineCalibration,
  context: string,
  optIn: string[] = [],
) {
  const contextCalibration = calibration.contexts[context];
  if (!contextCalibration) throw new Error("calibration_context_missing");
  const cal = contextCalibration;
  if (input.units.length !== input.words.length) throw new Error("invalid_reference");
  for (const head of [heads.log_probs, heads.inter1_log_probs, heads.timing_log_probs])
    if (
      !head ||
      !head.frames ||
      head.classes !== 38 ||
      head.values.length !== head.frames * head.classes
    )
      throw new Error("invalid_heads");
  const path: number[] = [],
    path_word: number[] = [];
  input.units.forEach((id, i) => {
    if (id !== 1) {
      path.push(id);
      path_word.push(input.words[i] ?? -1);
    }
  });
  const A = heads.log_probs,
    B = mergeBar(heads.inter1_log_probs);
  const baseA = ctcLogLik(A, 0, path, 0, A.frames),
    baseB = ctcLogLik(B, 0, path, 0, B.frames);
  if (!Number.isFinite(baseA) || !Number.isFinite(baseB)) throw new Error("unalignable_take");
  const cache = new Map<string, [number, number]>();
  const clip = (n: number) => Math.max(cal.fusion.clip[0], Math.min(cal.fusion.clip[1], n));
  const visible = (status: string | undefined, name: string) =>
    status === "validated" || (status !== "off" && optIn.includes(name));
  function score(
    start: number,
    window: number[],
    alt: ReturnType<typeof alternatives> extends Generator<infer X> ? X : never,
  ): Alternative {
    const full = [
        ...path.slice(0, start),
        ...alt.alternative,
        ...path.slice(start + window.length),
      ],
      key = full.join(",");
    let ll = cache.get(key);
    if (!ll) {
      ll = [ctcLogLik(A, 0, full, 0, A.frames) - baseA, ctcLogLik(B, 0, full, 0, B.frames) - baseB];
      cache.set(key, ll);
    }
    const a = cal.fusion.a[alt.kind] ?? cal.fusion.a["default"];
    if (a === undefined) throw new Error("fusion_missing");
    const fused = a * ll[0] + (1 - a) * ll[1];
    return {
      ...alt,
      llr_log_probs: clip(ll[0]),
      llr_inter1: clip(ll[1]),
      fused: clip(Number.isFinite(fused) ? fused : -30),
    };
  }
  const sites = path.flatMap((id, i) => {
    if (id < 2 || id > 29) return [];
    const next = path[i + 1],
      window = path.slice(i, i + (next !== undefined && vowel(next) ? 2 : 1));
    const classes: Record<string, Alternative> = {};
    for (const alt of alternatives(window)) {
      const val = score(i, window, alt),
        old = classes[alt.kind];
      if (!old || val.fused > old.fused) classes[alt.kind] = val;
    }
    const flagged = Object.fromEntries(
      sets.map((set) => {
        const eligible = calibration.classes.filter((cls) => {
          const v = classes[cls],
            c = cal.sites[cls],
            tau = c?.thresholds[set];
          return v && tau !== undefined && visible(c?.status, cls) && v.fused > tau;
        });
        let best: string | null = null;
        for (const cls of eligible)
          if (
            best === null ||
            (classes[cls]?.fused ?? -Infinity) > (classes[best]?.fused ?? -Infinity)
          )
            best = cls;
        return [set, { classes: eligible, site_class: best }];
      }),
    ) as Record<SitePreset, { classes: string[]; site_class: string | null }>;
    return [{ i, window, word: path_word[i] ?? -1, classes, flagged }];
  });
  const words = [...new Set(path_word)].map((word) => {
    const start = path_word.indexOf(word),
      end = path_word.lastIndexOf(word) + 1,
      window = path.slice(start, end);
    let best: Alternative | null = null;
    for (const alt of alternatives(window)) {
      if (!alt.alternative.length) continue;
      const v = score(start, window, alt);
      if (!best || v.fused > best.fused) best = v;
    }
    const flagged = Object.fromEntries(
      wordSets.map((set) => {
        const tau = cal.word?.presets[set]?.tau,
          floor = cal.word?.floor;
        return [
          set,
          !!best &&
            tau !== undefined &&
            floor !== undefined &&
            visible(cal.word?.status, "word") &&
            best.fused >= Math.max(tau, floor),
        ];
      }),
    ) as Record<WordPreset, boolean>;
    return {
      word,
      fused: best?.fused ?? null,
      label: best?.label ?? null,
      class: best?.kind ?? null,
      alternative: best?.alternative ?? null,
      flagged,
    };
  });
  const spans = timingSpans(heads.timing_log_probs, path, path_word);
  const duration = (i: number) => {
    const span = spans[i];
    return span && span[1] !== undefined && span[2] !== undefined && span[1] >= 0
      ? span[2] - span[1]
      : null;
  };
  const short = path
    .flatMap((id, i) => {
      const d = duration(i);
      return id >= 31 && id <= 33 && d !== null ? [d] : [];
    })
    .sort((a, b) => a - b);
  const mid = Math.floor(short.length / 2),
    median = short.length
      ? short.length % 2
        ? (short[mid] ?? null)
        : ((short[mid - 1] ?? 0) + (short[mid] ?? 0)) / 2
      : null;
  const lengths = new Map(input.lengthening.map((x) => [x.unit, { ...x, aared_at_stop: false }]));
  const i = path.length - 2,
    id = path[i],
    last = path[i + 1];
  if (
    id !== undefined &&
    id >= 34 &&
    id <= 36 &&
    last !== undefined &&
    last >= 2 &&
    last <= 29 &&
    path_word[i] === path_word[path.length - 1] &&
    (!lengths.has(i) || lengths.get(i)?.class === "fixed2")
  )
    lengths.set(i, { unit: i, class: "free", scoring: [2, 4, 6], aared_at_stop: true });
  const madd = {
    short_vowel_median_frames: median,
    items: [...lengths.values()]
      .sort((a, b) => a.unit - b.unit)
      .map((entry) => {
        const d = duration(entry.unit),
          ratio =
            median !== null && median > 0 && short.length >= cal.madd.min_short_vowels && d !== null
              ? d / median
              : null;
        const count: Record<string, number | null> = {},
          flagged: Record<string, boolean> = {};
        for (const set of durationSets) {
          const cuts =
            cal.madd.preset_cuts?.[set]?.[entry.class] ??
            cal.madd.cuts[entry.class] ??
            cal.madd.preset_cuts?.[set]?.["free"] ??
            cal.madd.cuts["free"];
          const lower = cuts?.["2|4"],
            upper = cuts?.["4|6"];
          const n =
            ratio === null || typeof lower !== "number" || typeof upper !== "number"
              ? null
              : ratio < lower
                ? 2
                : ratio < Math.max(lower, upper)
                  ? 4
                  : 6;
          count[set] = n;
          flagged[set] =
            n !== null &&
            !entry.scoring.includes(n) &&
            visible(cal.madd.status, "madd") &&
            (entry.class !== "lazim" ||
              visible(String(cal.madd.cuts["lazim"]?.["status"]), "lazim"));
        }
        return {
          i: entry.unit,
          class: entry.class,
          scoring: entry.scoring,
          aared_at_stop: entry.aared_at_stop,
          ratio,
          count,
          flagged,
        };
      }),
  };
  function mean(head: Posteriors | undefined, start: number, end: number, classes: number[]) {
    if (!head || start >= head.frames || start < 0) return null;
    end = Math.min(end, head.frames);
    if (end <= start) return null;
    let sum = 0;
    for (let t = start; t < end; t++)
      for (const c of classes) sum += head.values[t * head.classes + c] ?? 0;
    return sum / (end - start);
  }
  const qalqalah = path.flatMap((id, i) => {
    const next = path[i + 1];
    if (![3, 6, 9, 17, 22].includes(id) || (next !== undefined && vowel(next))) return [];
    const span = spans[i],
      end = span?.[2];
    const p_burst = end === undefined ? null : mean(heads.attr_qalqalah, end + 2, end + 14, [1, 2]);
    return [
      {
        i,
        p_burst,
        flagged: Object.fromEntries(
          durationSets.map((set) => [
            set,
            p_burst !== null &&
              visible(cal.qalqalah.status, "qalqalah") &&
              p_burst < (cal.qalqalah.preset_tau?.[set] ?? cal.qalqalah.tau),
          ]),
        ),
      },
    ];
  });
  const gemination = input.geminate.map((i) => {
    const span = spans[i],
      start = span?.[1],
      end = span?.[2];
    const p_held =
      start === undefined || end === undefined
        ? null
        : mean(heads.gem, start, Math.max(start + 1, end), [1]);
    return {
      i,
      p_held,
      flagged: Object.fromEntries(
        durationSets.map((set) => [
          set,
          p_held !== null &&
            visible(cal.gemination.status, "gemination") &&
            p_held < (cal.gemination.preset_tau?.[set] ?? cal.gemination.tau),
        ]),
      ),
    };
  });
  const must_flag = Object.fromEntries(
    sets.map((set) => [
      set,
      sites.flatMap((site) => {
        const cls = site.flagged[set].site_class;
        return cls === null ? [] : [[site.i, cls]];
      }),
    ]),
  );
  return { path, path_word, sites, words, spans, madd, qalqalah, gemination, must_flag };
}
export type EngineResult = ReturnType<typeof runEngine>;
