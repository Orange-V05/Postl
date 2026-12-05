# 024: A faster model for the first-run draft
Goal: COMPANY.md "Add soon" item 1 ("A faster model for the first-run draft. Tell the human the cost before enabling anything paid"), serving M2's first-run target "a first draft with Voice Match, within 2 minutes" (spec 019). Depends on spec 019 (the first-run flow; not built yet, only its flag and live preview have shipped: `6cfc9e2`, `9a1d8a4`).

> **Cost rule.** Nothing paid is enabled, configured or bought without the human approving a written cost figure. Steps 1 and 2 below are free. Step 3 needs the human's approval and, for any new provider, the human's account and API key.

## Problem
- Production generates through OpenRouter free models only (`render.yaml`: `AI_PRIMARY_PROVIDER=openrouter`, `AI_FALLBACK_PROVIDERS=""`, `OPENROUTER_FREE_MODELS=meta-llama/llama-3.3-8b-instruct:free,google/gemma-3-27b-it:free,mistralai/mistral-7b-instruct:free`). The code default when no primary is set is Pollinations (`backend/src/config/env.js:109`), whose anonymous tier allows about one request per IP every ~45 s and queues calls (`backend/src/services/providers/pollinations.provider.js:4-6`, `runInSlot`).
- QA runs recorded generations between 3.5 s and 31 s, with one outlier of 82.8 s. A free-model failure can cost a full `PROVIDER_TIMEOUT_MS` (45 s, `render.yaml`) before the next model is tried, and the OpenRouter loop tries up to `OPENROUTER_MAX_MODEL_ATTEMPTS` (3) models (`generation.service.js:66-67`). OpenRouter also re-sends once without JSON mode on a 400 (`openrouter.provider.js`, `send(false)`).
- For a new user this wait sits between "This is your voice" and the first Voice Match: the moment the product proves itself. Today nobody measures it as a distribution; the only number is the result view's time chip (`PostResultView.tsx:381-383`).
- Paid OpenRouter models cannot be enabled selectively today: `ALLOW_PAID_AI_MODELS=true` empties the free list (`modelRegistry.js:13-15`) and disables the OpenRouter provider (`openrouter.provider.js`, `enabled: ... && env.ALLOW_PAID_AI_MODELS === false`). That guard is correct and stays.

## What "faster" means
- **Time to first draft (TTFD):** from the click on "Write my draft" in the first-run flow to the draft text on screen, measured in the browser (`performance.now()` around the `generatePost` call; the same value as the time chip's `elapsedMs`).
- **Server time:** the provider call's `latencyMs` already returned per variant (`generation.service.js`, `provider.latencyMs`), plus total route time.
- **Targets** (the human can change these): **p50 ≤ 8 s, p95 ≤ 20 s**, no run over 45 s, success rate ≥ 95% (a draft, not an error notice), on 40 runs per candidate. The draft must still parse into the post JSON and get a Voice Match score.
- **How it is measured:** a new script `backend/scripts/first-draft-latency.mjs` (free providers only unless a paid key is explicitly passed by the human). It builds the exact first-run prompt with `buildGenerationPrompt` from fixed inputs: the three sample posts from the qa notes as a voice named "My voice", 4 fixed briefs, platforms LinkedIn / X / Instagram with default formats, 1 variant. It calls one candidate (provider + model) 40 times, spaced to respect free-tier limits, and prints p50, p95, max, success rate, median `usage.inputTokens` and `usage.outputTokens`, and the parse-failure count. Results go into this spec's "Measurements" section (appended by the coordinator) and STATUS.md. Run at two times of day, because free queues vary.

## Change

### Step 1 (free, no approval): measure the baseline
The script above, run against the current production configuration (each of the three OpenRouter free models alone, and the chain as configured) and Pollinations anonymous. Record the numbers.

### Step 2 (free, no approval): tune the free path for first run only
Behind `fastFirstRun`, a first-run request (see "Who gets the fast path") uses a first-run profile on the server:
- A shorter per-attempt timeout for first run (`FIRST_RUN_PROVIDER_TIMEOUT_MS`, default 20 s) so a stuck free model fails over sooner, keeping the total under 45 s.
- A first-run model order chosen from the Step 1 measurements (`FIRST_RUN_MODELS`, a comma list of `provider:model` ids that must already be free and allow-listed; anything not verified zero-price by the existing OpenRouter check is refused).
- `MAX_OUTPUT_TOKENS` for first run capped at a measured value that still fits LinkedIn's longest default format (do not lower it below what Step 1's median output needs plus 30%).
Re-measure. If Step 2 meets the targets, stop here; nothing paid is proposed.

### Step 3 (needs the human): a paid fast model, only if Step 2 misses the targets
- The coordinator fills in the options table with researched prices and terms, and the cost formula below with Step 1's measured tokens, and presents: the chosen candidate, the cost per 1,000 first drafts, a monthly ceiling, and the data-retention terms. **The human approves or declines.** Until approval, no paid key is added to Render and no code path can call a paid model.
- If approved: a separate first-run provider entry (`fast-first-run` in `modelRegistry.js`) that is used **only** for first-run requests, never selectable in the Studio, never listed by `/api/models`, and independent of `ALLOW_PAID_AI_MODELS` (which stays `false`). On any error or timeout it falls back to the Step 2 free chain.
- Spend guard: a server-wide daily cap `FAST_FIRST_RUN_DAILY_CAP` (default 0 = off) counted in memory per day; above it, requests use the free chain. Logged as a count only.

### Who gets the fast path
- The client sends `firstRun: true` on the first-run generate call. The server does not trust it alone: it applies the first-run profile only when `brandProfileId` is a voice the user owns (already checked by `generationContext.service.js`) and the user has no earlier fast-path grant. Grants are recorded server-side in a new Admin-only collection `firstRunGrants/{uid}` (`{ uid, grantedAt, provider, model }`). The default-deny rule in `firestore.rules` already blocks client access; **no rules change**.
- `firstRunGrants` is added to the export and delete in `accountData.service.js` (spec 012), so deletion removes it and export shows it.
- Any other request ignores `firstRun` and runs exactly as today.

## Options (the coordinator researches every "TO CONFIRM"; do not guess)
| Option | Free tier | Price per 1M input / output tokens | Expected latency | Data retention, training, EU notes |
|---|---|---|---|---|
| Current: OpenRouter free models (llama-3.3-8b, gemma-3-27b, mistral-7b `:free`) | Yes (existing key) | 0 / 0 | Measured in Step 1 | TO CONFIRM: OpenRouter's logging setting for free endpoints and each upstream host's terms; US company |
| Pollinations, anonymous | Yes, ~1 request / 45 s per IP | 0 / 0 | Measured in Step 1; queueing makes p95 poor under load | TO CONFIRM; request sets `private: true` |
| Pollinations with a token (`POLLINATIONS_TOKEN`) | TO CONFIRM (token needs the human's account) | TO CONFIRM | TO MEASURE | TO CONFIRM |
| OpenRouter paid small model (one fast model chosen by the coordinator) | No | TO CONFIRM (coordinator researches) | TO MEASURE | TO CONFIRM: provider routing, "no training" / zero-retention routing options |
| A dedicated fast-inference provider (for example Groq or Cerebras) | TO CONFIRM | TO CONFIRM (coordinator researches) | TO MEASURE | TO CONFIRM; needs the human's account; US companies, check EU transfer terms |
| An EU-based provider (for example Mistral's own API) | TO CONFIRM | TO CONFIRM (coordinator researches) | TO MEASURE | EU company; TO CONFIRM retention and training terms on free and paid tiers |
| Google Gemini Flash-class model via its API | TO CONFIRM | TO CONFIRM (coordinator researches) | TO MEASURE | TO CONFIRM: free-tier data may be used to improve products; check before any use |

Any option the coordinator adds must fill every column, and must not be one whose free tier trains on prompts unless the human accepts that in writing (the privacy policy, spec 027, would have to say so).

## Cost per 1,000 first drafts (formula for the coordinator)
What a first draft sends (from `promptBuilder.js` and `generationContext.service.js`):
- Fixed template from `buildGenerationPrompt` with first-run inputs: about 2,000–2,500 characters (measure exactly by calling `buildGenerationPrompt` with empty voice fields and an empty brief).
- Voice block: in first run only the name ("My voice") and the writing samples, which are clipped to **1,500 characters** before the prompt (`BRAND_FIELDS.sampleContent`, `generationContext.service.js:18`), plus the wrapper tags: at most about 1,700 characters.
- Brief: at most 2,000 characters (`generation.schema.js:7`); typical first-run briefs are under 200.
- Pollinations adds a ~170-character system message.
- Output: at most `MAX_OUTPUT_TOKENS` = 450 tokens (`render.yaml`).

Formula:
```
I  = median input tokens per call   (from Step 1's usage.inputTokens; rough check: characters / 4)
O  = median output tokens per call  (from Step 1's usage.outputTokens; ≤ 450)
A  = average billed calls per first draft (≥ 1; counts JSON-mode retries and fallbacks the provider bills)
Pin, Pout = price in USD per 1M input / output tokens

Cost per 1,000 first drafts (USD) = 1,000 × A × (I × Pin + O × Pout) / 1,000,000
                                  = A × (I × Pin + O × Pout) / 1,000
```
Bounds to sanity-check the measured numbers: typical I ≈ 1,000 tokens (about 4,000 characters), worst case I ≈ 1,600 tokens (about 6,300 characters); O ≤ 450. So the worst case is **A × (1.6 × Pin + 0.45 × Pout) USD per 1,000 first drafts**. Monthly ceiling = cost per draft × `FAST_FIRST_RUN_DAILY_CAP` × 30.

The coordinator fills: I = ___, O = ___, A = ___, Pin = ___, Pout = ___, cost per 1,000 = ___, proposed daily cap = ___, monthly ceiling = ___.

### Coordinator's price research (2026-12-06, before Step 1)
These are list prices from third-party pricing roundups (CloudZero, major.build and others). Several of them disagree, so each one must be re-read on the provider's own pricing page before anything is proposed to the human. Cost is the worst case from the formula above with A = 1.

| Candidate | Pin / Pout (USD per 1M) | Worst-case cost per 1,000 first drafts | Notes |
|---|---|---|---|
| Groq, Llama 3.1 8B | 0.05 / 0.08 | ≈ $0.12 | Fast inference hardware. One source says Groq moved Llama 3.1 8B and 3.3 70B to "contact sales" in Aug 2026; unconfirmed. US company. |
| Groq, Llama 3.3 70B | 0.59 / 0.79 | ≈ $1.30 | Same caveat. |
| Mistral Small 3.2 (Mistral's API) | 0.08 / 0.20 | ≈ $0.22 | EU company (France). Retention and training terms per tier TO CONFIRM. |
| Mistral Small 4 (Mistral's API) | 0.15 / 0.60 | ≈ $0.51 | EU company. Some pages list it at 0.10 / 0.30 instead. |
| Gemini 3.1 Flash-Lite (Google API, paid tier) | 0.25 / 1.50 | ≈ $1.08 | The free tier may use content to improve Google's products, so not for user text. Google's own page and the roundups disagree on Flash prices. |

So at 1,000 first drafts a month, every candidate costs between about $0.10 and $1.30 a month, before the daily cap. The price is small enough that the choice should come down to measured latency (Step 1 and Step 2 first) and data terms. Mistral is the only EU-based option. Nothing is enabled without the human's approval.

## Out of scope
- Studio generations, variants, repurpose and regenerate: unchanged.
- Streaming the draft (`streamingReady` is false for Pollinations); a later spec if Step 1 shows time to first token matters.
- Changing `ALLOW_PAID_AI_MODELS` or enabling paid models anywhere else.
- Any Render, Vercel or Firebase setting change; any new paid account. Those are the human's (Step 3).
- The critic loop (M4).

## Flag
`fastFirstRun`: frontend `VITE_FLAG_FAST_FIRST_RUN` (sends `firstRun: true` from the first-run flow only), backend `FLAG_FAST_FIRST_RUN` through `backend/src/config/flags.js`. Default off. Step 3's paid entry additionally stays inert while `FAST_FIRST_RUN_DAILY_CAP` is 0.

## Acceptance criteria
1. `node backend/scripts/first-draft-latency.mjs --provider openrouter --model <id> --runs 40` prints p50, p95, max, success rate, median input/output tokens and parse failures; with no paid key it refuses any model not verified zero-price. Step 1 numbers are recorded in this spec and STATUS.md.
2. Unit test (backend): with the flag off, a request with `firstRun: true` builds the same provider calls, timeout and model order as one without it.
3. Unit test: flag on, first-run request from a user with no grant → first-run timeout and `FIRST_RUN_MODELS` order are used, and a `firstRunGrants/{uid}` document is written once; a second first-run request from the same user uses the normal path.
4. Unit test: `firstRun: true` with a `brandProfileId` the user does not own → normal path (and the existing ownership error).
5. Unit test: `FIRST_RUN_MODELS` containing a model not verified free is refused at startup with a clear log, and the normal chain is used.
6. Unit test: with Step 3 built and `FAST_FIRST_RUN_DAILY_CAP=2`, the third first-run request of the day uses the free chain; a paid-call error falls back to the free chain and still returns a draft.
7. `/api/models` output is unchanged with the flag on (the fast entry is never listed).
8. Account export includes `firstRunGrants`; account delete removes it (extend `backend/scripts/account-data.test.mjs` and the emulator test).
9. `node --check` on every touched backend file; the full gate in COMPANY.md.
10. qa-user, emulated stack, `firstRun` and `fastFirstRun` on, free models only: 5 first-run drafts from throwaway users; record each TTFD from the time chip; every one shows a draft and Voice Match. Re-measured p50/p95 recorded against the targets.
11. No paid key appears in `render.yaml`, `.env.example` or any committed file; Step 3 is not started without the human's recorded approval in STATUS.md.

## Must not break
Sign-in, generation with and without a voice in the Studio, "Generate 3 variants", repurpose, history, voice and campaign saving, the first-run flow with `fastFirstRun` off, quotas (a first-run draft still counts as one generation).
