# 008: Prove with emulator tests that the Firestore rules are owner-only, and close the gaps
Goal: M1 "Safe" (COMPANY.md roadmap: "Firestore rules proven owner-only with emulator tests").

## Problem

The rules are in `firestore.rules`. Nothing tests them, and `firebase.json` has no `emulators` block.

**Collections in use** (grep of `collection(` / `.collection(` in `src/` and `backend/src/`):

| Collection | Client (rules apply) | Admin SDK (bypasses rules) | Owner field |
|---|---|---|---|
| `posts` | create `GeneratePost.tsx:262-277`, `RepurposeStudio.tsx:261-271`; list `PostHistory.tsx:84`; update `favorite`/`status`/`updatedAt` `PostHistory.tsx:145,159`; delete `:171,185` | none | `userId` |
| `brands` | create/update `BrandVoiceForm.tsx:133-155` (payload keys at `:134-148`); delete `:174`; list `src/lib/ownedDocs.ts:14` | update `voiceProfile`, `voiceProfileUpdatedAt` `brandVoice.controller.js:28`; read `generationContext.service.js:45` | `userId` |
| `campaigns` | create/update `CampaignForm.tsx:152-171`; status update `:129`; delete `:188`; list `ownedDocs.ts:14` | read `generationContext.service.js:45` | `userId` |
| `feedback` | create (fallback) `GeneratePost.tsx:354-363` | create `feedback.routes.js:29` | `userId` (client); **`uid`** (server) |
| `usageQuotas` | none | `quota.service.js:55,134` (doc id `${uid}_${kind}_${day}`) | `uid` |
| `_postl_health` | none | read `firebaseAdmin.js:158` | none |
| `users` | **none** (no reads or writes anywhere in `src/` or `backend/src/`) | none | doc id |

**Gaps in `firestore.rules`:**
1. `brands` update (`firestore.rules:31`) and `campaigns` update (`:42`) check no sizes. An owner can write a `sampleContent` of almost 1 MiB through `updateDoc`, even though create caps it at 12000 (`:29`).
2. Many client-written fields have no cap even on create. `posts`: `imagePrompt`, `topic`, `tone`, `model`, `category`, `repurposedFrom`, `brandId`, `campaignId` (`:12-17`). `brands`: `audience`, `industry`, `vocabularyUse`, `vocabularyAvoid`, `ctaStyle` (`:26-30`). `campaigns`: `audience`, `offer`, `notes`, `channels`, `tags` (`:37-41`). `feedback`: `prompt`, `result`, `engine`, `platform`, `contentType` (`:48`).
3. No key whitelist. A client can add any number of arbitrary extra fields to its own documents. That is storage we pay for.
4. `users/{userId}` (`:52-56`) lets every user create and update a document of any shape, but the app never uses the collection.
5. Collections with no `match` (`usageQuotas`, `_postl_health`, anything else) are denied by Firestore's default. That is correct, but nothing proves it.

`posts` update (`:18-20`) checks `ownsIncoming()` on the merged document, so a status/favourite `updateDoc` without `userId` still passes. Keep that behaviour.

## Change

**Commit 1: emulator and tests (rules unchanged).** The tests that cover gaps 1-4 are written as `it.fails`/`todo`, or are added in commit 2. Commit 1 must pass against today's rules.
- `firebase.json`: add `"emulators": { "firestore": { "port": 8080 }, "ui": { "enabled": false }, "singleProjectMode": true }`.
- devDependency `@firebase/rules-unit-testing@^4.0.1` (peer `firebase ^11`; spec 007 keeps Firebase 11).
- `tests/rules/firestore.rules.test.ts`, run by a new `vitest.rules.config.ts` (`environment: 'node'`, `include: ['tests/rules/**']`). Add `tests/rules/**` to the `exclude` in `vite.config.ts:49` so `npm run test:unit` does not need the emulator.
- Script `"test:rules": "firebase emulators:exec --only firestore --project demo-postl \"vitest run --config vitest.rules.config.ts\""`. The `demo-` project id means the emulator can never touch `postl-0`. It needs the global Firebase CLI (15.38.1 and Java 23 are installed locally). Do not add `firebase-tools` as a devDependency: it is large and would add `npm audit` findings.
- The tests load `firestore.rules` with `initializeTestEnvironment({ projectId: 'demo-postl', firestore: { rules: readFileSync('firestore.rules','utf8') } })`. They use `alice` (owner), `bob` (another signed-in user) and an unauthenticated context. Seed data goes through `withSecurityRulesDisabled`.

**Commit 2: rules fixes.**
- Add a helper `validList(field, maxItems)` alongside `validString`.
- Apply the size checks on **create and update** for every client-written string field. Caps: the existing ones, plus `posts.imagePrompt` 3000, `topic`/`tone`/`model`/`category`/`repurposedFrom` 80, `brandId`/`campaignId` 128. `brands`: `audience`/`vocabularyUse`/`vocabularyAvoid` 2000, `industry` 120, `ctaStyle` 500. `campaigns`: `audience`/`offer`/`notes` 3000, `status` 40, `startDate`/`endDate` 40, `channels`/`tags` at most 20 items. `feedback`: `prompt` 3000, `result` 12000, `engine`/`platform`/`contentType` 80. The server already clips what reaches the prompt (`generationContext.service.js:10-29`), so these caps only bound storage. They must be at least as large as anything the UI can send today.
- Key whitelists. On **create**: `request.resource.data.keys().hasOnly([...])`, listing exactly the keys the code above writes.
  - `posts`: the union of the `GeneratePost` and `RepurposeStudio` payloads.
  - `brands`: the `BrandVoiceForm` payload plus `createdAt`.
  - `campaigns`: the `CampaignForm` payload plus `createdAt`.
  - `feedback`: the `GeneratePost.tsx:354` payload.

  On **update**: `request.resource.data.diff(resource.data).affectedKeys().hasOnly([...])`. That checks only the changed keys, so old documents with legacy fields, and the server's `voiceProfile`, still update. Clients may not write `voiceProfile` or `voiceProfileUpdatedAt`; only the Admin SDK writes them. The engineer re-greps every client write before finalising the lists.
- Delete the `users/{userId}` block, so the collection is denied by default. Old `users` documents, if any, are still exported and deleted by spec 012 through the Admin SDK.
- No catch-all `match /{document=**}` is needed: the default is deny. The tests prove it.

## Tests (the acceptance list; one `describe` per collection)
For each of `posts`, `brands`, `campaigns`, `feedback`:
1. alice can do exactly what the app does: create with the real payload shape (copy the key sets from the code), get, list with `where('userId','==','alice')`, and the app's updates. Delete works for posts, brands and campaigns. Feedback update and delete are denied for everyone.
2. bob cannot get, update or delete alice's document. bob cannot list with `where('userId','==','alice')`. A list without a `userId` filter is denied, even for alice.
3. An unauthenticated client cannot create, get, list, update or delete.
4. alice cannot create a document with `userId: 'bob'`, and cannot update her document to `userId: 'bob'`.
5. Size limits hold on create **and** update: one character over a cap is denied, exactly at the cap is allowed (at least `content`, `sampleContent`, `description`, `keyMessage`, `feedback.result`). Lists over 20 items are denied.
6. An extra unknown key (`isAdmin: true`) is denied on create and update. Updating a seeded brand that already has `voiceProfile` and a legacy field succeeds when only form fields change. Writing `voiceProfile` from the client is denied.

Plus:

7. `usageQuotas/alice_generation_2026-12-04`: alice, bob and anonymous cannot get, list, create, update or delete it, even when seeded with `uid: 'alice'`.
8. `users/alice`, `_postl_health/startup-check` and an unknown `secrets/x`: all access is denied for alice and anonymous.

## Out of scope
- Storage rules (the app uses no Cloud Storage).
- Composite indexes (`firestore.indexes.json` is unchanged).
- Backend Admin SDK access, which bypasses rules by design. Ownership there is enforced in code (`generationContext.service.js:51`).
- The Auth emulator (spec 012 adds it).

## Deploy
The rules reach production only through `firebase deploy --only firestore:rules --project postl-0`. That is a **Firebase production change**: per COMPANY.md "Needs the human" and the product-lead rules, the main session asks the human for approval at the M1 push, even though the CLI is already logged in locally. Before deploying, run `firebase deploy --only firestore:rules --dry-run` (compiles against the live project without releasing). After deploying, the main session repeats the qa-user must-not-break run against the local app, which talks to production Firestore. Until then, local QA runs against the **old** production rules; the emulator tests are the proof for the new ones.

## CI
Yes, it can run there. Add a job `rules` to `.github/workflows/ci.yml` on `ubuntu-latest`:
- `actions/setup-node@v4` (from `.nvmrc`, as the existing jobs do) and `actions/setup-java@v4` with `distribution: temurin, java-version: '21'`. firebase-tools 15's Firestore emulator needs JDK 21+; ubuntu runners default to an older JDK.
- `npm ci`, then `npm install -g firebase-tools@15`, then `npm run test:rules`.
- Optionally `actions/cache` on `~/.cache/firebase/emulators`.

No secrets are needed, because the `demo-postl` project is offline.

## Flag
none.

## Acceptance criteria
1. Commit 1: `npm run test:rules` starts the emulator, runs the tests and exits 0 against the current rules. Expected failures for the gaps are marked and named after them.
2. Commit 2: `npm run test:rules` exits 0, with every test in the list above passing and none skipped or marked failing.
3. `npm run test:unit` does not start or need the emulator, and still passes.
4. `firebase deploy --only firestore:rules --dry-run --project postl-0` compiles the new rules with no errors. This needs only the existing local login and releases nothing.
5. The CI `rules` job passes on the PR or push.
6. Full gate in COMPANY.md "Before every commit" passes.
7. qa-user (desktop and 375 px) runs the must-not-break check. This mainly proves the UI still sends the payloads the tests encode, because production rules change only at deploy. After the approved deploy, the main session runs it once more: brand create and edit, campaign create, edit and status change, generate (post saved), Library favourite and status and delete, Repurpose save, feedback.

## Must not break
Sign-in, generation with and without a brand, repurpose, history, brand and campaign saving.
