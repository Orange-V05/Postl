# 002: The result view follows the variant on screen

Goal: fix (M0 "Truthful screens"). Cycle 1 qa-user findings 1-3 (`STATUS.md`, cycle 1, "Findings for later").

## Problem

### 1. "Generate 3 variants" repeats the draft, drops one silently and shows the wrong time

What qa-user saw: 2 variants instead of 3, variant 1 word for word the draft already on screen, and a "22.9s" chip after a wait of about 2 minutes.

**Why variant 1 repeats the draft.**
- "Generate" asks for `variants: 1` (`src/components/GeneratePost.tsx:178`). The server builds that one draft with the first strategy, `VARIANT_STRATEGIES.slice(0, 1)` = Authority / Educational (`backend/src/services/generation/generation.service.js:23`, `contentDefinitions.js:20-24`).
- "Generate 3 variants" asks for `variants: 3` (`GeneratePost.tsx:253`) and gets `slice(0, 3)`. Its first strategy is Authority again. The prompt does not depend on the variant count (`promptBuilder.js:37-67`; the only per-variant line is `:67`), so the server sends the provider a request identical to the earlier one, byte for byte: same prompt, model and temperature, and no seed (`pollinations.provider.js:63-72`).
- **POSTL's own response cache is not the cause.** The cache key hashes the whole request, including `variants` (`generation.service.js:53`, `cache.service.js:6-8`; the request spreads the validated body, `generation.controller.js:47-52`), so a `variants: 1` key and a `variants: 3` key are different. The identical text came from the provider answering an identical request. Pollinations is believed to cache identical requests, but that has not been checked here. Either way, the root cause is in our code: "more variants" spends one of its three provider calls asking again for the draft already on screen.

**Why only 2 came back.**
- Without a token, Pollinations accepts one call per IP every 46 s (`backend/src/config/env.js:33`), and POSTL queues the calls itself. `runInSlot` predicts the wait as the cooldown left over from the previous call plus 46 s for each call already queued, and rejects at once if that is over `POLLINATIONS_MAX_WAIT_MS` = 100 s (`pollinations.provider.js:30-32`, `env.js:35`).
- For the third variant the predicted wait is the leftover cooldown plus 92 s. So if the user presses the button within about 38 s of the previous draft finishing, the third variant is rejected immediately with a non-retryable rate limit (`pollinations.provider.js:19-27`). `generateVariant` turns that into `ai_busy` (`generation.service.js:86-88`), and `Promise.allSettled` quietly drops it (`:26-27`). The response says nothing about the missing draft, and the UI shows "Variant 1 of 2" (`PostResultView.tsx:427-429`).
- The wasted Authority call (above) is what pushes the third variant over the cap. Asking for only the two new strategies gives a predicted wait of at most 46 + 46 = 92 s.

**Why the time was wrong.**
- The chip shows `variants[0].provider.latencyMs` (`GeneratePost.tsx:270-276`, rendered at `PostResultView.tsx:323-327`). That value is measured per call, starting just before the call's own queue slot (`pollinations.provider.js:138-145`). Variant 1 goes first, so its 22.9 s leaves out the 46 s cooldown and call time of every later variant. The HTTP response arrives only after all of them have finished.
- "Generate more" stops waiting after 90 s (`GeneratePost.tsx:256`), but the server can legitimately take up to 100 s in the queue plus 45 s for the call (`env.js:35`, `:55`). The client can therefore give up on a request that is going to succeed. The default in `generatePost` is 150 s (`src/api/client.ts:126`).
- If every new variant fails, the error replaces the draft the user already had (`GeneratePost.tsx:278-281`).

### 2. Framework, Pro Tip, Hashtags and Platform Fit stay on variant 1

- `PostResultView` receives variants as plain strings (`allVariants: string[]`, `PostResultView.tsx:14`) plus `voiceMatches[]` (`:37`). Everything else is in one `strategyBrief` (`:24-31`), which `GeneratePost` fills from `variants[0]` alone (`GeneratePost.tsx:263-269`, and the same at `:193-199`).
- Stats, the character bar and Voice Match use `activeVariant` (`PostResultView.tsx:282-285`), so they update. Platform Fit (`:455-459`), Hashtags (`:472-480`), Framework (`:481-489`) and Pro Tip (`:490-498`) always show variant 1's values.
- `activeVariant` resets only when `result` changes (`:287-290`). Once this spec keeps the current draft as variant 1, `result` would stay the same and the view could stay on an old index.

### 3. The engine chip says "Local" for a cloud provider

- `PostResultView.tsx:317` shows `meta.engine === 'cloud' ? 'Cloud' : 'Local'`. `GeneratePost` sets `engine` to the provider name, such as `'pollinations'` (`GeneratePost.tsx:203`, `:272`), so the chip shows "Local" for every provider.
- Whether a provider is local is already recorded on the server: `metadata.local` is `false` for Pollinations, OpenRouter and Hugging Face and `true` for Ollama (`pollinations.provider.js:113`, `openrouter.provider.js:189`, `huggingface.provider.js:9`, `ollama.provider.js:9`; the model catalog matches, `modelRegistry.js:30,41,52,63`). It is not sent with the draft. The provider that actually wrote a variant can be a fallback rather than the selected model (`generation.service.js:41-46`), so the label has to come from the variant, not from the model picker.

## Change

What the user sees:

1. **"Generate 3 variants" keeps your draft and adds two new ones.** Variant 1 is the draft already on screen, labelled "Your draft". Variants 2 and 3 are new drafts written with the two strategies your draft did not use, each labelled with its strategy (e.g. "Personal Story / Emotional"). The view opens on variant 1. The button appears only when one draft is on screen. To get a fresh set after that, press Generate.
2. **Missing variants are reported.** If fewer drafts come back than were asked for, the view says so next to the variant switcher, with the reason the server gave. Suggested copy (the designer owns the final words): "2 of 3 drafts. One didn't finish: the free AI tier was busy. Try again in a minute." Reasons: `ai_busy` gives "the free AI tier was busy", `ai_timeout` gives "the AI took too long", anything else gives "the AI didn't answer". If no new draft comes back, the draft stays on screen and the error appears as a notice below it instead of replacing it.
3. **The time chip shows how long you waited.** It is the wall-clock time from pressing the button to the result arriving, measured in the browser, for both Generate and Generate 3 variants. It has a tooltip: "Time from pressing the button to the result". Provider `latencyMs` is no longer shown. "Generate 3 variants" uses the default 150 s client timeout instead of 90 s.
4. **Everything about a variant follows the variant on screen.** Switching variants updates the text, stats, character bar, Voice Match, Platform Fit, Hashtags, Framework, Pro Tip, engine chip, Copy and Export together. Best Time is the same for the whole request and stays as it is.
5. **The engine chip is accurate.** It says "Cloud" unless the provider that wrote the variant on screen is local (Ollama), in which case it says "Local". If the information is missing, it says "Cloud".

Implementation notes (not prescriptive beyond this):

- **Backend (minimal, in `generation.service.js` and `generation.schema.js`).** The root cause of finding 1 is server-side: the strategy list always starts at Authority. A frontend-only fix would still spend one of the three calls on a duplicate draft, which is the call that pushes the third over the queue cap.
  - Schema: an optional `strategies` field, an array of unique ids from `VARIANT_STRATEGIES` (`authority`, `story`, `conversion`) with 1 to 3 items. When it is present, it replaces `slice(0, variants)`. When it is absent, behaviour is unchanged, so repurpose (`repurpose.controller.js:34`) and plain Generate are untouched.
  - Each variant gets `strategyId: strategy.id`, and `provider.local: provider.metadata?.local === true` (one line each at `generation.service.js:62-73`).
  - The response gets `failedVariants: [{ strategyId, label, code }]` built from the rejected `allSettled` entries (`:26-28`), and `[]` when nothing failed. Nothing else about the response changes.
  - Cached variants made before this change lack the new fields. The cache is in memory, so restart the dev backend once.
- **Frontend.**
  - `GenerationVariant` and `GenerationResponse` in `src/api/client.ts:91-124` gain the optional fields.
  - `GeneratePost` keeps an array of full variant objects for the result view (content, label, strategyId, framework, tip, hashtags, platformFit, voiceMatch, local), replacing `allVariants`, `voiceMatches` and the per-variant parts of `strategyBrief`. It also keeps a set id, or a counter that changes with each new set, so `PostResultView` can reset `activeVariant` to 0 when a new set arrives.
  - `handleGenerateMore` sends `variants: 2, strategies: [the two ids other than the current draft's strategyId]` (the current draft's id defaults to `authority` when missing) and leaves the timeout at the default.
  - Wall-clock time: `performance.now()` before and after `generatePost`, stored in `elapsedMs`. `meta.elapsedMs` and the `latencyMs`-based values go away.
- Keep to existing classes and tokens. No retheme.
- Suggested commits: (a) backend `strategies`, `strategyId`, `provider.local`, `failedVariants` plus a backend test; (b) the result view takes per-variant objects, and the engine chip; (c) "Generate 3 variants" keeps the draft, reports partial results, keeps the draft on failure, and shows wall-clock time.

## Out of scope

- **Regenerate can return the cached draft.** The ↻ button calls `handleGenerate` (`GeneratePost.tsx:484`). With an unchanged brief, the request is identical, so for an hour the server returns the same draft from its cache (`generation.service.js:53-55`, `env.js:53`). That needs its own small fix spec. After this spec, the time chip will at least show the honest, short wait.
- Sending a seed to Pollinations, or changing the queue, cooldown or `POLLINATIONS_MAX_WAIT_MS`.
- Saving "Generate 3 variants" drafts to History (they are not saved today, and that does not change), and History or Repurpose showing Platform Fit (the next spec).
- QA findings 4-5 (accessible names, Escape on the nav menu, Meridian readout overlap, "on the left" copy).
- Quota: "Generate 3 variants" is still one request, so it still counts as one generation.
- No Render, Firebase, Firestore rules or paid-credit changes.

## Flag

none

## Acceptance criteria

Unit tests mock `generatePost` (frontend) and the provider registry (backend). No real model calls.

1. Backend: `generateContent` with `strategies: ['story', 'conversion']` and a mocked provider returns two variants with `strategyId` `story` and `conversion`, and no prompt sent to the mock contains "Authority / Educational". Without `strategies`, `variants: 1` still produces one `authority` variant (test in `backend/scripts/`, mocking in the style of `generation-voice-match.test.mjs`).
2. Backend: when the mock rejects one of three strategies with `ai_busy`, the response has 2 variants and `failedVariants` = `[{ strategyId, label, code: 'ai_busy' }]` for that strategy. When nothing fails, `failedVariants` is `[]`.
3. Backend: a variant from a provider with `metadata.local: false` has `provider.local === false`, and one with `metadata.local: true` has `provider.local === true`.
4. Backend: the schema rejects `strategies: ['viral']` and `strategies: ['story', 'story']` with `validation_error`, and accepts a body without `strategies`.
5. Frontend `GeneratePost`: after Generate returns one `authority` draft, pressing "Generate 3 variants" calls `generatePost` with `variants: 2` and `strategies: ['story', 'conversion']`, and with no third argument or one of at least 150000. The view then shows "Variant 1 of 3", variant 1's text equals the earlier draft and is labelled "Your draft", and the "Generate 3 variants" button is gone.
6. Frontend: when the mocked response has one new variant and `failedVariants: [{ code: 'ai_busy', ... }]`, the view shows "Variant 1 of 2" and text containing "2 of 3" and "busy".
7. Frontend: when the mocked "Generate 3 variants" call rejects, the earlier draft's text is still on screen and an error notice is shown. The draft text does not start with "AI Engine Error".
8. Frontend: with a mocked response whose `provider.latencyMs` is 22900, delivered after a measured 118 s (mocked `performance.now`), the time chip reads "118.0s" and "22.9s" appears nowhere.
9. Frontend `PostResultView`: given three variants with different framework, tip, hashtags, Platform Fit score and Voice Match score, selecting variant 2 shows only variant 2's values, and none of variant 1's framework, tip, hashtags or scores are in the document. Selecting variant 3 does the same for variant 3.
10. Frontend: the engine chip reads "Cloud" for a variant with `provider: { name: 'pollinations', local: false }` and for one with no `local` field, and reads "Local" only for `local: true`. It changes when switching between a local and a cloud variant.
11. Frontend: when a new set of variants arrives while variant 3 is selected, the view shows variant 1, even if variant 1's text is the same as before.
12. Existing tests still pass unchanged, including the Platform Fit and Voice Match tests in `PostResultView.test.tsx` and the `topic: 'general'` test in `GeneratePost.test.tsx` (update fixtures only where the props change shape). `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node --check` on each changed backend file, and `node backend/scripts/voice-profile.test.mjs` all pass.
13. qa-user, at most 4 generations, signed in, local:
    1. Generate a LinkedIn post without a brand. Note the wait shown on the button's timer. The result chip shows "Cloud" and a time within 2 s of that wait.
    2. Within 10 s, press "Generate 3 variants". The result is either 3 variants, where variant 1 is "Your draft" and matches step 1's text and variants 2 and 3 have different text, or fewer variants with an "N of 3 drafts" message. Step through every variant: Framework, Pro Tip, Hashtags, Platform Fit and the engine chip change with the text (Framework or Pro Tip may match by chance, but they must not always show variant 1's values). The time chip is within 2 s of the observed wait.
    3. Pick a brand with writing samples and Generate. Voice Match shows, and the engine chip says "Cloud".
    4. Repurpose one short note to one output. It works as before.
    Then, with no generation: History lists the step 1 and step 3 posts, and saving and deleting a brand and a campaign still work.

## Must not break

Sign-in, generation with and without a brand (Voice Match on branded drafts), "Generate 3 variants", repurpose (it calls `generateContent` without `strategies` and must behave exactly as before), history (the studio still saves only the Generate draft, with `platformFitScore`), and brand and campaign saving. No paid model credits. Tests use mocks.
