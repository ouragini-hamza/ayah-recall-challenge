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
- Sound-level judging lives in `src/lib/assessment/unit-diff.ts`: it aligns the sounds TajweedFormer heard with the expected units of each ayah (`model.reference.units`) and projects differences onto Uthmani words through `corrections.ts`. It is tested on a real capture (An-Nahl 16:59). Thresholds are not yet calibrated: a differing sound heard below `LOW_CONFIDENCE` is flagged for review. The older speech-to-text word comparison (`word-diff.ts`, `?provider=words`) is a fallback: it cannot catch mistakes the Quran speech model autocorrects.
- One mistake type for the learner: every faulty word is shown the same way (red) with an Expected/Recited popup (`IssueDetail` on the issue). The four `CorrectionCategory` values remain internal to the contract (they pick the Arabic wording) but are never shown as separate types.
- Live rule (`unitDiffToEvidence` with `openEnd`, field `blocked`): a word said wrongly or with a sound missing is not shown; its place stays empty with a red line and one soft sound plays (`src/lib/audio/beep.ts`). The learner may go back, but cannot move on until the next word is said correctly; then the wrong word is shown red. Stray extra sounds and low-confidence faults never hold the learner up.
- Live and final judging share one preset (`LIVE_PRESET`/`WORD_PRESET`); currently the most sensitive, by user choice.
- The first mistake counts: a word read wrongly and then re-read correctly stays wrong (greedy: `prior`; readout: any complete attempt scoring over the threshold).
- Raw model output (`RawObservation`) stays in the live session only and is excluded from local history; the UI offers a JSON download (no audio) for tuning the judge.

- Never infer the model version from the npm SDK version. Display the exact `model.version` returned at runtime. The project is on SDK 4.0.2 (pinned).
- A web key is public by design but origin-restricted. Read it only from `VITE_QURANLAB_KEY`; it lives in the committed `.env` (Lovable requires VITE_ values in .env files, not secrets). Never put a desktop key there.
