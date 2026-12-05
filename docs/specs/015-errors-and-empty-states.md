# 015: Errors that say what to do next, and honest empty states

Goal: M2 "Voice first": "empty states and errors that say what to do next". Part fix: three screens say "empty" when loading actually failed.

> **Words and behaviour only.** User-facing names follow spec 021 ("Your Voice", "voice", "Add a voice"; code identifiers and the `brands` collection unchanged). Notices and empty states use the existing styles; M3 restyles them. Campaign items apply to `CampaignForm`, which is visible only with the `campaigns` flag on (spec 022); test them with the flag on.

## Problem

### Errors
- `describeApiError` maps 7 codes (`src/api/client.ts:198-219`); everything else falls through to the server's raw message or "Request failed (code)" (`:217`). Codes the backend sends that reach users unmapped include `ai_provider_unavailable`, `authentication_required`, `auth_service_unavailable`, `context_unavailable`, `brand_not_found` / `campaign_not_found` (from `loadOwned`, `backend/src/controllers/brandVoice.controller.js:25`), `invalid_platform_format`, `validation_error`, `quota_unavailable`, `quota_persistence_failed`, `quota_state_invalid`, `voice_profile_unavailable`, `rate_limited` (`backend/src/middleware/rateLimit.js:12`), `payload_too_large`, `malformed_json`, `internal_error`, and the client's own `api_not_configured` and `backend_deployment_invalid` (`client.ts:37`, `:58-71`).
- Several mapped messages say what happened but not what to do: "The AI engine is busy right now" (`:206`) does not say for how long, though `ai_busy` carries `retryAfterMs` (`backend/src/services/generation/generation.service.js:106`).
- No error offers an action. A session error says "Sign in again" (`:215`) with no link; a retryable error has no "Try again" button.
- Repurpose's error box is not announced (`src/components/RepurposeStudio.tsx:447-458`, no `role`).

### Failures shown as empty
- Library: a failed Firestore read is only logged (`src/components/PostHistory.tsx:101-103`), then the empty state says "Your content library is empty" (`:555-560`). Untrue.
- Brand: same (`src/components/BrandVoiceForm.tsx:77-78`, then "No profiles yet", `:213`).
- Campaign: same (`src/components/CampaignForm.tsx:85-86`, then "No campaigns yet", `:254`).
- Deletes fail silently: brand (`BrandVoiceForm.tsx:177-178`), campaign (same pattern), and Library removes the card before the delete and never restores it (`PostHistory.tsx:168-174`, bulk `:181-188`).

### Empty states
- Library: "The Canvas Awaits … populate your vault" (`PostHistory.tsx:553-560`): vague, and no way to the Studio.
- Repurpose: "Ready to Transform" with an icon spinning forever (`RepurposeStudio.tsx:514-527`); does not say the 20-word minimum.
- Analytics: counts come from the persisted local store (`src/store/useStore.ts`, read at `src/pages/Dashboard.tsx:37`), so on a new device a user with drafts sees "Nothing to show yet" (`Dashboard.tsx:41-50`). Untrue without "on this device".
- Studio for a user with no voices: the Voice picker is hidden (`src/components/studio/ContextSelector.tsx:109`), so nothing tells them Voice Match exists.
- Campaign: the "New" button looks inert while the list is empty (STATUS.md cycle 6): on stacked layouts the form opens below the fold (`CampaignForm.tsx:207-209`, `:97-102`). Brand has the same layout (`BrandVoiceForm.tsx:186-188`, `:89-94`).

## Change

1. **One error description with a next step.** `describeApiError` returns the same string as today for callers that need one, and a new `explainApiError(err)` returns `{ message, action }`, where `action` is one of `retry` (with optional `afterSeconds`), `sign-in`, `choose-brand`, `edit-brief`, `wait-for-quota`, `contact` (show the request id), or `none`. Every code listed above has a plain message ending in what to do. Examples (the designer owns the final words):
   - `ai_busy`: "The free AI is busy. Try again in 40 s." (from `retryAfterMs`, else "in a minute"), action `retry` after that many seconds.
   - `ai_timeout` / `request_timeout`: "The AI took too long to answer. Try again; a shorter brief can help." `retry`.
   - `brand_not_found`: "That voice was deleted or isn't yours. Choose another in Voice." `choose-brand` (the action id stays; its button says "Choose a voice").
   - `campaign_not_found`: "That campaign was deleted. Generate again without it." `retry` (only reachable with the `campaigns` flag on or from an old tab).
   - `validation_error` / `invalid_platform_format`: names the field from `details` when present. `edit-brief`.
   - `quota_*` other than exceeded: "POSTL couldn't check your daily allowance. Try again in a minute." `retry`.
   - `internal_error` and unknown codes: "Something went wrong on our side. Try again; if it keeps happening, send us this code: <requestId>." `contact`.
   - Never show raw provider text, HTTP status codes or stack traces.
2. **Error notices act.** Studio (both notice spots, `src/components/studio/PostResultView.tsx:502-506`, `:599-603`), first run (spec 019) and Repurpose render one `ErrorNotice` component (`role="alert"`, existing notice styling) with a button for the action: "Try again" (disabled with a countdown until `afterSeconds`), "Sign in again" (to `/login`), "Choose a voice" (focuses the Voice select), or the request id with a Copy button.
3. **Load failures are not empty.** Library, Your Voice and Campaign show "Couldn't load your drafts / voices / campaigns. Check your connection and try again." with a "Try again" button, instead of the empty state, when the read fails. Failed deletes restore the item and show a short notice; Library's optimistic delete is rolled back on failure.
4. **Empty states say what the screen is for and how to fill it**, each with one button:
   - Library: "No drafts yet. Every draft you generate in the Studio is saved here." Button "Go to Studio".
   - Your Voice: "Teach POSTL how you write. Paste 3 of your posts and every draft gets a Voice Match score." Button "Add a voice" (opens the form with focus on the posts field). With the `firstRun` flag on (spec 019), it opens the voice creation flow instead.
   - Campaign (flag `campaigns` on): "Group drafts around a goal, audience and offer." Button "Plan a campaign". "New" and this button open the form, scroll it into view and focus the first field on stacked layouts. Same for Your Voice's "Add a voice" when it opens the form.
   - Analytics: "Nothing counted on this device yet." and, when shown, the stats header says "On this device". Button "Go to Studio".
   - Repurpose: "Paste at least 20 words, pick where it should go, and POSTL rewrites it for each." The icon does not spin.
   - Studio, user with no voices: one line under the context controls: "Add your voice from 3 of your posts to see how close each draft sounds to you." linking to the Your Voice tab (or, with `firstRun` on, to the creation flow).
   - Dashboard passes an `onOpenTab(tabId)` callback (or equivalent) so these buttons switch tabs without a reload.

## Out of scope

- Waits and progress (spec 014); accessibility names and Escape (spec 016).
- Changing backend error codes or messages; this is a client mapping. If the reviewer finds a code that cannot be explained without a backend change, note it for a later spec.
- Sign-up / sign-in page errors (`src/utils/authErrors.ts`), already mapped.
- Persisting Analytics to Firestore.
- Visual design of notices and empty states (M3); the "Your Voice" rename itself (spec 021).

## Flag

none.

## Acceptance criteria

1. Unit test (`src/api/client.test.ts`): for every code listed in Problem, `explainApiError` returns a non-empty message that does not contain the raw code, the word "undefined", or "HTTP", and a defined `action`. `ai_busy` with `details.retryAfterMs: 40000` → message contains "40 s", action `retry` with `afterSeconds: 40`. An unknown code with request id `abc` → message contains `abc`, action `contact`. `describeApiError` still returns the existing strings for the 7 already mapped codes (existing tests pass).
2. `GeneratePost` test: a rejected generate with `ai_busy` shows a "Try again" button that is disabled, then enabled after 40 s (fake timers), and pressing it calls `generatePost` again. `auth_invalid_token` shows a "Sign in again" link to `/login`.
3. `PostHistory` test: when the Firestore read rejects, the text "Couldn't load your drafts" and a "Try again" button are shown, and "No drafts yet" is not. A rejected delete puts the card back and shows a notice. Same two tests for `BrandVoiceForm` and `CampaignForm`.
4. Empty-state tests: Library with no posts shows "Go to Studio", and pressing it calls `onOpenTab('generate')`; Analytics with zero generations contains "on this device"; Repurpose's empty state contains "20 words"; Studio with no voices shows the "Add your voice" line; no empty state or error contains the word "brand".
5. `CampaignForm` test: pressing "New" with an empty list renders the form and moves focus to the Name field.
6. Gate: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
7. qa-user, emulated stack (seed user, plus a throwaway `@postl.test` sign-up for the empty states), `VITE_FLAG_CAMPAIGNS=true`, at most 1 generation, at 1280 px and 375 px, screenshots:
   1. Each of Library, Your Voice, Campaign, Analytics and Repurpose: as the throwaway user, the empty states; as the seed user, stop the Firestore emulator (or use offline mode) to see the load-failure state of Library, Your Voice and Campaign (it must not say "empty").
   2. Stop the local backend and press Generate: the notice says the backend can't be reached and what to do; restart it and use "Try again" (1): a draft appears.
   3. Campaign at 375 px: "New" opens the form in view with focus in Name. Save and delete a campaign.
   4. Studio: the Voice line or picker is shown as described.

## Must not break

Sign-in, generation with and without a voice, repurpose, history (saving, favourites, status, delete), voice and campaign saving and deleting. Quota messages keep their reset time (`client.ts:188-196`). No paid credits.

## Amendments (coordinator, 2026-12-05, after review)

1. **`describeApiError` uses `explainApiError`'s wording** instead of keeping its old strings for the seven codes it already mapped (criterion 1). The old `ai_busy` case passed the server's raw message to the user, and the others said "AI engine"; one wording everywhere is clearer and leaks no server text. `src/pages/Account.test.tsx` was updated on purpose. The designer suggested it; the reviewer accepted it on condition it is recorded here.
2. **A 404 page** (`src/pages/NotFound.tsx`) and a catch-all route were added: qa-user found that unknown URLs rendered a blank page, and "errors that say what to do next" covers it. It ships as its own commit. `App.routes.test` covers an unknown path and the `/account` route with its flag off.
3. Setup errors (`backend_configuration_error`, `api_not_configured`) get the `contact` action, not "Try again", and "Copy code" reports a failed clipboard write.
4. Follow-up for the backend (not in this spec): production strips `details`, so `ai_busy` loses `retryAfterMs` and the countdown falls back to "in a minute"; the backend should send `retryAfterSeconds` (spec 014, designed waits).
