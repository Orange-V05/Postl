# 018: Watch your voice profile form as you paste

Goal: M2 "Voice first": "paste 3 posts → the voice profile appears". This spec builds the profile preview and fixes how posts are counted; spec 019 puts it in the "Your Voice" creation flow, which is also first run.

> **Data and words, current look.** The preview's content, numbers and announcements are decided here and rendered with existing tokens and classes. No animation or new visual treatment; M3 styles it. User-facing names follow spec 021 ("voice"; the `brands` collection and code names unchanged).

## Problem

1. **The profile is invisible until after saving, and then it is one line.** The brand form's Sample Content field is a plain textarea (`src/components/BrandVoiceForm.tsx:343-350`). After saving, the card says "Voice profile: N samples, medium confidence" (`:247-250`). The engine measures 12 features and finds signature words (`backend/src/services/voice/voiceProfile.js:34-59`, `:80-87`), and the compile endpoint returns only `sampleCount`, `confidence` and 8 signature words (`backend/src/services/voice/brandVoice.service.js:42-50`). None of what makes the profile *theirs* is shown.
2. **The brand form shows a fake analysis.** `analyzeVoice` (`BrandVoiceForm.tsx:50-58`) labels any sample over 80 words "detailed, context-rich" and anything else "concise", saves it as `voiceAnalysis` (`:146`), and calls it "Heuristic draft only". It is unrelated to the real engine and nothing reads it in the UI or the backend prompt path. It should not exist next to a real profile.
3. **Posts with paragraphs are counted as several posts.** `splitSamples` splits on `---`/`###` lines **and** on any blank line (`voiceProfile.js:11-16`). A LinkedIn post with four paragraphs becomes four "samples". Three such posts give a profile that says 12 samples and "high confidence" (`:106`: 8+ is high), which is untrue, and per-post features (length, hashtags per post) are measured per paragraph. The form's hint invites this ("separated by a blank line", `BrandVoiceForm.tsx:47`).
4. **The browser cannot run the engine.** It lives only in `backend/`. Live feedback would need one request per keystroke, or a second copy of the engine that could drift from the one that scores drafts.

## Change

### Engine (one commit)
- `splitSamples`: when the text contains at least one separator line (`---` or `###` on its own line), posts are separated **only** by separator lines; blank lines inside a post stay inside it. Without any separator line, behaviour is exactly as today (blank lines separate posts), so brands written to the current hint are unchanged.
- Bump `VOICE_PROFILE_VERSION` to `'voice-v1'` (`voiceProfile.js:8`), so stored profiles are recompiled on next use (`brandVoice.service.js:33-39` already does this when the version differs).
- Export a `describeProfile(profile)` helper that returns display-ready traits for a chosen subset of features, each `{ key, label, value, unit }` with values rounded as `scoreVoiceMatch` rounds them (`voiceProfile.js:114`): sentence length, reading ease, length, line breaks, emoji, questions, "I / my", "we / our", "you / your", contractions, hashtags. Labels and units come from `FEATURES` (`:62-75`), not new text.

### The same engine in the browser (same commit)
- The frontend imports the engine from `backend/src/services/voice/voiceProfile.js` (it is plain ES with no imports; Vercel builds from the repo root, `vercel.json`, and Render builds only `backend/`, `render.yaml`). Types come from a `voiceProfile.d.ts` beside it or a typed wrapper in `src/lib/voiceEngine.ts`; `npx tsc --noEmit -p .` and `npm run build` must pass. There is one copy of the engine.
- `\p{Extended_Pictographic}` (`:6`) is supported by every browser Vite targets; note it in the PR if the build complains.

### Preview component (one commit)
- `src/components/voice/VoiceProfilePreview.tsx` takes the posts (an array of strings) and shows, recomputed as the user types (debounced ~150 ms; no network):
  - **Posts read:** "3 posts read" using `splitSamples` on what will be saved, so the number is what the server will count. A post under 20 characters is shown as "too short to read yet" (the engine's minimum, `:15`).
  - **Confidence:** the engine's level in words, with what it means: "Medium: 3–7 posts. Add 5 more for high." (thresholds from `:106`).
  - **Signature words:** words that appear in 2 or more posts (`:80-87`), up to 8, explained as "words you use in more than one post". With none yet: "Appears when two posts share a word."
  - **Measured traits:** 4–6 rows from `describeProfile`, each "Sentence length: 9.4 words per sentence". Rows appear as soon as there is one readable post and update in place (no animation in M2). No adjectives or comparisons to other people's writing (there is no reference data); only the user's own numbers and units.
  - A footer: "This is how POSTL measures your style. It does not judge quality and does not predict reach or engagement."
  - An `aria-live="polite"` region announces only "N posts read, <confidence> confidence" when that changes, not every value.
- **Your Voice form** (`BrandVoiceForm`, used to edit a voice): below the posts field (Sample Content), the preview for the textarea's posts (split with `splitSamples`). The hint becomes "Paste 3–10 of your posts. Put a line with --- between posts." `analyzeVoice` and the `voiceAnalysis` field are removed from new saves (existing documents keep theirs; nothing reads it), together with its "Heuristic draft only" text.
- **Voice card:** after saving, the card's voice line also lists up to 3 signature words from the compile response (`compileBrandVoice`, `src/api/client.ts:150-155`) or from the stored `voiceProfile.signatureWords` when loaded.

## Out of scope

- The first-run flow (spec 019).
- Any change to features, weights, thresholds or Voice Match scoring.
- Per-trait "typical" ranges or comparisons with other writers.
- Sending the profile to the model (decision log 2026-12-03: it is never sent).
- Removing `voiceAnalysis` from existing Firestore documents.

## Flag

`firstRun` for the preview in the Your Voice form and the card's signature words (frontend: `VITE_FLAG_FIRST_RUN`, read through `src/config/flags.ts`; created by spec 012 or 022, whichever lands first). Off by default. The engine change (`splitSamples`, version bump, `describeProfile`) is not flagged: it fixes a wrong count and changes nothing visible except a more honest sample count.

## Acceptance criteria

1. `node backend/scripts/voice-profile.test.mjs` adds: three posts, each with two paragraphs, joined by `\n---\n` → `splitSamples` returns 3; the same three posts joined only by blank lines → 6 (unchanged behaviour); the existing `---` test (`voice-profile.test.mjs:39`) passes; `compileVoice` of the first input has `sampleCount: 3` and `confidence: 'medium'`; `VOICE_PROFILE_VERSION === 'voice-v1'`; `describeProfile` returns rows whose `value` equals the rounded `features[key].mean`.
2. Backend test: a stored profile with version `voice-v0` is recompiled by `resolveVoiceProfile` (not returned as stored).
3. `node --check backend/src/services/voice/voiceProfile.js`; `cd backend && npm run build`.
4. Frontend unit test: `VoiceProfilePreview` with three 2-paragraph posts shows "3 posts read" and "Medium"; with one post of 10 characters shows "too short"; two posts sharing "shipping" list "shipping" as a signature word; a trait value shown equals the engine's rounded mean for the same input (computed in the test with the imported engine).
5. Parity test: for a fixed set of samples, the browser import's `compileVoice` output deep-equals the backend module's output (same file, so this guards the import path and the build).
6. `BrandVoiceForm` test with the flag on: typing samples shows the preview; the payload sent to `addDoc` has no `voiceAnalysis`; the hint mentions `---`. With the flag off, no preview is rendered and the hint is unchanged.
7. Gate: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
8. qa-user, emulated stack, seed user, flag on (`VITE_FLAG_FIRST_RUN=true`, restart the dev server), no generation, at 1280 px and 375 px, screenshots:
   1. Your Voice → edit the seed voice (or, if spec 019 has landed, "Add a voice" opens the flow; use the form via edit). Paste three of the provided sample posts (qa notes: three LinkedIn-style posts with paragraphs, separated by `---`). The preview shows "3 posts read", "Medium", at least one signature word and 4+ traits, updating as you type; no network request per keystroke (devtools Network).
   2. Save. The card shows "3 samples, medium confidence" and signature words. Generate is not needed.
   3. At 375 px the preview sits below the textarea and fits without horizontal scroll.
   4. Restore the seed voice by re-running `npm run seed:emulator`, or delete any "QA " voice created.

## Must not break

Sign-in, generation with and without a voice (drafts with a voice still get Voice Match; existing profiles recompile once because of the version bump), repurpose, history, voice and campaign saving. The voice profile is still never sent to the model.
