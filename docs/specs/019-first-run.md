# 019: First run is creating Your Voice: three posts, your profile, your first draft
Goal: M2 "Voice first": "first-run onboarding: paste 3 posts → the voice profile appears → a first draft with Voice Match, within 2 minutes, no empty dashboards" (COMPANY.md roadmap). Depends on specs 021 (words), 013 (`VoiceMatch` component), 014 (progress block), 015 (`ErrorNotice`) and 018 (preview and post counting); 022 should land first so a new user sees no Campaign tab.

> **One flow, two doors.** The "Your Voice" creation flow *is* first run. A brand-new user lands in it; an existing user reaches the same flow through "Add a voice". Built in the current look (existing tokens, classes and components); M3 restyles it.

## Problem
- A new account lands on the Studio (`src/pages/Signup.tsx:53` → `/dashboard`; `src/pages/Dashboard.tsx:132`, default tab `generate`) with an empty result box ("Your draft will appear here", `src/components/studio/PostResultView.tsx:607-611`) and a long control panel (`src/components/GeneratePost.tsx:384-520`). Nothing mentions their own writing (STATUS.md cycle 8 finding: "a brand-new user sees no hint toward creating a brand").
- With no voices the Voice picker is hidden (`src/components/studio/ContextSelector.tsx:109`), so a first draft has **no Voice Match** (decision log 2026-12-03). The core promise is invisible on the first visit.
- Getting a scored draft takes: Brand tab → New → nine fields (`src/components/BrandVoiceForm.tsx:38-48`) → Save → Studio → pick → brief → Generate.

## Change

### Who sees it
- Flag `firstRun` on. A signed-in user **with no voices** (empty `brands` list) who has not skipped or finished first run on this device lands in the flow in place of the Studio panel, on any arrival at `/dashboard` (after sign-up, sign-in or reload). While voices load, the Studio area shows the existing loader, not the empty studio (no flash).
- Users with at least one voice never land in it. "done" / "skipped" are stored in `localStorage` under `postl:firstRun:<uid>`; the voice list is the main signal, so a voice created on another device suppresses it.
- `?firstRun=1` on `/dashboard` forces it for any signed-in user (QA, links); ignored with the flag off.
- **"Add a voice"** (Your Voice tab, its empty state from spec 015, and the Studio's "Add your voice" line) opens the same flow with the flag on. Editing an existing voice still uses the full form (`BrandVoiceForm`), which keeps all nine fields. With the flag off, "Add a voice" opens the form as today.
- The header and tabs stay visible; other tabs work. Returning to the Studio tab during the flow returns to the same step.

### The flow (one page, three sections revealed in order; one column at 375 px)
1. **"Paste three of your posts."** Three labelled textareas (Post 1, 2, 3) with character counts; "Whose voice is this?" defaulting to "My voice" (saved as `brandName`, max 120; people writing for clients type the client's name). Beside them on desktop, below on mobile: `VoiceProfilePreview` (spec 018) filling in as they type. "Save my voice" is enabled when all 3 posts are readable (20+ characters, the engine's minimum) and the joined text is within the 12,000-character limit (`firestore.rules`, `BRAND_LIMITS.sampleContent` in `src/lib/fieldLimits.ts`); otherwise it says what is missing ("Post 3 needs a few more words").
2. **Save:** posts are joined with `\n\n---\n\n` (each textarea is exactly one sample, spec 018) and saved as a document in `brands` **through the same code as the form**: extract the payload and `addDoc` from `BrandVoiceForm.tsx:133-158` into `src/lib/brands.ts` (`createBrand(db, uid, fields)`), used by both; then `compileBrandVoice` (`src/api/client.ts:150-155`). The section shows the server's summary (sample count, confidence, signature words) under "This is your voice". If compiling fails, it continues ("Your profile will be measured with your first draft."; the server compiles at generation). If saving fails, `describeSaveError` is shown and the posts are kept.
3. **"Now a first draft in your voice."** One brief field ("What do you want to post about?"), a platform choice of X, LinkedIn and Instagram (default LinkedIn, each with its default format from `src/components/studio/FormatSelector.tsx`), and "Write my draft". It calls `generatePost` with `brandProfileId` = the new voice, `campaignId: null`, the user's model preference and default tone; shows spec 014's progress block; then the draft and the full `VoiceMatch` (spec 013). The draft is saved to Library with the same fields as a Studio draft: extract `postData` / `addDoc` from `GeneratePost.tsx:262-277` into `src/lib/posts.ts`, used by both. Errors use `ErrorNotice` (spec 015); a quota error says the voice is saved and offers "Go to the Studio".
4. **Finish:** "Open in the Studio" marks first run done and switches to the Studio with the new voice selected in Voice and the draft on screen (pass `initialBrandId` and the result into `GeneratePost`; `ContextSelector` resolves a selected id on reload, `ContextSelector.tsx:98-104`). Opened from "Add a voice", step 3 is offered but optional: "Done" after step 2 returns to the Your Voice list.

### Skipping
- "Skip for now" at the top of every step marks first run skipped and shows the normal Studio, with spec 015's "Add your voice" line. Voices already saved are kept.

### State
- Step, posts, name and brief live in the flow component; posts and name are mirrored to `sessionStorage` (`postl:firstRun:draft`) so a reload or tab switch keeps them, and cleared on save. Nothing new is written to Firestore beyond the voice and the post, through existing paths and rules; no Firestore rules or index changes.

### Timing
- Target: landing to Voice Match on screen in under 2 minutes for someone with posts ready to paste, on the free tier with an idle queue. One generation. The result's time chip (spec 014) lets QA measure it.

## Out of scope
- Sign-up page changes, onboarding emails (POSTL sends none).
- Importing posts from social accounts or URLs (later roadmap item 1).
- Variants, campaigns, tone or topic pickers in the flow.
- Storing first-run state in Firestore (needs a rules change); cross-device "skipped".
- Trimming the nine-field form; visual design (M3); the critic loop (M6).

## Flag
`firstRun`: `VITE_FLAG_FIRST_RUN` through `src/config/flags.ts`. Default off; switched on in code after qa-user and reviewer pass. No backend flag: the flow uses existing endpoints.

## Acceptance criteria
1. `Dashboard` tests (mocked `loadOwnedDocs`): flag off → Studio, no first-run text, regardless of voices or `?firstRun=1`. Flag on, 0 voices, no localStorage → heading "Paste three of your posts" renders and "Your draft will appear here" does not; while voices load, neither renders (loader shown). Flag on, 1 voice → Studio. Flag on, 1 voice, `?firstRun=1` → flow. Flag on, 0 voices, `postl:firstRun:<uid> = skipped` → Studio.
2. Flow test: "Save my voice" is disabled with two posts and with a 10-character third post (reason shown); enabled with three readable posts.
3. Flow test: saving calls the shared `createBrand` with `sampleContent` equal to the three posts joined by `\n\n---\n\n`, `brandName` "My voice" and `userId`; then `compileBrandVoice` with the new id; the summary shows the mocked "3" and "medium". `BrandVoiceForm`'s tests still pass using the same helper.
4. Flow test: when `compileBrandVoice` rejects, the flow reaches step 3 with "measured with your first draft"; when `createBrand` rejects, the error shows and the three posts remain.
5. Flow test: "Write my draft" calls `generatePost` with `brandProfileId` = the new id, `campaignId: null` and the platform's default format; on success the `VoiceMatch` meter shows and the shared `savePost` is called once. A rejection shows `ErrorNotice` and saves no post.
6. Flow test: "Skip for now" at step 1 sets `postl:firstRun:<uid>` to `skipped` and renders the Studio; "Open in the Studio" sets `done` and the Studio's Voice select has the new voice selected.
7. Flag on: "Add a voice" in the Your Voice tab opens the flow; "Done" after step 2 returns to the list with the new voice in it. Flag off: it opens the form.
8. Posts and name survive unmount/remount via `sessionStorage` and are cleared after a successful save.
9. No text in the flow contains "brand" (spec 021).
10. Gate: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
11. qa-user, emulated stack, `VITE_FLAG_FIRST_RUN=true`, campaigns flag off, at most 2 generations, 1280 px then 375 px, screenshots of every step, the three sample posts from the qa notes:
    1. Sign up a throwaway `qa-<n>@postl.test`. Start a stopwatch at the dashboard: it shows the flow, not an empty Studio, and no Campaign tab.
    2. Paste the posts: traits and signature words appear; "3 posts read", "Medium". Save my voice → "This is your voice". Brief, "Write my draft" (1): progress block, then Voice Match. Stop the stopwatch: pass under 2 minutes; if the free AI queue made it longer, record the estimate shown and the wait as a finding.
    3. Voice Match shows score, band in words, differences, "Based on 3 writing samples". The draft is in Library. "Open in the Studio": the voice is selected, the draft is on screen. Reload: the Studio, not the flow.
    4. As the seed user: Your Voice → "Add a voice" opens the flow; save a "QA client" voice, "Done": both voices listed. Delete "QA client".
    5. At 375 px, a second throwaway user: "Skip for now" lands in the Studio with the "Add your voice" line; `?firstRun=1` reopens the flow; repeat step 2 (2). No horizontal scroll; the preview sits below the posts.
    6. Flag off (restart): a new throwaway user lands on the Studio; `?firstRun=1` is ignored.

## Must not break
Sign-in, generation with and without a voice in the Studio, "Generate 3 variants", repurpose, history, voice saving through the form (now via the shared helper), campaign saving (flag on). With `firstRun` off nothing changes for anyone. No paid credits, no Firestore rules, Render or Firebase changes.
