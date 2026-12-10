<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

<!-- LOVABLE:END -->

## Architecture rules

- All Quran text/metadata network access lives in `src/lib/quran/service.ts`; UI never calls the Quran API directly — keeps the text source swappable.
- Range math, validation and random passage selection are pure functions in `src/lib/exam/` with tests in `exam-logic.test.ts` — run them after changing selection rules.
- Recitation scoring goes only through `src/lib/assessment/adapter.ts`; never fabricate transcripts, mistakes or scores in the UI — a real provider must implement `RecitationAssessmentProvider` (call it via a server function if it needs keys).
- UI copy lives in `src/lib/i18n/en.ts` (typed `UiStrings`); add locales with the same shape instead of hardcoding strings.
- Active session state is in-memory React context (`src/lib/session/session-context.tsx`); history persists to localStorage without audio — recordings must never be persisted or uploaded.
- Review text is rendered exactly as returned by the source; only the prompt excerpt may trim (first words, Basmalah prefix skipped).
- Correction mapping lives in `src/lib/assessment/corrections.ts`: accept only provider-aligned evidence for the locked ayah keys and exact source text, revalidate spans before rendering, and fail ambiguous/invalid evidence to Needs review rather than invent judgments.
- The official SDK is dynamically imported from browser user actions through the singleton loader in `quranlab.ts`; disable sharing before takes to preserve audio privacy. SDK 4 always sends anonymous daily counts and durations (never audio or text); it has no analytics switch.
- Post-round inference uses documented `model.listen({ from: monoSamples, sampleRate, pace: 'fast' })` on the existing recording, without silence truncation or a second microphone; it is cancelled by the cancel button or when the round unmounts (not when the tab is merely hidden, because the recording is already complete); playback is retained only in memory.
- Quran Lab is the only speech-recognition model. The app loads it through the browser-only singleton in `quranlab.ts`, disables sharing before a take, and never stores or uploads audio. SDK 4 sends anonymous daily counts and durations; there is no analytics opt-out.
- The project pins `@quran-lab/tajweedformer` to SDK 4.1.0. `model.reference.units(surah, ayah)` is the canonical phonetic alignment reference. Before reading SDK 4.1's `words()`, `crossAyah()`, or `names()`, call `model.reference.fetch()` once; the ~1 MB reference pack is cached by the SDK. `tajweed-reference.ts` captures per-unit gemination, qalqalah, ghunna, tafkheem, madd classes/counts, legal waqf/wasl forms and cross-ayah forms. Treat this as reference expectation data, not evidence that the learner performed the rule.
- Live recognition requests `heads: "all"`. The live alignment compares settled TajweedFormer phoneme tokens with `model.reference.units()` as the learner recites. It may show provisional red word marks for high-confidence substitutions/deletions only after a complete word attempt; include vowel/length differences as provisional phoneme mismatches. Recompute as the settled prefix grows, preserve first-complete-attempt reread semantics, and never block the learner or play an error beep. Every live mark remains review-needed until the whole-sequence engine passes Quran Lab's vector suite; do not call it a validated Tajweed ruling.
- Automatic stopping is allowed only after a complete attempt at the final reference word (`hasCompletedFinalWord`). A partial decode is not completion. If the final word is entirely omitted, the app cannot infer that the learner intended to stop; the manual finish button remains available.
- At finish, call `session.finish()` and use its complete decoded take and heads. Record `session.reportRecited()` only when the selected passage is within one surah; the SDK reporting API accepts one surah at a time.
- `word-readout.ts` is an experimental local-window approximation, not Quran Lab's official feedback engine. It may only produce review candidates. `readCalibration()` must fail closed unless the model's word calibration is explicitly validated and all required thresholds/weights are present. Never substitute hard-coded default thresholds.
- `final-judge.ts` must not turn experimental candidates into confirmed mistakes or accuracy. Until the exact documented whole-sequence engine is ported and passes Quran Lab's published engine-vector suite for the active calibration SHA, final results remain Needs review / unavailable. Do not claim verified Tajweed-rule judgements.
- The speech-to-text word comparison (`word-diff.ts`, `?provider=words`) is an optional fallback and cannot catch mistakes autocorrected by its ASR model.
- Correction mapping lives in `corrections.ts`: accept only provider-aligned evidence for the locked ayah keys and exact source text, revalidate spans before rendering, and fail ambiguous/invalid evidence to Needs review rather than invent judgments.
- One mistake type for the learner: when reliable evidence exists, show the faulty word with Expected/Recited details. Do not present probabilistic model head activation as a religious ruling.
- Diagnostic traces contain no audio. Live traces retain decoded token/frame summaries, all-head metadata and the Tajweed reference snapshot; optional post-round captures may include complete model head arrays for local debugging. Do not persist those raw captures in history.

- Never infer the model version from the npm SDK version. Display the exact `model.version` returned at runtime. The project pins web SDK 4.1.0; keep `package.json` and `bun.lock` in sync by running `bun install`, never by inventing or copying package integrity hashes.
- A web key is public by design but origin-restricted. Read it only from `VITE_QURANLAB_KEY`; configure it in local `.env.local` or the hosting platform's environment settings. Never commit a desktop key or use one in the browser.
