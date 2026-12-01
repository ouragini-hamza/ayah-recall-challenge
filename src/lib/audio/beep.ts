/** A short, soft sound that tells the learner a word was said wrongly. Sound is optional: any failure is ignored. */
let context: AudioContext | null = null;

/** Call from a click or tap, so the browser allows the sound later. */
export function primeBeep(): void {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    context ??= new Ctor();
    if (context.state === "suspended") void context.resume();
  } catch {
    /* no sound available */
  }
}

export function playBeep(): void {
  try {
    const ctx = context;
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const tone = ctx.createOscillator();
    const volume = ctx.createGain();
    tone.type = "sine";
    tone.frequency.setValueAtTime(392, now);
    tone.frequency.linearRampToValueAtTime(311, now + 0.2);
    volume.gain.setValueAtTime(0.0001, now);
    volume.gain.exponentialRampToValueAtTime(0.07, now + 0.03);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    tone.connect(volume).connect(ctx.destination);
    tone.start(now);
    tone.stop(now + 0.26);
  } catch {
    /* no sound available */
  }
}
