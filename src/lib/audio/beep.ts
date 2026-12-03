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
    if (context.state !== "running") void context.resume();
  } catch {
    /* no sound available */
  }
}

/** The state of the browser's audio (`running` is the only one that plays), for showing why there is no sound. */
export function beepState(): string {
  return context ? context.state : "none";
}

/** Plays the warning sound (and a short vibration where the device has one). False when it could not start. */
export function playBeep(): boolean {
  try {
    const ctx = context;
    if (!ctx) return false;
    const play = () => {
      const now = ctx.currentTime;
      const tone = ctx.createOscillator();
      const volume = ctx.createGain();
      tone.type = "sine";
      tone.frequency.setValueAtTime(440, now);
      tone.frequency.linearRampToValueAtTime(330, now + 0.26);
      volume.gain.setValueAtTime(0.0001, now);
      volume.gain.exponentialRampToValueAtTime(0.4, now + 0.03);
      volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
      tone.connect(volume).connect(ctx.destination);
      tone.start(now);
      tone.stop(now + 0.32);
    };
    // The phone can pause the audio while the microphone opens; wake it before playing.
    if (ctx.state === "running") play();
    else void ctx.resume().then(play, () => undefined);
    navigator.vibrate?.(80);
    return true;
  } catch {
    return false;
  }
}
