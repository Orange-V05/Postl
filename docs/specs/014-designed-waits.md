# 014: Designed waits: honest progress on the free tier, and the old draft stays during Regenerate

Goal: M2 "Voice first": "designed waits" (progress and queue position on the free tier). The first draft in first run (spec 019) is a user's first wait, so it must be honest. Includes two fixes found while reading the code (client timeout, repurpose targets silently skipped).

> **Built in the current look.** This spec decides what the wait *says* and how the page *behaves*. The progress block uses existing tokens, classes and the existing notice/loader styles; no new animation, colour or type. M3 restyles it with the new identity.

## Problem

1. **The wait is a spinner and a stopwatch.** Generate shows "Generating… 12.3s" (`src/components/GeneratePost.tsx:493-498`); Repurpose shows "Repurposing… 12.3s" (`src/components/RepurposeStudio.tsx:425-430`). On the free tier the default model `free-cloud` is Pollinations (`backend/src/services/providers/modelRegistry.js:24-31`), which allows one call per 46 s per IP (`backend/src/config/env.js:33`). qa-user measured "Generate 3 variants" at ~88 s and a 2-target repurpose at ~210 s (STATUS.md cycles 4 and 6). The user is not told why, or for how long.
2. **The server already knows the queue.** `runInSlot` computes `projectedWait = max(0, nextSlotAt - now) + pending * cooldown` and rejects when it exceeds `POLLINATIONS_MAX_WAIT_MS` (100 s) (`backend/src/services/providers/pollinations.provider.js:29-31`, `env.js:35`). Nothing exposes it.
3. **Regenerate blanks the draft.** `handleGenerate` clears `result` and `variants` as soon as it starts (`GeneratePost.tsx:212`, `:214`), so the result area falls back to "Your draft will appear here" (`src/components/studio/PostResultView.tsx:340`, `:592-612`) while the new one is written (STATUS.md cycle 4 finding). A failed Regenerate leaves nothing on screen. `resultFor` is also overwritten at the start (`:213`), before anything comes back.
4. **Generate can give up before the server does.** The studio's Generate passes a 60 s client timeout (`GeneratePost.tsx:238`), but the server may queue the call for up to 100 s before a 45 s provider timeout (`env.js:35`, `:55`). When the queue is busy the browser reports "The AI engine took too long" (`src/api/client.ts:201-203`) while the server goes on, saves nothing to the client, and the user retries into a longer queue.
5. **Repurpose to many targets silently loses some.** Repurpose runs all outputs at once (`backend/src/controllers/repurpose.controller.js:26`); each Pollinations call queues, so with an empty queue the 4th call's projected wait is 3 × 46 = 138 s > 100 s and it is rejected. The UI allows up to 6 targets (`RepurposeStudio.tsx:209`) and reports the loss only afterwards as "N of M outputs were skipped" (`:240`).

## Change

### Backend (one commit)
- `pollinations.provider.js`: export `queueSnapshot()` returning `{ waitMs, ahead, cooldownMs, maxWaitMs }`, using exactly the expression at `:30` (`ahead` = `pending`, plus 1 when `nextSlotAt` is in the future). `runInSlot` records how long each call waited for its slot; `generate()` returns it as `queueMs` next to `latencyMs` (`:142-149`), and `latencyMs` keeps meaning the provider call only. Keep the last 10 successful provider latencies in memory; `queueSnapshot()` also returns `recentCallMs` (their median, or `null` with none). No invented numbers: every value is measured or is the existing formula.
- New route `GET /api/generation/estimate?modelId=free-cloud&calls=1` (authenticated, `calls` 1–6). For a model whose provider is Pollinations without a token: `{ known: true, provider: 'pollinations', waitMs, ahead, cooldownMs, maxWaitMs, recentCallMs, calls: [{ index, waitMs, fits }] }`, where call k waits `waitMs + k * cooldownMs` and `fits` is `waitMs + k*cooldownMs <= maxWaitMs`. For any other provider, or Pollinations with a token (cooldown 0): `{ known: false, provider }`. It never reserves quota or touches the queue. `provider.queueMs` passes through to each variant's `provider` in the generate response (`src/api/client.ts:111` gains `queueMs?: number`).
- The snapshot is per server process and per outgoing IP and is shared by every user on it; the response says so in a `scope: 'server'` field, and the UI words it as "the free AI is shared".

### Studio (one commit)
- Before sending, the studio asks for the estimate (Generate: `calls=1`; "Generate 3 variants": `calls=2`; Regenerate: `calls=1`). The estimate call has a 3 s timeout; if it fails or `known: false`, the wait UI shows only the elapsed time and "Writing your draft…", as today.
- While waiting, the result area shows a progress block (role `status`, polite):
  - Known queue with `waitMs > 0`: "Waiting for the free AI (shared): about 40 s, 1 request ahead", counting down from the estimate, then "Writing your draft…" (add "usually about N s" only when `recentCallMs` is not null). Past the estimate: "Taking longer than estimated…". The countdown is labelled as an estimate; no percentage bar.
  - The block includes the elapsed time and a one-line reason the first time a user waits more than 10 s: "POSTL uses free AI models; they answer one request at a time."
- The progress block is one component (`src/components/studio/WaitProgress.tsx` or similar) so first run (spec 019) and Repurpose use the same one.
- **Regenerate and Generate keep the draft on screen** until the new one arrives: the old draft stays, visibly marked as being replaced (an existing opacity utility is enough; M3 may restyle it), with the progress block above it and `aria-busy="true"` on the card; Copy, Export and feedback on it stay usable. `result`, `variants` and `resultFor` are replaced only on success. On failure the old draft stays and the error shows as the existing in-card notice (`PostResultView.tsx:502-506`).
- Client timeout for Generate and Regenerate: `max(60 s, estimate.waitMs + 90 s)`, capped at the 150 s `generatePost` default (`client.ts:138`), instead of a flat 60 s (`GeneratePost.tsx:238`). "Generate 3 variants" keeps the default.
- The time chip (`PostResultView.tsx:369-373`) keeps the wall-clock total; its title becomes "N s waiting for the free AI, M s writing" when `queueMs` is present.

### Repurpose (same commit or a third)
- When targets are selected, Repurpose fetches the estimate (`calls` = number of targets, debounced 500 ms) and, when known, shows under the button: "About N s on the free AI." If some calls would not fit: "The free AI can take K of these now; the other J would be skipped. Pick K or fewer, or run the rest afterwards." The button still works (the user may accept skips).
- While running, the same progress block as the studio, with the last call's estimate as the total.

## Out of scope

- Streaming or server-sent progress events; changing Pollinations' cooldown, cap or concurrency; running repurpose outputs sequentially.
- A Pollinations token, paid models or any Render setting (none needed; the token path already reports `known: false`).
- OpenRouter/Hugging Face waits (not queued by POSTL; `known: false`).
- Keeping Repurpose results across tab switches (RepurposeStudio unmounts, `src/pages/Dashboard.tsx:122-128`); a later spec.
- Error wording (spec 015).
- Visual design of the progress block (M3).

## Flag

none. It changes how existing waits are shown; the estimate route is read-only.

## Acceptance criteria

1. Backend unit test (fake timers, mocked fetch, style of `backend/scripts/generation-strategies.test.mjs`): with an idle queue `queueSnapshot().waitMs === 0`; after one call starts, the snapshot shows `ahead >= 1` and `waitMs` within 1 s of the cooldown; the value equals what `runInSlot` would use (a test with `waitMs > maxWaitMs` gets `fits: false` and `runInSlot` rejects with `provider_rate_limited`). A finished call returns `queueMs >= 0` and `latencyMs` excluding the queue time.
2. Route test: `GET /api/generation/estimate` without a token → 401; with `modelId=free-cloud&calls=4` and an idle queue → `calls[3].fits === false` when `3 * cooldownMs > maxWaitMs`; with a non-Pollinations model id → `{ known: false }`; `calls=0` or `calls=7` → `validation_error`. Calling it does not change `queueSnapshot()`.
3. `node --check` on every changed backend file; `cd backend && npm run build`.
4. `GeneratePost` test with mocked `getEstimate` and `generatePost`: with an estimate of 40 s, 1 ahead, the status region shows "about 40 s" and "1 request ahead"; with `known: false` it shows "Writing your draft" and no "ahead". With a failing estimate request, Generate still calls `generatePost`.
5. `GeneratePost` test: with a draft on screen, pressing ↻ keeps the old draft's text in the document (its container has `aria-busy="true"`) until the mock resolves, then shows the new text; when the mock rejects, the old text is still shown together with a `role="alert"` notice.
6. `GeneratePost` test: Generate's `generatePost` call receives a timeout of `max(60000, waitMs + 90000)` capped at 150000 (e.g. 60000 for an idle queue, 130000 for `waitMs: 40000`).
7. `RepurposeStudio` test: with 4 targets and an estimate whose `calls[3].fits` is false, the text "can take 3 of these now" is shown; with 2 targets it is not.
8. Regression (spec 004): switching variants does not retype (existing `PostResultView` tests), a draft survives Library → Studio (existing `Dashboard` test), Regenerate still sends `fresh: true`.
9. Gate: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
10. qa-user, emulated stack, seed user, model "free-cloud", at most 3 generations and 1 repurpose, at 1280 px and 375 px, screenshots:
    1. Generate (1). Note what the progress block says; immediately press ↻ (2): the first draft stays visible, marked as being replaced, and the block shows a queue estimate of roughly 40–46 s and "1 request ahead" or a countdown; record the estimate and the actual wait from the time chip. The estimate must not be more than 15 s under the real queue wait (record as a finding otherwise).
    2. "Generate 3 variants" (3): the block shows an estimate for 2 calls; the old draft stays visible throughout.
    3. Repurpose: select 4 targets; the warning about skipped targets appears. Select 2 and run (1 repurpose); the block shows an estimate; both outputs come back.
    4. At 375 px the progress block fits without horizontal scroll and does not cover the Generate button.

## Must not break

Sign-in, generation with and without a voice (Voice Match unchanged), "Generate 3 variants" (spec 002), Regenerate's `fresh` (spec 004), repurpose, history (the studio still saves one post per successful Generate, none on failure), voice and campaign saving. No paid credits, no Render settings.
