# 005: Startup Firestore check proves the service-account key works
Goal: M0 operations (COMPANY.md roadmap M0: "a startup check that does one real Firestore read and logs whether the key works"; decision log 2026-12-03). STATUS.md cycle 2 "Next", cycle 5.

## Problem

- `backend/src/config/firebaseAdmin.js:35-63` calls `admin.initializeApp()` with the parsed service account and then logs "Firebase Admin initialized" (`:54`). `initializeApp` and `credential.cert()` only parse the key locally; nothing contacts Google. A revoked key, a key for the wrong project, or a skewed server clock all still log "initialized".
- `GET /api/ready` (`backend/src/routes/health.routes.js:23-66`) sets `firebaseAdmin.ready` from `getFirebaseAdminState().initialized` (`:24`, `:38-42`), so it reports ready on the same local-only evidence.
- This has already cost us: a clock skew made every key fail with `UNAUTHENTICATED` / `invalid_grant` ("Invalid JWT ... iat and exp"), while the app logged "initialized" and `/api/ready` said ready. Only real requests (quota writes, brand loads) failed, and the logs could not show which key Render used or whether Google accepted it (STATUS.md, "Open question ... Resolved").
- `initializeFirebaseAdmin()` runs at import of `backend/src/app.js:16`. `npm run build` runs `smoke:import` (`backend/package.json`), which imports `app.js`, so anything added at import time would run in the build and in CI.
- `GET /api/health` (`health.routes.js:8-21`) is Render's health check path (`DEPLOYMENT.md:95`). It does not touch Firebase.

## Change

After the server starts listening, the backend does one real, cheap Firestore read and logs, in one line, whether Google accepted the key. `/api/ready` reports that result.

1. **What is read.** One document get: `firestore.collection('_postl_health').doc('startup-check').get()`, using `getFirebaseFirestore()` so it honours `FIREBASE_FIRESTORE_DATABASE_ID`. The document does not need to exist and is never written: a get of a missing document still requires a valid OAuth token, so it authenticates the key, and it is one billed read at most per check. Do not use `listCollections()` (a heavier, list-style call). The Admin SDK bypasses security rules, so no `firestore.rules` change is needed.
2. **Result.**
   - `snap` returned (exists or not) → `ok`.
   - Error → `error` with the Firestore error code (use `firebaseErrorCode()` from `backend/src/utils/firebaseDiagnostics.js`), e.g. `16`/`UNAUTHENTICATED`, `7`/`PERMISSION_DENIED`, `5`/`NOT_FOUND` (the named database does not exist), or `invalid_grant` when it surfaces from the token exchange.
   - No answer within **8 seconds** → `error` with code `timeout`. Implement with `Promise.race` and a cleared timer; the pending get is abandoned, not awaited.
   - Admin not initialised → `skipped` with the existing `unavailableReason`; no network call.
3. **Never blocks or crashes startup.** The check is started from `startServer()` in `backend/src/server.js` **after** `app.listen` (inside or right after the listen callback), is not awaited by anything on the startup path, and catches every error itself (no unhandled rejection). It does **not** run on module import, so `npm run build` / `smoke:import`, `config:check` and tests make no network call. It also does not run when `POSTL_NO_LISTEN=1` or in the Lambda/Netlify branch, since `startServer()` is not called there.
4. **What is logged** (logger `firebase-admin`), exactly one line per check:
   - ok: `info` "Firestore check ok: Google accepted the service-account key" with `{ projectId, databaseId, ms }`.
   - error: `warn` "Firestore check failed" with `{ projectId, databaseId, code, ms, hint }`. `hint` is plain language:
     - `UNAUTHENTICATED` (16) or a message containing `invalid_grant`: "Google rejected the service-account key. Check that the server clock is correct (a clock skew makes every key fail with 'Invalid JWT ... iat and exp') and that the key has not been revoked or deleted."
     - `PERMISSION_DENIED` (7): "The key is valid but its service account cannot read Firestore in this project."
     - `NOT_FOUND` (5): "Firestore database '<databaseId>' was not found in this project."
     - `timeout`: "Firestore did not answer within 8 s; network or Google outage. Requests may still work."
     - otherwise: no hint.
   - The log may include the error message truncated to 120 characters (as `safeFirebaseErrorMeta` already does), but must never include the private key, `private_key_id`, `client_email`, an access token, or the JWT. `projectId` and `databaseId` are fine. If the error message contains `-----BEGIN` or `eyJ` (a JWT), drop the message and log the code only.
5. **Where the result lives.** Add to `firebaseAdmin.js` a module-level `firestoreCheck` state `{ status: 'pending' | 'ok' | 'error' | 'skipped', code, checkedAt, ms }`, a `runFirestoreCheck({ timeoutMs, firestore })` function (the `firestore` parameter defaults to `getFirebaseFirestore()` and exists so tests can inject a mock), and `getFirestoreCheckState()`.
6. **Re-checks.** `/api/ready` never awaits Firestore on a normal call. If the cached result is older than **10 minutes**, `/api/ready` starts one background re-check (at most one in flight; a second caller does not start another) and returns the cached result immediately. No timer runs when nobody calls `/api/ready`.
7. **`/api/ready` response.** Add, next to the existing `firebaseAdmin` block:
   ```
   firestore: { ready: boolean, status: 'pending'|'ok'|'error'|'skipped', code: string|null, checkedAt: ISO string|null }
   ```
   `ready` is true only when `status === 'ok'`. The overall `ready` becomes `firebase.initialized && firestore.status !== 'error' && firestore.status !== 'skipped' && aiReady`. A `pending` result (the first few seconds after boot) does not fail readiness, so a deploy is not reported not-ready while the first check is in flight; the response still shows `pending`. Keep `firebaseAdmin.code: 'ok'` as is (it means "initialised"); the new block is the proof the key works. Update the `/api/ready` line in `DEPLOYMENT.md:51` to say it also reports the startup Firestore check.
8. **`/api/health` is unchanged**: same body, same status, no Firestore call, no new fields.

## Out of scope

- Changing Render's health check path, Render env vars, the service-account key, or any Firebase / Google Cloud setting (all need the human's approval; none is needed here).
- Revoking old keys (the human's call; STATUS.md "Keys").
- Checking Firebase Auth token verification (`verifyIdToken`) or Storage.
- Failing startup or exiting the process when the check fails.
- Any frontend change.

## Flag
none (operations change, no user-facing feature).

## Acceptance criteria

1. A new backend test (`backend/scripts/firestore-check.test.mjs`, run by `npm test` in `backend/`) injects a mock Firestore whose `get()` resolves with a non-existent snapshot: `runFirestoreCheck` returns `status: 'ok'`, `code: null`, an ISO `checkedAt`, and the logger receives one `info` line containing "Firestore check ok".
2. Same test, mock rejects with `{ code: 16, message: 'invalid_grant: Invalid JWT ... iat and exp' }`: `status: 'error'`, `code` is `16` or `'UNAUTHENTICATED'`, and the `warn` line's `hint` mentions both "clock" and "revoked".
3. Same test, mock never resolves, `timeoutMs: 50`: the check resolves within 1 s with `code: 'timeout'`; no unhandled rejection is raised (assert with a `process.on('unhandledRejection')` spy).
4. Same test, mock rejects with a message containing `-----BEGIN PRIVATE KEY-----` and `eyJhbGciOi`: the logged meta contains neither string, nor any `private_key_id` / `client_email` field.
5. Test: when Admin is not initialised, the check returns `status: 'skipped'` and the mock's `get()` is never called.
6. Test for `/api/ready` (import the router or app with `POSTL_NO_LISTEN=1`, mock the check state): the JSON contains `data.firestore` with `ready`, `status`, `code`, `checkedAt`; a cached `error` gives HTTP 503; a cached `ok` plus a healthy AI provider mock gives 200; calling `/api/ready` twice within 10 minutes calls the mock `get()` zero extra times; with a stale result, two concurrent calls start at most one re-check.
7. Test: `/api/health` returns the same keys as before and does not call `get()`.
8. `cd backend && npm run build` passes and makes no Firestore call (smoke import does not start the check; assert in the test that importing `app.js` leaves the state `pending` and the mock untouched).
9. `node --check` passes on every touched backend file.
10. Manual, local (engineer): `cd backend && npm start` with the real key logs "POSTL backend listening" before the Firestore check line, then "Firestore check ok" within a few seconds; `curl localhost:<PORT>/api/ready` shows `firestore.status: "ok"`. With `FIREBASE_SERVICE_ACCOUNT_PATH` pointed at a copy of the key whose `private_key` has been altered (local scratch file, never committed), the server still listens, logs "Firestore check failed" with a hint, and `/api/ready` returns 503 with `firestore.status: "error"`.
11. The full gate in COMPANY.md "Before every commit" passes.

## Must not break
Sign-in, generation with and without a brand, repurpose, history, brand and campaign saving. qa-user runs the must-not-break check against the local backend after this change; Render's `/api/health` behaviour is unchanged.
