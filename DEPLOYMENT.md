# POSTL Deployment

## Supported production model

Recommended:

- Frontend: Vercel, Netlify static hosting, Firebase Hosting, or any static host.
- Backend: persistent Node host such as Render, Railway, Fly.io, Cloud Run, or VPS.
- AI: OpenRouter through the backend only, restricted to administrator-allowlisted zero-price models. Ollama is local development only.
- Data/auth: Firebase Auth and Firestore.

## Production OpenRouter free-model activation

POSTL production uses the provider-agnostic backend with OpenRouter as the only production AI provider. Do not put `OPENROUTER_API_KEY` in Vite, Vercel frontend variables, source files, logs, fixtures, or `render.yaml`. Store it only as a secret backend environment variable named `OPENROUTER_API_KEY`.

Required Render backend variables:

- `NODE_ENV=production`
- `ALLOWED_ORIGINS=https://postl.vercel.app`
- `AI_PRIMARY_PROVIDER=openrouter`
- `AI_FALLBACK_PROVIDERS=`
- `ALLOW_PAID_AI_MODELS=false`
- `OPENROUTER_API_KEY` secret only
- `OPENROUTER_FREE_MODELS` comma-separated administrator allowlist of verified zero-price OpenRouter model IDs
- `OPENROUTER_HTTP_REFERER=https://postl.vercel.app`
- `OPENROUTER_APP_TITLE=POSTL`
- `PROVIDER_TIMEOUT_MS=45000`
- `OPENROUTER_CATALOG_TTL_MS=600000`
- `OPENROUTER_MAX_MODEL_ATTEMPTS=3`
- `MAX_OUTPUT_TOKENS=450`
- `MAX_PROMPT_LENGTH=12000`
- `PROVIDER_CONCURRENCY=1`
- `USER_DAILY_GENERATION_LIMIT=25`
- `USER_DAILY_REPURPOSE_LIMIT=10`
- Optional per-user burst limits (defaults shown): `AI_USER_RATE_WINDOW_MS=60000`, `AI_USER_RATE_MAX=6` (shared by `/generate-post` and `/repurpose`), `VOICE_PROFILE_RATE_MAX=20`. These counts live in the backend process's memory: correct on one Render instance, reset on every restart or deploy, and if the service is ever scaled to N instances the effective limit becomes N times higher. A shared store (Firestore or Redis) would be needed then. They are separate from the daily quota above.
- Firebase Admin credentials for project `postl-0` via `FIREBASE_SERVICE_ACCOUNT_JSON`, or `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`.
- `FIREBASE_FIRESTORE_DATABASE_ID=(default)` unless the project uses a named Firestore database. This must match the database configured in Firebase/Google Cloud.

Verify the OpenRouter allowlist from a secure backend/admin shell only:

```text
cd backend
# Set OPENROUTER_API_KEY and OPENROUTER_FREE_MODELS in the process environment without printing them.
npm run verify:openrouter-free-models
```

The script calls only the OpenRouter models catalog, prints no key material, and exits nonzero if any configured model is missing, paid, or has unverifiable prompt/completion pricing. Free model availability and limits can change. Update `OPENROUTER_FREE_MODELS` in Render without a code change, then redeploy or restart the backend.

Production verification endpoints:

- `GET https://postl.onrender.com/api/health` is lightweight JSON and does not call OpenRouter.
- `GET https://postl.onrender.com/api/ready` verifies Firebase Admin plus at least one zero-price allowlisted OpenRouter model. It also reports the startup Firestore check (`data.firestore`): one real document read made after the server starts listening, which proves Google accepts the service-account key. A failed check (`status: "error"`, e.g. `UNAUTHENTICATED` from a clock skew or revoked key) makes it return 503; a result older than 10 minutes is re-checked in the background.
- `GET https://postl.onrender.com/api/models` returns friendly POSTL model IDs such as `balanced-cloud`; production must not advertise Ollama.

Set Vercel Production and Preview `VITE_API_BASE_URL` to `https://postl.onrender.com` or `https://postl.onrender.com/api`. The frontend normalizes to exactly one `/api` segment and rejects `/api/api` and localhost production URLs. Redeploy Vercel after changing this value because Vite embeds it at build time.

## Firebase and authentication

The frontend Firebase configuration is public and is not sufficient for server-side token verification or quotas. Production generation must require a Firebase ID token issued by the `postl-0` project and verified by Firebase Admin on the backend. If Firebase Admin credentials are missing, `/api/ready` reports `firebase_admin_not_configured` and protected routes fail closed.

## Security headers and the Content Security Policy (spec 009)

`vercel.json` sets the frontend's headers on every path. HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy` and `Cross-Origin-Opener-Policy` are enforced. The Content Security Policy is sent as **`Content-Security-Policy-Report-Only`** for now: browsers report violations but block nothing, so a missing origin cannot break sign-in. While it is Report-Only, `frame-ancestors` is ignored and `X-Frame-Options: DENY` provides the clickjacking protection.

Reports go to `POST https://postl.onrender.com/api/csp-report` (CSP `report-uri`, plus `report-to csp-endpoint` with the `Reporting-Endpoints` header). The route needs no auth, accepts only `application/csp-report` and `application/reports+json` up to 16 kb, allows 30 reports per minute per IP, and answers 204.

**What to look for in the Render logs:** one JSON line per violation, `"scope":"csp-report","message":"CSP violation"`, with only `violatedDirective`, `effectiveDirective`, `blocked` (an origin, or `inline`/`eval`/`data`/`blob`), `documentPath` (no query string) and `disposition`. No IP, user id or full URL is logged. A `blocked` origin that the app really uses (for example `https://www.google.com` from reCAPTCHA on sign-in) means the policy is missing it: add it to the right directive in `vercel.json` and to `src/config/securityHeaders.test.ts`. Reports from browser extensions (`chrome-extension`, `moz-extension`) or from unrelated origins can be ignored.

**Switching to enforcing**, after a clean report window (no violations from origins the app uses, through sign-in, generation, history, repurpose, brands and exports): in `vercel.json`, rename the header key `Content-Security-Policy-Report-Only` to `Content-Security-Policy`, keeping the value. Update the Report-Only assertions in `src/config/securityHeaders.test.ts`, run the gate, and push. Keep `report-uri` and `report-to` so blocked requests are still reported. To roll back, revert that one commit.

Test the headers locally with `npm run preview:headers` (stop the dev server on port 3005 first). It builds a production bundle that calls same-origin `/api`, and serves it on `http://127.0.0.1:3005` with every `vercel.json` header except HSTS. Report-Only violations appear in the browser console as `[Report Only] Refused to …`.

## Current limitation

This repository update cannot set Render, Vercel, Firebase Console, or Google Cloud dashboard values because authenticated deployment tooling is not available in this environment. Configure the listed secrets manually, redeploy, then verify `/api/health`, `/api/ready`, and `/api/models`.


## Deployment-routing incident: live Render stale backend

Date: 2026-07-30
Verified repository commit: `a42ffa84715e46effcf3d54959c32ee49a0c28bb`

### Local route contract verified

The current backend starts from `backend/src/server.js`, binds to `process.env.PORT` on `0.0.0.0`, and mounts API routes at exactly one `/api` prefix in production. Local production smoke testing on port 4107 verified:

- `GET /api/health`: HTTP 200, `application/json`, envelope with `data` and `error` fields.
- `GET /api/ready`: HTTP 503 without external secrets, `application/json`, structured `service_not_ready` envelope.
- `GET /api/models`: HTTP 200, `application/json`, envelope with model catalog data.
- `POST /api/generate-post`: HTTP 503 without Firebase Admin, `application/json`, structured `auth_service_unavailable` envelope.
- Unknown `/api/*`: HTTP 404, `application/json`, structured `not_found` envelope with request ID.
- Non-prefixed `/health`, `/ready`, and `/models`: HTTP 404 JSON in production by design.

### Live Render evidence

`https://postl.onrender.com` is not serving the current backend commit. Safe live probes showed:

- `GET /health`: HTTP 200 JSON body shape `status,version,engine`, version `4.0`.
- `GET /api/health`: HTTP 200 JSON body shape `status,version,engine`, version `4.0`.
- `GET /api/models`: HTTP 404 `text/html` Express error page.
- `GET /api/ready`: HTTP 404 `text/html` Express error page.
- `POST /api/generate-post`: HTTP 401 JSON body shape `error` with legacy text `Unauthorized: No token provided`.

These responses do not match current commit `a42ffa8`, which returns JSON envelopes and includes `/api/models` and `/api/ready`. The production HTML 404 is therefore a stale or wrong Render backend deployment, not a current frontend parser bug or provider-architecture issue.

### Required deployment action

Redeploy or recreate the Render backend as a **Web Service** from the latest `origin/main`, root directory `backend`, build command `npm ci && npm run build`, start command `npm run start:prod`, health check path `/api/health`, and public URL used by Vercel as `https://postl.onrender.com` or the new backend service origin. Do not use a Static Site for the backend. Do not deploy the repository root frontend as the backend service. After redeploy, `/api/health` must return the current JSON envelope, `/api/models` must return `balanced-cloud`, and `/api/ready` must report Firebase/OpenRouter readiness.

Render CLI was not installed/authenticated and Vercel CLI was not authenticated in this environment, so the dashboard deployment could not be performed here.
