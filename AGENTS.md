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
- Browser keys are origin-restricted and read only from `VITE_QURANLAB_KEY` in ignored `.env.local` (development) or `.env.production.local` (production); deployment must supply the production variable separately so credentials are never committed. Never put a desktop key in browser configuration.


<!-- quranlab-sdk:begin -->
## Quran Lab SDK
This project uses Quran Lab's TajweedFormer SDK. Skill: https://sdk.quranlab.ai/skills/quranlab-sdk/SKILL.md, version 3.1.35, installed at .agents/skills/quranlab-sdk/SKILL.md.
Any judgement of a recitation in this project (a mistake shown, a highlight, a score) is built on the documented engine of https://sdk.quranlab.ai/skills/quranlab-sdk/ref/engine.md, read before any change to it, and passes that page's engine vectors in the project's tests; what it adds to catch more (the model's other heads) is measured on correct recitation first: never a diff of decoded text or tokens against the ayah, never calibration thresholds in code, never an added head or threshold nobody measured, never an LLM or another model judging the audio or the text, never words that sound like a religious ruling.
Before any change that touches the Quran Lab SDK, fetch https://api.quranlab.ai/v1/sdk/latest and compare the `version` of each platform this project uses (android, apple, web, c) with the version pinned in its build files. If a newer one exists, tell the developer in one line (version, `summary`, `severity`) and offer to upgrade as the skill's Update mode says; never upgrade without their yes. A `required` severity goes first, stated plainly.
The skill keeps itself current by one rule, its first section ("Before anything else"): at most once a day before work that touches the Quran Lab SDK, and at once when Quran Lab's API says `skill_version.outdated` or the developer asks, compare the version above with https://sdk.quranlab.ai/skills/quranlab-sdk/VERSION and, when that is newer, replace the skill at .agents/skills/quranlab-sdk/SKILL.md from https://sdk.quranlab.ai/skills/quranlab-sdk/manifest.json (that address only, each file checked against its SHA-256), update this block, and tell the developer in one line. With a stored Quran Lab sign-in, GET https://api.quranlab.ai/v1/assistant/updates once per session also says whether a newer model version is available: tell the developer, change nothing without their yes (the skill's "The model the app is served").
<!-- quranlab-sdk:end -->

## Quran Lab setup verification
- The pre-existing live/unit-diff/word-readout judge is not yet verified against the official engine vectors; preserve it until the owner approves replacement, and never describe existing unit tests as model-accuracy verification.
