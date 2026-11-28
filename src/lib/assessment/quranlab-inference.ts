import type { TajweedDecoded, TajweedHeads, TajweedSession } from "@quran-lab/tajweedformer";
import type { Ayah } from "@/lib/quran/types";
import { classifyQuranLabError, quranLab, QuranLabFailure, type QuranLabError } from "./quranlab";

export interface RawObservation {
  text: string;
  tokens: TajweedDecoded["tokens"];
  settled: number;
  isFinal: boolean;
  heads: { name: string; frameMs: number; frames: number; classes: number; sample: number[] }[];
  modelVersion: string;
  referenceAvailable: boolean;
  /** Everything needed to judge offline: the model's alphabet, words, per-frame winners, expected units. */
  capture: {
    vocab: (string | null)[];
    blankId: number;
    wordBarId: number;
    words: { index: number; text: string; tokenIds: number[]; confidence: number | null }[];
    frames: [number, number, number][];
    reference: { ayahKey: string; units: number[]; words: number[]; wordCount: number }[] | null;
    referenceError: string | null;
  };
  calibration: { context: string; data: Readonly<Record<string, unknown>> | null } | null;
}

function summarizeHeads(heads: TajweedHeads): RawObservation["heads"] {
  return heads.names.flatMap((name) => {
    const head = heads.get(name);
    return head ? [{ name, frameMs: head.frameMs, frames: head.frames, classes: head.classes, sample: Array.from(head.values.slice(0, 8)) }] : [];
  });
}

let active = false;
/** Decode the ONE existing MediaRecorder recording locally; no second microphone is opened.
 * listen({from: samples}) is the documented own-audio path. No silence cutoff: consume all ayahs.
 */
export async function inferRecording(audio: Blob, signal?: AbortSignal, ayahs: readonly Ayah[] = []): Promise<RawObservation> {
  if (active) throw new QuranLabFailure("inference");
  active = true;
  let session: TajweedSession | null = null;
  let context: AudioContext | null = null;
  let interrupted = false;
  let cancelTask: Promise<void> | null = null;
  const cancel = () => {
    interrupted = true;
    if (session) cancelTask ??= session.cancel().catch(() => undefined);
  };
  const hidden = () => { if (document.hidden) cancel(); };
  const ensureActive = () => { if (interrupted || signal?.aborted || document.hidden) throw new QuranLabFailure("interrupted"); };
  signal?.addEventListener("abort", cancel);
  document.addEventListener("visibilitychange", hidden);
  try {
    ensureActive();
    const model = await quranLab.load();
    ensureActive();
    await quranLab.disableSharing();
    context = new AudioContext();
    const decoded = await context.decodeAudioData(await audio.arrayBuffer());
    ensureActive();
    const mono = new Float32Array(decoded.length);
    for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
      const samples = decoded.getChannelData(channel);
      for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] ?? 0) + (samples[i] ?? 0) / decoded.numberOfChannels;
    }
    await context.close(); context = null;
    session = await model.listen({ from: mono, sampleRate: decoded.sampleRate, pace: "fast", heads: "all" });
    ensureActive();
    let latest: TajweedDecoded | null = null;
    for await (const chunk of session.chunks) { ensureActive(); latest = chunk.decoded; }
    ensureActive();
    const heads = await session.finish();
    ensureActive();
    const result = heads.decoded();
    latest = result ?? latest;
    if (!latest) throw new QuranLabFailure("inference");
    const round = (value: number) => Math.round(value * 1000) / 1000;
    let reference: RawObservation["capture"]["reference"] = null;
    let referenceError: string | null = null;
    if (model.reference && ayahs.length > 0) {
      try {
        await model.reference.fetch();
        reference = [];
        for (const ayah of ayahs) {
          const units = await model.reference.units(ayah.surahNumber, ayah.ayahNumber);
          reference.push({ ayahKey: ayah.key, units: [...units.units], words: [...units.words], wordCount: units.wordCount });
        }
      } catch (error) {
        reference = null;
        referenceError = error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 200) : String(error).slice(0, 200);
      }
    } else if (!model.reference) {
      referenceError = "model.reference is null for this build";
    }
    const capture: RawObservation["capture"] = {
      vocab: Array.from({ length: model.tokens.count }, (_, id) => model.tokens.name(id)),
      blankId: model.tokens.blank,
      wordBarId: model.tokens.wordBar,
      words: latest.words.map((word) => ({ index: word.index, text: word.text, tokenIds: word.tokens.map((token) => token.id), confidence: word.confidence })),
      frames: latest.frames.map((frame) => [frame.top1, round(frame.top1LogProb), round(frame.margin)]),
      reference,
      referenceError,
    };
    return {
      capture,
      text: latest.text, tokens: latest.tokens.map((token) => ({ ...token })), settled: latest.settled, isFinal: latest.isFinal,
      heads: summarizeHeads(heads), modelVersion: model.version, referenceAvailable: model.reference !== null,
      calibration: model.calibration ? { context: model.defaultContext, data: model.calibration.context(model.defaultContext) } : null,
    };
  } catch (error) {
    console.error("[tajweedformer] failed", error);
    const reason: QuranLabError = interrupted ? "interrupted" : error instanceof QuranLabFailure ? error.reason : classifyQuranLabError(error);
    throw new QuranLabFailure(reason);
  } finally {
    if (session) await session.cancel().catch(() => undefined);
    if (context) await context.close().catch(() => undefined);
    await cancelTask;
    signal?.removeEventListener("abort", cancel);
    document.removeEventListener("visibilitychange", hidden);
    active = false;
  }
}