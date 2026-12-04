# 012: Users can export all their data and delete their account
Goal: M1 "Safe" (COMPANY.md roadmap: "users can export and delete their own data (EU)"). Flag `dataControls`.

## Problem
A signed-in user cannot see or remove what POSTL stores about them. Today they can only delete posts one by one (`PostHistory.tsx:171,185`), brands (`BrandVoiceForm.tsx:174`) and campaigns (`CampaignForm.tsx:188`). They cannot touch `feedback`: the rules deny update and delete (`firestore.rules:49`). Nor can they touch `usageQuotas` (no rules, so client access is denied; Admin SDK only, `quota.service.js:55`). Nor can they delete their Firebase Auth account.

What POSTL stores per user (see spec 008's table):

| Collection | Owner field | Notes |
|---|---|---|
| `posts` | `userId` | drafts, scores, status |
| `brands` | `userId` | includes `voiceProfile` and `voiceAnalysis` |
| `campaigns` | `userId` | |
| `feedback` | `userId` (client fallback, `GeneratePost.tsx:354`) **or `uid`** (server, `feedback.routes.js:30`) | both shapes must be found |
| `usageQuotas` | `uid` (`quota.service.js` `transaction.set` with `uid`); doc id `${uid}_${kind}_${day}` | |
| `users/{uid}` | doc id | unused by the app; may exist from old versions |
| Firebase Auth user | uid | email, created and last-sign-in times |

There are no feature-flag helpers yet: `src/config/flags.ts` and `backend/src/config/flags.js` do not exist (COMPANY.md "Feature flags": "added with the first flagged feature"). The account UI is in `src/components/Navbar.tsx`: the desktop avatar with email `:98` and Logout `:102-104`, and the mobile menu's email `:164` and Logout `:169-170`.

## Change

**Commit 1: flags and backend.**
1. Flag helpers. `src/config/flags.ts` exports `flags.dataControls = import.meta.env.VITE_FLAG_DATA_CONTROLS === 'true'`. `backend/src/config/flags.js` reads `FLAG_DATA_CONTROLS` through `env.js` (Joi boolean, default `false`). The code default is **off**. Once qa-user and reviewer pass, switch it on in code with a separate one-line commit per side (COMPANY.md); not in Render or Vercel.
2. New `backend/src/services/account/accountData.service.js`, using the Admin SDK, with `firestore` and `auth` injectable for tests:
   - `collectUserData(uid)`. It queries `posts`, `brands` and `campaigns` with `where('userId','==',uid)`; `feedback` twice, with `where('userId','==',uid)` and `where('uid','==',uid)` (merged by id); `usageQuotas` with `where('uid','==',uid)`; and `users/{uid}`. Timestamps become ISO strings. It returns `{ format: 'postl-export', version: 1, exportedAt, account: { uid, email, createdAt, lastSignInAt }, posts, brands, campaigns, feedback, usageQuotas, users }`. Each document carries its `id`.
   - `deleteUserData(uid)`. For each of the queries above, in a loop: fetch `limit(400)` refs, delete them in one `WriteBatch` (under Firestore's 500-write limit), and repeat until the query is empty. Then delete `users/{uid}`, then `auth.revokeRefreshTokens(uid)` and `auth.deleteUser(uid)`. `auth/user-not-found` counts as success. It returns counts per collection. The order is Firestore first, Auth last: if anything fails part-way, the user still has a working session and can press Delete again. Every step is **idempotent**, so a repeat call only deletes what is left and returns zero counts.
3. Routes in `backend/src/routes/account.routes.js`, mounted in `app.js:44-50`:
   - `GET /api/account/export`: `authenticate`, then a `userRateLimit` (spec 010) of 5 per 10 min, then the controller. It returns the JSON with `Content-Disposition: attachment; filename="postl-data-YYYY-MM-DD.json"` and `Cache-Control: no-store`.
   - `POST /api/account/delete`: `authenticate`, then `userRateLimit` (3 per 10 min), then the controller. The body must be exactly `{ "confirm": "DELETE MY ACCOUNT" }` (Joi, `unknown(false)`); otherwise 400. It returns `{ deleted: { posts: n, … }, authDeleted: true }`.
   - Both use **only `req.user.uid`** from the verified token (`authenticate.js:28`), never a uid from the body or query.
   - When the flag is off, both routes answer 404 `not_found`, exactly like an unknown route.
   - If spec 010 has not landed, use a local `express-rate-limit` keyed by uid with the same numbers.
   - Logs carry only `safeHashId(uid)` and counts, never content.

**Commit 2: UI (designer writes the words).**

4. New page `/account` ("Your data"), wrapped in `PrivateRoute` like `/dashboard` (`App.tsx:58`). It is linked from the Navbar next to Logout on desktop and above Logout in the mobile menu. Both the link and the route exist only when `flags.dataControls` is on. Theme tokens only; no new colours.
   - **Download my data.** The button calls the export route with the token (a plain link cannot send the `Authorization` header). It saves the response as a Blob, the same way `PostResultView.tsx:89-97` downloads. Copy says what is included: drafts, your voices (with their voice profiles), campaigns, feedback and daily usage counts. It shows progress and errors through `describeApiError`.
   - **Delete my account and data.** A dialog lists what will be deleted, says it cannot be undone, and suggests downloading first. The confirm button stays disabled until the user types `DELETE` (the client sends the fixed confirm string). Escape and Cancel close the dialog, and focus returns to the trigger.
   - On success: clear the local Zustand store (recent prompts and usage counts in `src/store/useStore.ts`), call `logout()` from `AuthContext`, and navigate to `/` with the notice "Your account and all your POSTL data were deleted." If the server's `deleteUser` already ran, the client's `signOut` still succeeds locally. The old ID token stays cryptographically valid for at most an hour, but it maps to no account and no data. A repeat delete with it returns zero counts.
   - On failure: say what happened, and that pressing Delete again is safe.

## Out of scope
- Requiring a recent sign-in before delete. qa-user cannot re-authenticate; a later spec can add a password re-prompt.
- Deleting server logs and Render or Vercel request logs (they hold no content, only hashed ids).
- In-memory caches: drafts cached for an hour (`cache.service.js`) expire on their own. A Render restart clears them.
- Importing an export (`.timbre` is M6).
- Data in Google Analytics, if enabled: it is not keyed by uid. Say so in the page copy only if the designer agrees it is accurate.

## Flag
`dataControls`: frontend `VITE_FLAG_DATA_CONTROLS`, backend `FLAG_DATA_CONTROLS`. Default off, and switched on in code after qa-user and reviewer pass.

## Testing note
qa-user cannot create accounts, so **delete is never confirmed on the human's real account**. Delete is proven by:
- **Unit tests** (`backend/scripts/account-data.test.mjs`, fake Firestore and Auth in the style of `quota-service.test.mjs:7`).
- **An emulator integration test**, reusing spec 008's setup. Add `"auth": { "port": 9099 }` to the `emulators` block in `firebase.json`, and the script `test:emulator` = `firebase emulators:exec --only firestore,auth --project demo-postl "node --test backend/scripts/account-data.emulator.test.mjs"`. In it, the Admin SDK uses `FIRESTORE_EMULATOR_HOST` and `FIREBASE_AUTH_EMULATOR_HOST` to create users alice and bob, seed data in every collection for both, call the service and the routes with alice's emulator ID token (minted through the Auth emulator REST API), and check the results. Add it to spec 008's CI `rules` job (Java is already set up there).

## Acceptance criteria
1. Unit tests:
   - Export includes every collection above, finds feedback under both `userId` and `uid`, and contains nothing of another uid's.
   - 1,234 posts are deleted in 4 batches of at most 400.
   - A second delete returns all zeros and still succeeds when Auth says `user-not-found`.
   - A failure in the Auth step leaves the route returning 503 `retryable: true`, with the Firestore deletions done.
   - The body confirm string is required.
   - A `uid` in the body or query is ignored.
2. With the flag off, both routes return 404 and the Navbar has no "Your data" link (frontend unit test plus backend test).
3. Emulator test (`npm run test:emulator`, exits 0):
   - After alice's delete, every alice query is empty and `auth.getUser('alice')` throws `user-not-found`.
   - bob's documents and account are untouched.
   - A second delete call returns zeros.
   - Export returns alice's seeded documents with correct counts.
   - A request without a token gets 401.
4. Frontend unit tests:
   - The confirm button stays disabled until `DELETE` is typed.
   - Success calls `logout` and navigates to `/` with the notice.
   - Export triggers a Blob download named `postl-data-…json`.
5. `node --check` passes on every new backend file. The full gate in COMPANY.md "Before every commit" passes.
6. qa-user, with `VITE_FLAG_DATA_CONTROLS=true` and `FLAG_DATA_CONTROLS=true` locally, desktop and 375 px:
   - "Your data" is reachable from the desktop nav and the mobile menu.
   - Download works on the human's session: the file opens as JSON and its post count matches the Library.
   - Open the delete dialog: the typed confirm works, then **Cancel**. Escape closes the dialog. Keyboard focus is sensible.
   - **Do not confirm delete.**
   - No console errors.
   - With both flags unset, the link and the page are absent.
7. Reviewer confirms no route reads a uid from the request body, query or params.

## Must not break
Sign-in, generation with and without a brand, repurpose, history, brand and campaign saving. The Navbar's existing Logout must work exactly as before, whether the flag is on or off.
