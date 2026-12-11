# Qālūn recitation validation

## Current product behaviour

The Qālūn exam path is a **practice and observation mode**, not an automatic correction engine:

- The selected Qālūn printed text, its own ayah numbering and juz boundaries are used.
- The existing recording is passed to TajweedFormer V4 and the model's decoded sounds, timestamps, confidence and raw heads can be inspected and exported as JSON.
- The app does not fetch the Hafs model reference, run the Hafs scorer, apply Hafs calibration thresholds, mark words as wrong or compute an automatic Qālūn score.
- The learner can still listen to their recording, reveal the target passage and use the manual self-assessment.

This separation is intentional. Quran Lab documents that its phonetic reference and calibrated thresholds are for Ḥafṣ ʿan ʿĀṣim, and says another riwāyah must be shown as heard, never flagged. The quran-g2p engine and quran-tajweed-phonetics dataset are likewise explicitly scoped to Ḥafṣ.

## Available Qālūn research data

1. **Qalun Timing** (https://github.com/Jawad18750/qalun-timing) publishes word- and ayah-level timings for complete Qālūn recitations: 16 word-timed reciters, around 1.16 million timed words, and the Libyan Waqf Ministry's 6,214-ayah numbering. The timings are CC BY 4.0 with attribution. Its own documentation says the reported coverage is the aligner's self-report and that there is not yet a hand-timed gold set. These timings are useful for locating words in reference recordings; they are not phoneme transcriptions and cannot by themselves calibrate sound substitutions, madd, ghunnah or shaddah.

2. **Quranic Universal Audio (QUA)** (https://github.com/QUD-Technologies/quranic-universal-audio/releases) publishes recitation audio metadata and aligned word/ayah timings, including Qālūn recitations. Its release notes say “Verified” means automated checks plus manual review of flagged material, not full human review; no recitation is claimed to be 100% correct. Its QUA Dataset License also requires any feature built on the dataset to remain fully available without charge and prohibits republishing the dataset or audio. Do not copy its audio or text assets into this repository.

3. **Quran Lab reference** (https://github.com/Quran-Lab/quran-g2p) is a carefully reviewed phonetic/tajweed reference, but its published scope is Ḥafṣ via ṭarīq al-Shāṭibiyyah. It is not a Qālūn G2P reference and must not be relabelled as one.

3. **Mathani-Ayat Qālūn reciter dataset** (https://huggingface.co/datasets/Mathani-Ayat/qaloon-reciter-dataset) is a newly identified research corpus with labelled clips for al-Fātiḥah and Juzʾ ʿAmma, multiple reciters, and metadata including source text, audio hashes, timing/alignment status and quality flags. It is useful as a candidate evaluation inventory, but its own terms say source recording rights are not established and it is a private team working dataset. Do not download it into this app, commit its audio/transcripts, redistribute it, or treat its machine-derived labels/timings as expert-verified phoneme ground truth. Any use must first be separately authorized by the dataset owner and the original recording rights holders. Its metadata can guide a future consented, local-only evaluation, not a production calibration by itself.

## Work required before automatic Qālūn correction

1. Pin one exact Qālūn mushaf edition and its word/ayah coordinates. The app currently uses Quran.ws / King Fahd Complex text; any corpus using Libyan Waqf Ministry numbering must be mapped explicitly, never by assuming the Hafs ayah index is identical.
2. Build a Qālūn-specific phonetic reference: each word mapped to the TajweedFormer token vocabulary, with all permitted transmitted variants represented as alternatives. Have the rules and sample transcriptions reviewed by qualified Qālūn reciters / Qirāʾāt specialists. A word timing file is not enough.
3. Assemble reference recordings from multiple qualified Qālūn reciters. Keep audio rights and consent separate from timing-data rights. Split training/calibration and held-out evaluation by reciter, not by random clips from the same voice.
4. Run V4 on complete recordings using session.finish() and the documented heads. Measure whether V4 actually recognises Qālūn phonemes; if the model systematically confuses a valid Qālūn wajh with Hafs, do not attempt to hide that with a threshold.
5. Fit thresholds only on correct Qālūn recordings, then measure false flags on held-out correct reciters and sensitivity on expert-labelled mistakes. Publish per-class results and disable classes that do not meet the agreed false-positive target.
6. Only then add a separate Qālūn scorer and enable correction marks. Never reuse model.calibration or model.reference from the Hafs release.

## Acceptance gates

- No automatic Qālūn flag until a Qālūn-specific phone reference is reviewed.
- No class (letters, vowel length, gemination, ghunnah, qalqalah) is enabled without a held-out false-positive measurement.
- A human reviewer can trace every expected phone to the Qālūn printed word and the applicable transmitted wajh.
- Tests cover legal variants, waqf/wasl, word boundaries, ayah numbering and reciter-held-out recordings.
- The UI always distinguishes model observations from verified corrections.

## Sources

- Quran Lab, The reference: phonetics and tajweed rulings: https://sdk.quranlab.ai/docs/reference
- Quran Lab, Your feedback engine: https://sdk.quranlab.ai/docs/ar/engine
- Qalun Timing documentation: https://qalun-timing.abdeljawad.com/docs/
- QUA release and licence: https://github.com/QUD-Technologies/quranic-universal-audio/releases

## Additional G2P search (2026-12-11)

A search for an existing Qālūn phonemizer found no ready-to-use, reviewed Qālūn G2P corpus that can be connected to V4:

- **Quran.ws / quran-text** is the right source for the printed Qālūn text. It publishes seven source-verified printed riwāyāt, including Qālūn, with edition-specific ayah numbering and shared word identities. The app already fetches the selected edition from this service in `src/lib/quran/service.ts`; do not create a second text source or convert Hafs text into Qālūn.
- **QUD-Technologies/quranic-phonemizer** is an MIT-licensed phonemizer for Hafs and Warsh. Its README explicitly lists Qālūn as future work, so it is not a Qālūn implementation today. It may be studied as an engineering reference, but its Hafs/Warsh outputs must not be relabelled as Qālūn.
- **Quran Lab quran-g2p** is a specification-first, reviewed Hafs engine. Its published scope is Hafs only; its reference vocabulary and rulings cannot be treated as Qālūn.
- **Qirāʾāt Uṣūl references** provide useful Qālūn-specific rules and examples (including munfaṣil 2/4, ṣilat mīm al-jamʿ, and hamza facilitation), but a prose rule guide is not a complete per-word, per-phone reference and does not supply V4 token IDs.
- **Qālūn Timing / QUA** can help locate words in audio, but word-level timestamps are not phoneme labels and cannot validate consonant substitutions or tajweed-head thresholds.

### Concrete implementation boundary

The existing app already has the two halves that can be reused once the missing reference exists:

1. Quran.ws supplies the exact selected Qālūn ayah text and edition-specific numbering.
2. `unit-diff.ts` and `live-judge.ts` already align V4 token IDs to expected per-word units and produce the live evidence contract.

The missing middle is a Qālūn-specific, per-word phonetic reference that maps the selected Qālūn text to the exact 38-token V4 alphabet, including legal alternative readings. It must be generated from a documented Qālūn phonemizer and reviewed by qualified Qālūn readers. The current `QalunLiveRound` now adds a provisional word-text candidate list, but it still does not feed Hafs units to the judge or issue confirmed corrections.

Do not create a hand-written letter-to-token shortcut and call it a phonetic reference: it would miss context-dependent rules (hamza facilitation, plural mīm and hāʾ al-kināyah connection, assimilation, waqf/wasl, and permitted madd variants). Do not paint those differences red.

### Next engineering steps

1. Pin the exact Qālūn route/tarīq and the learner's consistent wajh profile (or explicitly accept the full set of transmitted alternatives).
2. Implement a separate Qālūn G2P layer with provenance for every transformation and an explicit variant lattice; no silent single-choice defaults for free-choice positions.
3. Convert the generated phone sequence to V4 token IDs and fail closed if a required phone is absent from the 38-token model vocabulary.
4. Add golden tests for every Qālūn-specific rule and its exceptions, plus whole-Qur'an deterministic corpus checks.
5. Obtain qualified review of the rule register and a reciter-held-out audio evaluation set. Measure false flags before enabling any live red mark.
6. Connect the reviewed reference to `judgeLive` through a Qālūn-specific calibration path. Keep the Hafs reference and calibration completely separate.
