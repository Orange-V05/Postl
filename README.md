# POSTL

POSTL is a premium Content Intelligence Workspace for generating, organizing, and repurposing platform-specific content with Firebase authentication and a modular AI backend.

## Current capabilities

- Firebase email/password authentication.
- Premium React/Vite dashboard and landing page.
- Content generation studio with platform, format, topic, tone, creativity, and backend-controlled model selection.
- Modular Express backend with request IDs, safe errors, validated environment, Firebase Admin auth, provider abstraction, and consistent response envelopes.
- AI provider chain: OpenRouter is the recommended production default, Ollama is preserved for local development, and Hugging Face is an optional fallback through the provider registry.
- Brand Voice DNA and Campaign draft forms backed by Firestore.
- Post library/history backed by Firestore.
- Repurposing API foundation at `POST /api/repurpose`.
- Firestore rules and indexes included.

## Local setup

1. Install root dependencies: `npm install`
2. Install backend dependencies: `cd backend && npm install`
3. Copy `.env.example` to `.env.local` and fill Firebase web config.
4. Copy `backend/.env.example` to `backend/.env` and configure Firebase Admin plus AI providers.
5. Start backend: `cd backend && npm start`
6. Start frontend: `npm run dev`
7. Visit `http://localhost:3005`

## Local emulated stack (QA)

The local app has two modes on the same ports (3005 frontend, 4000 backend); run one at a time.

- **Real** (the default, above) uses the Firebase project in `.env.local` and `backend/service-account.json`.
- **Emulated** runs against the Firebase Auth and Firestore emulators under the offline project id `demo-postl`. A `demo-` project makes the Firebase CLI and SDKs refuse to reach any real Google resource, so nothing in production can be touched. No service-account key is needed. AI generation still calls the real free providers.

Needs the Firebase CLI (`npm install -g firebase-tools`) and Java 11 or newer. Data is in memory and is wiped every time the emulators restart.

| Command | What it does |
|---|---|
| `npm run dev:emulated` | Starts all three below with prefixed output; Ctrl+C stops all three. Refuses to start if 3005, 4000, 8080 or 9099 is busy (stop the real stack first). |
| `npm run emulators` | Auth emulator on `127.0.0.1:9099`, Firestore emulator on `127.0.0.1:8080` (it loads the repo's `firestore.rules`). |
| `npm run dev:emulated:api` | Waits for the emulators, seeds the QA user, then starts the backend with `backend/emulator.env`. |
| `npm run dev:emulated:web` | `vite --mode emulator`: the frontend on the emulators (settings in `src/config/emulatorWebEnv.ts`). |
| `npm run seed:emulator` | Re-seeds the QA user, brand and campaign. Safe to run any number of times. |

The seed user is `qa@postl.test`; its emulator-only password is in `scripts/emulator-seed.json`. It owns `QA Seed Brand` (with a voice profile) and `QA Seed Campaign`. You can also sign up throwaway users with emails ending `@postl.test`.

How to tell which mode is running: `http://localhost:4000/api/ready` shows `firebaseAdmin.emulated: true` and `projectId: "demo-postl"`, and the browser console shows `POSTL: using Firebase emulators (project demo-postl)`.

Switching (with `.claude/launch.json`): to go emulated, stop `postl-dev` and `postl-api`, then start `postl-emulators`, `postl-api-emulated` (it waits and seeds) and `postl-dev-emulated`. To go back, stop those three and start `postl-dev` and `postl-api`. Hard-reload the browser after switching. A mixed pair fails closed: each backend rejects the other mode's tokens. Your real session is kept separately and is still signed in when you switch back. Stop the emulated stack before running tests that start their own emulators on 8080 and 9099.

Both sides refuse emulator settings in production: the backend will not start with `FIREBASE_EMULATORS`, `FIREBASE_AUTH_EMULATOR_HOST` or `FIRESTORE_EMULATOR_HOST` set and `NODE_ENV=production`, a production web build with the emulator flag or a `demo-` project is "not configured", and `npm run build` fails if `dist/` contains the emulator path.

What the emulated stack cannot test (say so in QA reports):
- Real token signatures and key health. The Auth emulator issues unsigned tokens and the backend skips verification; the startup key check, revoked keys and clock skew need the real stack.
- Production rules as deployed. The emulator runs the repo's `firestore.rules`, not what is deployed.
- Composite indexes. The emulator does not enforce `firestore.indexes.json`, so a query missing an index works locally and fails in production.
- Google or other sign-in providers (the app has none), and emails such as verification or password reset (the app sends none; the emulator would only log the links).
- Vercel and Render behaviour: CSP and headers, cold starts, real CORS origins, Analytics.
- Auth quotas and abuse protection (rate limits, weak-password rules beyond the 6-character minimum).
- AI providers are real in both modes: the Pollinations per-IP queue and caching apply as usual.

## Validation commands

```bash
npm run build
npm run test:unit
cd backend && npm run build
cd backend && python -m py_compile LocalAIServer/server.py
npm exec -- cypress verify
```

## Security note

Do not commit service-account JSON, `.env` files, private keys, API tokens, or dependency folders. If a Firebase service-account key was ever committed or exposed, rotate it in Firebase/Google Cloud.

See `ARCHITECTURE.md`, `SECURITY.md`, `DEPLOYMENT.md`, and `UPGRADE_REPORT.md` for details.
