# 026: Error tracking with personal data scrubbed
Goal: COMPANY.md "Add soon" item 3 ("Error tracking (frontend and backend), with personal data scrubbed. Same account rule"). It lets us find the failures behind spec 015's "send us this code" messages.

## Problem
- When something breaks for a user, the only trace is a Render log line (`backend/src/middleware/errorHandler.js:33-44`: request id, code, status; stack and details only outside production). Browser-side crashes are caught by `src/components/ErrorBoundary.tsx` and seen by nobody.
- Spec 015's notices ask the user to "send us this code" (`src/api/client.ts:284-297`, `ErrorNotice.tsx:72-76`), but there is no place where that code leads to the error. Render's free logs are short-lived and hard to search.
- Production builds ship no source maps (`vite.config.ts:26`: `sourcemap: mode === 'development'`), so a minified stack trace would be unreadable.

## Change

### Shared rules (frontend and backend)
- **Never sent:** emails, passwords, ID tokens, `Authorization` headers, cookies, request and response bodies, query strings, the brief, draft text, writing samples, voice or campaign fields, feedback text, the uid, any hash of the uid, IP addresses.
- **Kept:** the request id (`x-request-id`; the same id the client makes in `client.ts:39` and the server reuses in `requestId.js`), the API error code, HTTP status, route **template** (e.g. `/api/generate`, never a URL with ids), release (git commit), environment, browser and OS family, the stack trace.
- **Scrubbing** in one `beforeSend` per side, applied to the message, exception values, breadcrumbs, tags and extras:
  - email addresses → `[email]`;
  - JWT-shaped strings (`eyJ…`), `Bearer …`, and strings of 32+ token-like characters → `[token]`;
  - any string over 300 characters → truncated to 300 with `…`;
  - extras and tags limited to an allow-list of keys (`requestId`, `code`, `status`, `route`, `provider`, `retryable`, `component`); everything else dropped;
  - `event.user`, `event.request.data`, `event.request.cookies`, `event.request.query_string` removed; headers reduced to `content-type` and `x-request-id`;
  - breadcrumbs: console breadcrumbs off; fetch/XHR breadcrumbs keep method, status and URL path only; UI click breadcrumbs keep the element role, not its text.
  - The backend reuses the key patterns in `backend/src/utils/logger.js` (`SECRET_KEYS`).
- **Sampling:** errors at 100%, with a cap of 10 events per browser session and server-side dedupe of identical errors per minute; performance tracing **0%**; session replay **off and never enabled** (it would record drafts and samples).
- **Region:** the provider's EU region; IP storage turned off in the project settings (the human's console).
- **SDK settings:** `sendDefaultPii: false`; no user context set anywhere.

### Consent
- Frontend reports are sent **only when the user allowed them**. A second switch, "Error reports", sits next to spec 025's "Usage statistics" in "Your data" and in the same banner as a separate choice, default off, with "No thanks" as easy as "Allow". If spec 025 has not shipped, this spec adds the consent store (`postl:consent`, key `errors`) and a banner with just this choice, using spec 025's rules.
- Backend reports tied to a request are sent only when the request carries `x-postl-diagnostics: 1`, which the client adds only while "Error reports" is allowed. The header is added to CORS `allowedHeaders` (`app.js`). Without it, the error is logged to Render as today and nothing goes to the tracker.
- Server faults with no request (startup Firestore check failure, an unhandled rejection outside a request) are reported without consent. They carry no user data by construction. The privacy policy says so (spec 027; the lawyer confirms).

### Frontend (`src/lib/errorTracking/`)
- A provider-agnostic wrapper: `captureError(error, context)`, `setErrorConsent()`, with adapters like spec 025's (`noop` default, chosen by `VITE_ERROR_TRACKING_PROVIDER`). The SDK is loaded with a dynamic `import()` only after consent, so the bundle for users who decline stays the same.
- Captured: `ErrorBoundary` crashes; unhandled errors and rejections (through the SDK); and API errors whose `explainApiError` action is `contact` (unexpected server or setup problems), tagged with `requestId` and `code`. Expected errors (validation, rate limit, quota, sign-in, `ai_busy`, `ai_timeout`) are **not** captured; they are already explained to the user.
- The `contact` notice keeps showing the code. Its text does not change. Support finds the event by searching the tracker for that request id.

### Backend (`backend/src/services/observability/errorTracking.js`)
- Initialised at startup only when `FLAG_ERROR_TRACKING` is on and the DSN env var is set; otherwise every function is a no-op.
- `errorHandler.js` reports errors with status ≥ 500 and non-`ApiError` exceptions, when the request carries the consent header, tagged with `requestId`, `code`, `status`, the route template (`req.route?.path` joined to the router base) and `provider` if present. 4xx errors are never reported.
- Release = the deployed git commit (Render exposes it as an environment variable; TO CONFIRM the name). No source maps needed: the backend is not minified.

### Source maps, never published
- Production builds use `build.sourcemap: 'hidden'` only when `ERROR_TRACKING_UPLOAD=true`: maps are made but no `//# sourceMappingURL` comment is added.
- A script `scripts/upload-sourcemaps.mjs` uploads `dist/**/*.map` to the tracker for the release, then **deletes them from `dist`**, before the output is served. It runs in the Vercel build (`npm run build` → `vite build && node scripts/upload-sourcemaps.mjs` when the env var is set) or in a GitHub Action. Either needs an upload token stored in Vercel or GitHub settings: **the human's step**. Without the token the script deletes the maps and uploads nothing.
- `.vercelignore` and the build check below make sure no `.map` file is ever served.

## Options (the coordinator researches every "TO CONFIRM"; the human chooses, creates the account and pays any cost)
| Option | EU hosting | Free tier | Cost | Notes |
|---|---|---|---|---|
| Sentry (SaaS, EU data region) | TO CONFIRM (EU region offered) | TO CONFIRM | TO CONFIRM | Most common SDK; has server-side data scrubbing and "prevent storing IP" settings |
| GlitchTip (hosted) | TO CONFIRM | TO CONFIRM | TO CONFIRM | Accepts the Sentry SDK, so the adapter can stay the same |
| GlitchTip or Bugsink, self-hosted on an EU server | Yes (the human's server) | n/a | TO CONFIRM (server cost) | We run updates and backups |
| Better Stack or similar | TO CONFIRM | TO CONFIRM | TO CONFIRM | |

## Out of scope
- Performance monitoring, tracing, session replay, user feedback widgets.
- Alerting rules, on-call, uptime monitoring.
- Changing the user-facing error messages (spec 015).
- Any Render, Vercel or GitHub setting: those are the human's (DSN, upload token, IP storage setting).

## Flag
`errorTracking`: frontend `VITE_FLAG_ERROR_TRACKING`, backend `FLAG_ERROR_TRACKING`. Default off. With it off: no switch, no SDK import, no header, `captureError` is a no-op.

## Acceptance criteria
1. Unit (frontend): `beforeSend` on a fixture event that contains an email, a JWT, an `Authorization` header, a request body, a query string, a 2,000-character draft and a `user` object returns an event with none of them; `requestId` and `code` survive.
2. Unit (backend, `backend/scripts/error-tracking.test.mjs`): the same fixture through the backend scrubber; a 400 `validation_error` is not reported; a 500 with the consent header is reported with `requestId`, the route template and no body; a 500 without the header is not reported.
3. Unit: without consent, `captureError` does not import the SDK (dynamic import mocked and not called); after consent it does; withdrawing consent stops reports and removes the header.
4. Unit: an `ApiClientError` that `explainApiError` maps to `contact` is captured with its request id; `ai_busy`, `quota_exceeded` and `validation_error` are not.
5. Build check: after `npm run build` (with and without `ERROR_TRACKING_UPLOAD`), `dist` contains no `.map` file and no JS file contains `sourceMappingURL`. Added as a test or a script in the gate.
6. `node --check` on every new backend file; full gate in COMPANY.md.
7. Flag off: no switch in "Your data", no `x-postl-diagnostics` header on API calls, the SDK packages are not in the main bundle chunk.
8. qa-user, emulated stack, flag on with the `noop` adapter logging to the console: decline → force an error (stop the backend, generate) → nothing logged as a report. Allow → the same error logs one report whose payload has the request id shown in the notice, and no email, brief or draft text (qa-user searches for them). A forced render crash (dev-only test hook) produces one report.
9. Once the human's account exists: one real test event per side reaches the EU project; the project's IP storage is off; the event is found by searching its request id.

## Must not break
Sign-in, generation with and without a voice, repurpose, history, voice and campaign saving, the existing error notices and their "Copy code" button, CORS for existing headers, and backend start-up when the DSN is missing.
