# 020: A local stack on the Firebase emulators, so QA can sign up, sign in and delete test users
Goal: M1 "Safe", as the prerequisite for testing the rest of M1 and M2. It also delivers "a Firebase Auth emulator so automated QA can sign up test users locally", which COMPANY.md:57 lists under "Later".

> **Order.** Build this spec **first**, before the rest of the M1 order in spec 007's header. Every later spec's qa-user run then uses the emulated stack. Spec 008 reuses the `emulators` block added here (its commit 1 then adds only the rules tests). Spec 012's `"auth": { "port": 9099 }` is already in this block.

## Problem

- qa-user can test signed-in paths only through the human's real session in the browser pane (`.claude/agents/qa-user.md`, Rules: "Never sign up, sign in or type passwords... If it is signed out, stop"). That session was lost when the pane restarted. COMPANY.md:77 says signing in "needs the human", and the decision log (COMPANY.md:94) rules out automated sign-in.
- qa-user can never test sign-up (`src/pages/Signup.tsx:52`) or account deletion (spec 012: "Do not confirm delete").
- Every QA run writes "QA " brands, campaigns, posts, feedback and `usageQuotas` into **production** Firestore (`postl-0`, `.firebaserc`), because the local app has only one Firebase target:
  - Frontend: `src/firebase.ts:17-19` always initialises against the project in `.env.local`, with no emulator path.
  - Backend: `backend/src/config/firebaseAdmin.js:14-34` (`parseServiceAccount`) **requires** a real service-account key. Without one, `:43-46` leaves Firebase Admin uninitialised, every protected route answers 503 (`authenticate.js:10-13`) and `/api/ready` is not ready.
- `firebase.json` has no `emulators` block.
- The spec-005 startup check would log "Firestore check ok: Google accepted the service-account key" (`firebaseAdmin.js:172`) even against an emulator. That would be untrue.

What the app uses from Firebase (grep of `src/`): email and password only. `signInWithEmailAndPassword` (`src/context/AuthContext.tsx:64`) and `createUserWithEmailAndPassword` (`Signup.tsx:52`). There is no Google or other provider, no email verification, no password reset and no Cloud Storage.

## Change

The local app gets two modes on the **same ports** (3005 frontend, 4000 backend). Only one mode runs at a time.
- **Real** is the default and stays exactly as today.
- **Emulated** runs everything against the Firebase Auth and Firestore emulators under the offline project id **`demo-postl`**. A `demo-` project id makes the Firebase CLI and SDKs refuse to reach any real Google resource, so nothing in `postl-0` can be touched. AI generation still calls the real free providers (Pollinations and the OpenRouter free models). There are no paid credits and no change to Render, Vercel or the Firebase console.

### Commit 1: backend emulator path, refused in production

1. **`firebase.json`**: add the block. It is shared with specs 008 and 012, and both must keep these values.
   ```json
   "emulators": {
     "auth": { "host": "127.0.0.1", "port": 9099 },
     "firestore": { "host": "127.0.0.1", "port": 8080 },
     "ui": { "enabled": false },
     "singleProjectMode": true
   }
   ```
   - The existing `"firestore": { "rules": "firestore.rules", ... }` block makes the Firestore emulator load **`firestore.rules`** and hot-reload it on change. That is wanted: the local app is then tested against the repo's rules (including spec 008's once they land), not production's.
   - The UI stays off. Its default port is **4000**, which would clash with the backend. Anyone who wants the UI passes `--ui` with `"ui": { "port": 4001 }` locally. Do not commit that.
   - Use `127.0.0.1` everywhere, not `localhost`. Node 22 may resolve `localhost` to `::1`, while the emulators bind IPv4.
2. **New `backend/.env.emulator`** (committed; it holds no secrets):
   ```
   NODE_ENV=development
   FIREBASE_EMULATORS=true
   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
   FIREBASE_EMULATOR_PROJECT_ID=demo-postl
   ```
   - It is loaded with `node --env-file=backend/.env.emulator`. Node sets these before `env.js` runs, and `dotenv` (`env.js:13-14`) never overrides variables that are already set. So `backend/.env` still supplies the AI settings, and it cannot switch the emulator vars off.
   - `.gitignore` ignores `.env.*` (`.gitignore:6`). Add `!backend/.env.emulator` and `!.env.emulator`.
3. **`backend/src/config/env.js`**:
   - Add `FIREBASE_EMULATORS` (Joi boolean, default false) and `FIREBASE_EMULATOR_PROJECT_ID` (default `demo-postl`, must match `^demo-[a-z0-9-]+$`).
   - Read `FIREBASE_AUTH_EMULATOR_HOST` and `FIRESTORE_EMULATOR_HOST` from `process.env`. Throw at load time (the same pattern as `env.js:76-78`) when:
     - **`NODE_ENV=production` and any of `FIREBASE_EMULATORS`, `FIREBASE_AUTH_EMULATOR_HOST` or `FIRESTORE_EMULATOR_HOST` is set.** This is a hard refusal, because with `FIREBASE_AUTH_EMULATOR_HOST` set the Admin SDK's `verifyIdToken` **does not check token signatures**. On Render that would let anyone forge a token. The error says which variable to remove.
     - `FIREBASE_EMULATORS=true` but either host is missing, or a host is set without `FIREBASE_EMULATORS=true`. A half-emulated backend (for example real Firestore with fake Auth) must not start.
   - Export `env.firebaseEmulators` (boolean).
4. **`backend/src/config/firebaseAdmin.js`**: in `initializeFirebaseAdmin()`, when `env.firebaseEmulators` is true:
   - **Do not call `parseServiceAccount()`**, and do not read `backend/service-account.json` or any `FIREBASE_*` key variable.
   - Call `admin.initializeApp({ projectId: env.FIREBASE_EMULATOR_PROJECT_ID })` with no credential. The Admin SDK uses the emulator hosts from the environment.
   - Set `projectId` and a new `emulated: true` in `getFirebaseAdminState()`.
   - Log once at warn level: "Firebase Admin is using the local emulators (project demo-postl, auth 127.0.0.1:9099, firestore 127.0.0.1:8080). ID tokens are not signature-checked. Never use this in production."

   Otherwise the code path is unchanged, and `emulated` is false.
5. **The startup check tells the truth in both modes.** When the state is emulated, the ok line reads "Firestore check ok: the local Firestore emulator answered" and does not mention Google or a key. The real-mode text (`firebaseAdmin.js:172`) is unchanged. The spec-005 check then reports `ok` against the emulator. Note that `_postl_health/startup-check` does not exist there; a missing document still counts as ok, as it does today.
6. **`/api/ready`** (`health.routes.js:48-52`): add `firebaseAdmin.emulated` (a boolean). `projectId` already shows `demo-postl`. qa-user uses this to confirm the mode before typing any password (see the qa-user section below).
7. **Tests** (vitest, `backend/scripts/firebase-emulator-mode.test.mjs`; the env and admin modules are loaded fresh per case with `vi.resetModules` and stubbed `process.env`):
   - production plus each emulator variable throws;
   - a half set (one host only, or a host without the flag) throws;
   - a non-`demo-` project id throws;
   - emulator mode initialises with no key present, never calls `fs.readFileSync` on the service-account path, and reports `emulated: true, projectId: 'demo-postl'`;
   - the emulated ok message does not match `/Google|key/`;
   - the real-mode state and message are unchanged (the existing `firestore-check.test.mjs` still passes).

### Commit 2: frontend connects to the emulators only in dev, only when asked

8. **New `src/config/firebaseEmulators.ts`** with a pure `firebaseEmulatorSettings(env)`. It returns `{ use: true, authUrl: 'http://127.0.0.1:9099', firestoreHost: '127.0.0.1', firestorePort: 8080 }` only when **all** of these hold:
   - `env.DEV === true`;
   - `env.PROD !== true`;
   - `env.VITE_USE_FIREBASE_EMULATORS === 'true'`;
   - `env.VITE_FIREBASE_PROJECT_ID` starts with `demo-`.

   Otherwise it returns `{ use: false, reason }`. The flag with a non-`demo-` project gives reason `emulator_needs_demo_project`, and `firebase.ts` then logs a dev console error and does **not** connect. The flag is not enough on its own.
9. **`src/config/firebaseConfig.ts`** (`validateFirebaseClientConfig`): when `production` is true, mark the config invalid if `VITE_USE_FIREBASE_EMULATORS === 'true'` or the project id starts with `demo-`. A production build can then never ship pointed at the emulators or at a demo project. It shows the existing production "not fully configured" message instead.
10. **`src/firebase.ts`**: after `getAuth` and `getFirestore` (`:18-19`), `if (import.meta.env.DEV) { const s = firebaseEmulatorSettings(import.meta.env); if (s.use) { ... } }`. Inside that branch:
    - call `connectAuthEmulator(authInstance, s.authUrl, { disableWarnings: true })` and `connectFirestoreEmulator(dbInstance, s.firestoreHost, s.firestorePort)`;
    - guard both with a flag on `globalThis` (for example `__postlEmulatorsConnected`), so Vite HMR re-running the module does not call them twice (Firestore throws if connected after use);
    - log `console.info('POSTL: using Firebase emulators (project demo-postl)')`;
    - set `document.documentElement.dataset.firebaseEmulators = 'demo-postl'`.

    The SDK's own bottom banner is disabled (`disableWarnings`) so that screenshots at 375 px match the real layout. There is **no other UI change**. Because Vite replaces `import.meta.env.DEV` with `false` in builds, the whole branch and its strings are removed from `dist/`.
11. **New `.env.emulator`** (committed; Vite loads it only with `--mode emulator`, and it takes priority over `.env.local`):
    ```
    VITE_USE_FIREBASE_EMULATORS=true
    VITE_FIREBASE_API_KEY=demo-api-key-emulator-only-not-a-secret
    VITE_FIREBASE_AUTH_DOMAIN=demo-postl.firebaseapp.com
    VITE_FIREBASE_PROJECT_ID=demo-postl
    VITE_FIREBASE_STORAGE_BUCKET=demo-postl.appspot.com
    VITE_FIREBASE_MESSAGING_SENDER_ID=000000000000
    VITE_FIREBASE_APP_ID=1:000000000000:web:demopostlemulator
    VITE_FIREBASE_MEASUREMENT_ID=
    VITE_API_BASE_URL=
    ```
    These values pass `validateFirebaseClientConfig` in dev (key length, project id, app id patterns at `firebaseConfig.ts:44-77`). `MEASUREMENT_ID` and `API_BASE_URL` are blanked so the values from `.env.local` cannot leak in. The `/api` proxy (`vite.config.ts:11-13`) then reaches the emulated backend. The emulated key differs from the real one, so the browser keeps the two sessions separately (Firebase persistence is keyed by API key). Switching modes does not sign the human out of the real stack.
12. **Tests**:
    - `src/config/firebaseEmulators.test.ts` covers every combination in item 8, including `DEV: false, PROD: true` with the flag and a demo id, which gives `use: false`.
    - `firebaseConfig` tests: in production, the flag or a `demo-` id makes the config not ready.
    - A test that `npm run build` output contains none of `127.0.0.1:9099`, `VITE_USE_FIREBASE_EMULATORS` or `POSTL: using Firebase emulators`. This can be a small `scripts/check-dist-no-emulators.mjs` run after `vite build` in `npm run build`, failing the build if any string is found.

### Commit 3: one command, seed user, launch entries, QA rules

13. **Seed** (`backend/scripts/seed-emulator.mjs`; it lives in `backend/` so it resolves `firebase-admin` from `backend/node_modules`):
    - **Refuses to run** unless both emulator hosts are set and the project id starts with `demo-`. It never reads a service-account key.
    - With `--wait`, it polls `127.0.0.1:9099` and `127.0.0.1:8080` for up to 60 s.
    - It is idempotent and uses fixed ids:
      - Auth user `uid: qa-seed-user`, `email: qa@postl.test` (`.test` is a reserved TLD that can never deliver mail), with the password from the seed file below.
      - `brands/qa-seed-brand`: the `BrandVoiceForm.tsx:133-148` payload keys, with `userId: 'qa-seed-user'`, `brandName: 'QA Seed Brand'`, and a `sampleContent` of three short posts in a distinct voice (short sentences, one emoji, a question). Plus `voiceProfile` built with `buildVoiceProfile()` from `backend/src/services/voice/brandVoice.service.js` (the same call as `brandVoice.controller.js:26`) and `voiceProfileUpdatedAt`. Voice Match is then visible on the first branded draft.
      - `campaigns/qa-seed-campaign` (status `active`).
    - It overwrites these documents and the user's password on every run. It touches nothing else.
14. **New `scripts/emulator-seed.json`** (committed), headed with `"_comment": "Emulator-only test credentials for project demo-postl. Not a real account. Never use anywhere else."`. It holds `email`, `password` (for example `postl-emulator-only-1`), `uid`, brand and campaign names. If spec 011's secret scanner flags it, allowlist this exact path, not a pattern.
15. **npm scripts** (root `package.json`; do not add `firebase-tools` or `concurrently` as dependencies, per spec 008):
    - `"emulators": "firebase emulators:start --only auth,firestore --project demo-postl"`. Always pass `--project demo-postl`; without it, the CLI picks `postl-0` from `.firebaserc`.
    - `"dev:emulated:api": "cd backend && node --env-file=.env.emulator scripts/seed-emulator.mjs --wait && node --env-file=.env.emulator src/server.js"`
    - `"dev:emulated:web": "vite --mode emulator"`
    - `"seed:emulator": "cd backend && node --env-file=.env.emulator scripts/seed-emulator.mjs --wait"`
    - `"dev:emulated": "node scripts/dev-emulated.mjs"`. This is a small launcher using `child_process.spawn` with `shell: true`, because `firebase` and `npm` are `.cmd` files on Windows. It:
      - checks `firebase --version` and `java -version`, and prints what to install if either is missing;
      - fails fast if 3005, 4000, 8080 or 9099 is already in use ("Stop the real stack first");
      - starts `emulators`, `dev:emulated:api` and `dev:emulated:web` with prefixed output;
      - stops all three when any one exits or on Ctrl+C (`taskkill /pid <pid> /T /F` on Windows, `kill` elsewhere).
    - Data is in memory and is wiped on every emulator restart; the seed recreates the seed user. No `--import/--export-on-exit`.
16. **`.claude/launch.json`**: keep `postl-dev` and `postl-api` unchanged (real mode, the default). Add:
    ```json
    { "name": "postl-emulators", "runtimeExecutable": "npm", "runtimeArgs": ["run", "emulators"], "port": 9099 },
    { "name": "postl-api-emulated", "runtimeExecutable": "npm", "runtimeArgs": ["run", "dev:emulated:api"], "port": 4000 },
    { "name": "postl-dev-emulated", "runtimeExecutable": "npm", "runtimeArgs": ["run", "dev:emulated:web"], "port": 3005 }
    ```
    - **Switching:**
      - To go emulated, stop `postl-dev` and `postl-api`, then start `postl-emulators`, then `postl-api-emulated` (it waits for the emulators and seeds), then `postl-dev-emulated`.
      - To go back to real, stop the three and start `postl-dev` and `postl-api`.
    - Hard-reload the browser pane after switching, because Vite's env is fixed at server start.
    - A mixed pair fails closed:
      - a real frontend with an emulated backend: the backend rejects real tokens (audience `postl-0` is not `demo-postl`);
      - an emulated frontend with a real backend: the backend rejects unsigned emulator tokens.
    - Ports 8080 and 9099 are also used by `npm run test:rules` and `test:emulator` (specs 008 and 012), so stop the emulated stack before running them.
17. **README** (or `docs/local-emulators.md` if README has no dev section): what the stack is, the commands, the seed credentials' location, the switch steps, and the "cannot test" list below.
18. **`.claude/agents/qa-user.md`**: replace the first Rules bullet and must-not-break item 1 with this text:
    > - **Default to the emulated stack.** Before typing any email or password, open `http://localhost:4000/api/ready` and confirm `firebaseAdmin.emulated` is `true` and `projectId` is `demo-postl`. Also confirm `read_console_messages` on `http://localhost:3005` shows "POSTL: using Firebase emulators (project demo-postl)". If either check fails, do not type credentials; report which stack is running.
    > - On the emulated stack only, you may: sign in with the seed account in `scripts/emulator-seed.json`; sign up throwaway users with emails ending `@postl.test` and any password; and confirm account deletion for users you created or the seed user.
    > - Never type a password anywhere else: not on the real stack, not on production, not on any identity provider. Never use a real-looking email. On the real stack, use only the session already open, and if it is signed out, stop and report it.

    Must-not-break item 1 becomes: "1. Signed in on the emulated stack (seed user `qa@postl.test`, or a throwaway sign-up when the spec covers sign-up); the studio shows that email." The rest of the list is unchanged. The limit on generations also stays: free models only, at most 5 generations and 1 repurpose per run.
19. **COMPANY.md** (the product-lead owns it; done in this commit so the rule changes when the stack exists):
    - Add a decision-log entry: `| <date shipped> | Automated QA signs up and signs in only on the local emulated stack (project demo-postl) with seed or throwaway @postl.test users; on the real stack it still uses only the human's session. | The emulators touch no real account or data, and qa-user can now test sign-up and deletion without the human. |`
    - In the roles table, change qa-user's "Never" to "Signs in, signs up or types passwords outside the local emulated stack".
    - Remove "a Firebase Auth emulator so automated QA can sign up test users locally" from "Later".

## What this stack cannot test (say so in the README and in QA reports)
- **Real token signatures and key health.** The Auth emulator issues unsigned tokens and Admin skips verification. The spec-005 real-key check, revoked keys and clock skew need the real stack.
- **Production rules as deployed.** The emulator runs the repo's `firestore.rules`. Whether `postl-0` has them is checked only by spec 008's deploy step.
- **Composite indexes.** The Firestore emulator does not enforce `firestore.indexes.json`, so a query that needs a missing index works locally and fails in production.
- **Google or other sign-in providers.** The app has none. If one is added, the Auth emulator's fake IdP page would let qa-user test the popup flow, but not the real Google consent screen.
- **Emails** (verification, password reset). The app sends none today. If added, the emulator only logs the action links (they can be read through its REST API); nothing is delivered.
- **Vercel and Render behaviour:** spec 009's CSP and headers, Render cold starts, real CORS origins, Analytics (already off in dev).
- **Auth quotas and abuse protection** (Identity Toolkit rate limits, blocked weak passwords beyond the 6-character minimum).
- AI provider behaviour is **real**: the Pollinations per-IP queue and caching apply exactly as in real mode.

## Out of scope
- Rules tests and rules changes (spec 008), and the deletion route and its emulator test (spec 012). This spec gives them the ports and project id they need.
- Running the emulated stack in CI. CI keeps its current jobs; spec 008's `rules` job brings the emulator to CI.
- Persisting emulator data between runs.
- Any change to production Firebase, Render, Vercel or paid AI. **None is needed.**
- Any visible UI change, including an emulator badge.

## Flag
none. This is a developer and QA mode, enabled only by `--mode emulator` in dev and by `backend/.env.emulator`, and refused in production on both sides.

## Acceptance criteria
1. `npm run dev:emulated` on Windows starts the emulators, backend and frontend.
   - The backend logs the emulator warning and "Firestore check ok: the local Firestore emulator answered".
   - `GET http://localhost:4000/api/ready` returns `firebaseAdmin: { ready: true, projectId: 'demo-postl', emulated: true }` and `firestore.status: 'ok'`.
   - This holds with `backend/service-account.json` renamed away (it proves no key is needed). Restore the file afterwards.
2. `NODE_ENV=production FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node backend/src/server.js` exits non-zero with a message naming the variable. The same holds for `FIREBASE_AUTH_EMULATOR_HOST` and `FIREBASE_EMULATORS=true`. These are covered by commit 1's tests.
3. Real mode is unchanged:
   - `npm run dev` and `cd backend && npm start` behave as before;
   - the backend logs "Google accepted the service-account key";
   - `/api/ready` shows `projectId: 'postl-0', emulated: false`;
   - the human's real session in the browser pane is still signed in after switching back from emulated mode.
4. `npm run build` passes, and `dist/` contains no emulator host, flag or log string (the check script). A build made with `.env.emulator` values present (`vite build --mode emulator`) produces an app whose config is "not ready" (unit test on the validator).
5. Unit tests in items 7 and 12 pass. `node --check` passes on every new or changed backend file, and the full gate in COMPANY.md "Before every commit" passes.
6. `npm run seed:emulator` run twice succeeds both times and leaves exactly one seed user, one seed brand (with `voiceProfile`) and one seed campaign. Run with no emulator env, it exits non-zero without connecting anywhere.
7. qa-user, on the emulated stack, desktop and 375 px:
   - The two pre-checks in item 18 pass.
   - Sign up `qa-<n>@postl.test`, land on the dashboard, and sign out.
   - Sign in as the seed user; the studio shows `qa@postl.test`.
   - Run the full must-not-break list. The branded draft shows Voice Match against "QA Seed Brand".
   - The Network panel shows auth and Firestore traffic only to `127.0.0.1:9099` and `127.0.0.1:8080`, and **no requests to `identitytoolkit.googleapis.com`, `securetoken.googleapis.com` or `firestore.googleapis.com`**.
   - No console errors other than expected emulator notices.
8. After step 7, the production Firestore has no new "QA " documents. The main session confirms this read-only with the Admin SDK on the real key: it queries `brands` where `brandName == 'QA Seed Brand'` and finds an empty result.
9. With only `.env.local` and `VITE_USE_FIREBASE_EMULATORS=true` added to it (a real project id), `npm run dev` does **not** connect to the emulators and logs the `emulator_needs_demo_project` error (unit test plus one manual check).

## Must not break
Sign-in, generation with and without a brand, repurpose, history, brand and campaign saving: in **both** modes. The normal real-Firebase dev setup stays the default, and production builds, Render and CI are unchanged.
