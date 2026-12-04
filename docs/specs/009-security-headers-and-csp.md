# 009: Security headers and a Content Security Policy on Vercel
Goal: M1 "Safe" (COMPANY.md roadmap: "security headers and a Content Security Policy on Vercel").

## Problem
- `vercel.json` sets no headers. It has only build settings and the SPA rewrite `"/(.*)" → /index.html`.
- The backend already sends helmet headers (`backend/src/app.js:22`), but those cover only API responses, not the app shell or JS that Vercel serves.
- Nothing stops the app being framed (clickjacking), and nothing limits where scripts load from or where data can be sent.

**Every external origin the app uses** (grep of `src/`, `index.html` and the built `dist/assets/*.js`):

| Need | Origin | Evidence |
|---|---|---|
| API (Render) | `https://postl.onrender.com` | `VITE_API_BASE_URL` (`src/api/client.ts:30`); host per `DEPLOYMENT.md:50-54`; locally `/api` is proxied to `:4000` (`vite.config.ts:11-13`) |
| Firebase Auth REST | `https://identitytoolkit.googleapis.com`, `https://securetoken.googleapis.com` | in the `firebase-*.js` chunk |
| Auth helper iframe | `https://postl-0.firebaseapp.com` (authDomain, `.env.local`) | only used by popup or redirect sign-in. The app uses email and password (no `signInWithPopup`/`Redirect` in `src/`), but allow it in `frame-src` so a future Google sign-in doesn't silently break |
| Firestore (WebChannel long-poll over HTTPS) | `https://firestore.googleapis.com` | in the chunk; no `wss:` needed |
| Firebase Analytics | `https://firebase.googleapis.com`, `https://firebaseinstallations.googleapis.com`, gtag from `https://www.googletagmanager.com`, beacons to `https://*.google-analytics.com`, `https://*.analytics.google.com`, `https://*.googletagmanager.com` | `src/firebase.ts:21-27` loads Analytics in production builds when `VITE_FIREBASE_MEASUREMENT_ID` is set; it is set in `.env.local`, and presumably in Vercel |
| Fonts | `https://fonts.googleapis.com` (CSS), `https://fonts.gstatic.com` (files) | `index.html:15-17` |
| Images | `'self'`, `data:` (the favicon is a data: SVG, `index.html:14`; the noise texture is a data: SVG, `src/index.css:198`), `blob:` | **no remote images**: `imagePrompt` is text only, and no Pollinations image URL is loaded anywhere in `src/` |
| Downloads | `blob:` (Markdown export `PostResultView.tsx:92`; JSON export in spec 012) | |
| Clipboard | `navigator.clipboard.writeText` (`GeneratePost.tsx:337`, `PostHistory.tsx:135`, `RepurposeStudio.tsx:75`) | Permissions-Policy must allow `clipboard-write` for self |
| Inline styles | framer-motion `AnimatePresence mode="popLayout"` injects a `<style>` element (`PostHistory.tsx:426`) | needs `style-src 'unsafe-inline'`; a nonce is impossible on static hosting |

`dist/index.html` has no inline scripts (Vite emits `<script type="module" src>` only), so `script-src` needs no `'unsafe-inline'` or hashes.

## Change

**Commit 1: headers and CSP in `vercel.json`.** Add `"headers": [{ "source": "/(.*)", "headers": [...] }]` with:
- `Strict-Transport-Security: max-age=63072000; includeSubDomains`. No `preload`: preload is a submission to browsers' lists and needs the human.
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `X-Frame-Options: DENY`, and CSP `frame-ancestors 'none'`.
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-write=(self)`
- `Cross-Origin-Opener-Policy: same-origin-allow-popups`. This keeps any future Firebase popup sign-in working.
- `Content-Security-Policy`, **enforcing**:
  ```
  default-src 'self';
  script-src 'self' https://www.googletagmanager.com;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
  font-src 'self' https://fonts.gstatic.com;
  img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com;
  connect-src 'self' https://postl.onrender.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://firebase.googleapis.com https://firebaseinstallations.googleapis.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com;
  frame-src https://postl-0.firebaseapp.com;
  object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'; worker-src 'self'
  ```
  No `upgrade-insecure-requests`: HSTS already covers production, and the directive would break the local `http://` test below.
- Add `src/config/securityHeaders.test.ts`, a unit test that reads `vercel.json` and checks that every header above is present. It also checks that the CSP contains each origin in the table, and contains no `'unsafe-eval'` and no `'unsafe-inline'` in `script-src`. A later change that drops an origin then fails CI.

**Amended by the coordinator (2026-12-04): ship Report-Only first.** Signed-in flows cannot be tested under the policy without a real account, and a missing origin in an enforcing policy would break sign-in for every user. So the policy ships as `Content-Security-Policy-Report-Only` (same string plus `report-uri https://postl.onrender.com/api/csp-report; report-to csp-endpoint`, with a `Reporting-Endpoints` header). The backend gets `POST /api/csp-report`: no auth, only `application/csp-report` and `application/reports+json`, 16 kb, rate-limited per IP, one log line per report with directive, effective directive, blocked origin or keyword, document path and disposition, and 204. Every other header is enforced; `X-Frame-Options: DENY` covers clickjacking while `frame-ancestors` is ignored. **Follow-up: enforce after a clean report window** (rename the header; see DEPLOYMENT.md). In the acceptance criteria below, read "CSP violations" as Report-Only violations (`[Report Only] Refused to …`), and the clickjacking check relies on X-Frame-Options.

**Original reasoning, superseded by the amendment above. Why enforcing, not Report-Only first:** with no report endpoint, Report-Only produces only console warnings on users' machines that nobody reads. The two production-only differences can both be verified before the push without the human:
1. The API origin is compiled into the live bundle. The main session runs `curl https://postl.vercel.app/` and greps the referenced `/assets/*.js` for `onrender.com`; the host must equal the one in `connect-src`. If it differs, fix `vercel.json`, not Vercel settings.
2. Analytics runs in the local production-mode test below, because `.env.local` has a measurement id.

Rollback is reverting one commit.

**Commit 2: local test server (`scripts/serve-dist.mjs`, `npm run preview:headers`).** This exists so qa-user can test the real headers on the same origin as the dev server, keeping the signed-in browser session. Firebase Auth persistence is per origin.
- With `--build`, it first runs `vite build` as a child process with `VITE_ALLOW_RELATIVE_API=true` added to its env. This needs a one-line change in `src/api/client.ts:30` / `src/config/apiConfig.ts:34`: in production builds, a relative `VITE_API_BASE_URL` (or the empty default `/api`) is accepted **only** when `import.meta.env.VITE_ALLOW_RELATIVE_API === 'true'`. Vercel never sets it, so production validation is unchanged, and a unit test covers both cases. The result is a true production build (`PROD` true, Analytics on, terser) that calls `/api`.
- It reads `vercel.json` and refuses to start if a `headers[].source` or `rewrites[].source` is anything other than `/(.*)` (the only pattern used), naming the unsupported pattern.
- It serves `dist/` with Node's `http` module (no new dependency) on **`127.0.0.1:3005`**, the same host and port as `vite.config.ts:9-10`. If the port is busy, it says "Stop `npm run dev` first" and exits 1.
  - Static files get the correct `Content-Type`.
  - Any other path gets `dist/index.html` (the SPA rewrite).
  - It sends every header from `vercel.json` except `Strict-Transport-Security`, which browsers ignore over http. It logs that it left it out.
  - In the local CSP, `https://postl.onrender.com` is not needed because `/api` is same-origin ('self'), so the CSP is sent unchanged.
- It proxies `/api/*` to `http://localhost:4000`, like `vite.config.ts:12`. It streams the request and response bodies, keeps the method, the headers (including `Authorization` and `Origin`) and the status, and returns 502 with a JSON error envelope if the backend is down.
- `node --check scripts/serve-dist.mjs` must pass.

## Out of scope
- Backend (Render) headers: helmet already sets them.
- `Cache-Control` for assets.
- HSTS preload.
- Netlify (`netlify.toml`): not the production host.
- CSP report collection (`report-to`): it would need an endpoint and someone reading it.
- Removing Analytics or consent banners. That is worth its own decision; with spec 012 (EU) it is a question for the human.
- Vercel project settings: none needed, because `vercel.json` is read on deploy.

## Flag
none. These are headers; rollback is a revert.

## Acceptance criteria
1. `src/config/securityHeaders.test.ts` passes. The full gate in COMPANY.md "Before every commit" passes, including `npm run build` with the new `vercel.json`.
2. `node scripts/serve-dist.mjs --build` with the local backend running: `curl -sI http://localhost:3005/dashboard` shows status 200 with every header from commit 1 except HSTS, and `curl -s http://localhost:3005/api/health` returns the backend's JSON through the proxy.
3. Before the push, the main session confirms that the live bundle's API host equals the `connect-src` entry (see "Why enforcing").
4. qa-user on `npm run preview:headers` (dev server stopped), desktop and 375 px, using the human's existing session. In each step, **0 CSP violations** in the console (Chrome reports them as "Refused to …") and no other new console errors:
   - The session is still signed in after reload. qa-user does not log out or type a password.
   - Fonts render in Geist, not a fallback; check the Network panel shows `fonts.gstatic.com` loaded.
   - Generation with and without a brand, Voice Match shown.
   - Generate 3 variants.
   - Repurpose and save.
   - Library list, favourite and delete. Deleting a card runs `AnimatePresence mode="popLayout"` (`PostHistory.tsx:426`), and its injected style element must not be refused.
   - Brand and campaign save and delete.
   - Copy to clipboard and Markdown download.
   - Analytics requests to `google-analytics.com` succeed or are absent, but are never refused by CSP.
   - If spec 012 is on locally, the JSON export downloads.
5. Clickjacking check: a local HTML file containing `<iframe src="http://localhost:3005">` shows a refused frame.
6. After the M1 push, the main session runs `curl -sI https://postl.vercel.app/` and checks the headers match `vercel.json`. Listed in the milestone summary.

## Must not break
Sign-in, generation with and without a brand, repurpose, history, brand and campaign saving. Fonts and the Meridian scroll engine must look exactly as before.
