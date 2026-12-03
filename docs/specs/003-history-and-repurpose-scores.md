# 003: History and Repurpose show Platform Fit, and one set of character limits

Goal: M0 "Truthful screens" (COMPANY.md roadmap: "History and Repurpose label their scores"; guardrail "every score says what it measures"). Follows spec 001's "Out of scope" and STATUS.md cycle 2 "Next" and finding 3.

## Problem

### 1. History shows an unexplained score and sorts "By engagement score"

- `src/components/PostHistory.tsx:27` types the score as `engagementScore`. The sort menu offers "By engagement score" (`:261`), sorting on `b.engagementScore || 0` (`:110`). Each card shows a bare coloured number with 75 / 50 thresholds and no caption, tooltip or accessible name (`:472-480`; the comment at `:464` says "Favorite + engagement").
- Only repurposed posts have that field: `src/components/RepurposeStudio.tsx:263` saves `engagementScore: asset.analysis?.score ?? null`. The studio saves `platformFitScore` (`src/components/GeneratePost.tsx:250`). So studio posts never get a badge, and sorting by score puts every studio post at 0, level with a repurposed post that really scored 0.
- `post.engagementScore && …` (`:472`) hides a real score of 0.
- The number is the backend's Platform Fit Score (`backend/src/services/generation/strategy.service.js:3-30`), which says of itself "not a prediction of reach or engagement" (`:29`). Calling it "engagement score" says the opposite.
- Firestore: the `posts` create rule checks only a few string fields and has no field allow-list (`firestore.rules:12-17`), so writing `platformFitScore` (number or null) from Repurpose needs no rules change. The studio already writes it today.

### 2. Repurpose result cards show a bare score with the wrong thresholds

- `RepurposeStudio.tsx:62` reads `asset.analysis?.score`; `:89-97` show it as a coloured number with no caption and 75 / 50 thresholds. The backend and the studio use 80 / 60 ("Strong fit" / "Usable" / "Needs work", `strategy.service.js:28`, `src/components/studio/PostResultView.tsx:121-129`).
- The Repurpose objective menu sends ids the backend does not know: `lead_gen` and `brand_awareness` (`RepurposeStudio.tsx:35-39`; the backend ids are `lead-generation` and `awareness`, `contentDefinitions.js:18`). The repurpose controller does not validate them (`backend/src/controllers/repurpose.controller.js:6`, `:34`), so `objectiveSignal` falls back to `/.*/` (`strategy.service.js:47`) and every such draft gets the full 20 objective points. Platform Fit on those cards is inflated by up to 10 points, and the prompt says "Objective: lead_gen".

### 3. Two sets of character limits

| Platform | Result view bar (`PostResultView.tsx:77-79`) | Backend (`contentDefinitions.js:1-9`), used by the prompt (`promptBuilder.js:58`) and Platform Fit's length factor (`strategy.service.js:9-10`) | Studio "Platform rule" card (`GeneratePost.tsx:66-73`) |
|---|---|---|---|
| TikTok | 2,200 | 300 | "60 sec script" |
| Ad Copy | 600 | 500 | "Conversion copy" |
| Twitter / Instagram / LinkedIn | 280 / 2,200 / 3,000 | same | same |
| Email / Blog | no bar | 2,000 / 6,000 | no number |

A 1,000-character TikTok draft shows "Fits TikTok" while losing 14 of Platform Fit's 25 length points. The model is told TikTok's maximum is 300 characters, which is about 20 seconds of speech, while the studio promises a 60-second script.

**Which numbers are right depends on the content type**, because TikTok and Ad Copy are not one kind of text:
- **TikTok caption**: a real platform limit. TikTok raised it from 2,200 to 4,000 characters in 2023. Use 4,000. (Product-lead's understanding, not checked against TikTok's help centre in this repo. If the engineer or designer finds a different current figure, use that and note it in the commit message.)
- **TikTok script**: spoken, so the limit that matters is time, not a platform character count. The studio promises 60 seconds. At about 150 words a minute that is about 150 words, or roughly 1,000 characters. This is POSTL's suggestion, not a TikTok rule.
- **TikTok hooks**: a few alternative opening lines. 300 characters is a reasonable suggestion (today's number), not a TikTok rule.
- **Ad Copy**: the `ad` platform is not tied to an ad network, and each network has different fields and limits. There is no true single limit. Keep 500 as POSTL's suggested length, and stop calling it a platform limit.
- **Email (2,000) and Blog (6,000)**: POSTL's suggestions too. Platform Fit already penalises drafts above them, so the result view should show them, labelled as suggestions.
- Twitter 280, Instagram 2,200 and LinkedIn 3,000 are real platform limits for posts and stay.

`GET /api/models` already returns `platforms[...].maxChars` (`backend/src/routes/models.routes.js:15`, typed in `src/api/client.ts:150-151`), but the result view should not need a second request to show a number the server already used. The simplest single source of truth is to send the limit that scored the draft with the draft.

### 4. Other wording that suggests a prediction

`grep -rni "engagement\|momentum\|viral\|reach\|predict" src/` (non-test files) finds, besides History and Repurpose:
- "engagement" as a goal the user picks (`RepurposeStudio.tsx:35` "Drive engagement", `CampaignForm.tsx:35,49`, `ContextSelector.tsx:40,62`) and in a sample brief (`GeneratePost.tsx:48`). These name the user's objective, not a forecast. No change.
- `PostResultView.tsx:121`: "Not a prediction of reach or engagement." Correct. No change.
- "reach" in error messages (`client.ts:84,191`, `authErrors.ts:48`). Network wording. No change.

Backend wording (STATUS cycle 2 finding 3): the objective factor says "The content could align more clearly with engagement." (`strategy.service.js:18-19`). The user never chose "engagement": with no campaign, the studio sends it as the default (`ContextSelector.tsx:62`), and the draft on screen was labelled "Authority / Educational", which is the variant strategy, not the objective. The sentence names an internal id and reads like advice to chase engagement. Factors are not rendered in the UI today (only typed, `client.ts:102`), but they are in the API response and will be shown once Platform Fit gets a breakdown.

## Change

What the user sees:

1. **History labels the score.** Each post that has a score shows a badge reading "Platform Fit 72", coloured with the 80 / 60 thresholds. The badge's accessible name is "Platform Fit 72 of 100", followed by the same explanation as the studio: "Checks length, opening line, readability, call to action, tone and fit with your goal. Not a prediction of reach or engagement." Use visually hidden text, not only `title`. A `title` with the same sentence for mouse users is fine as well. A score of 0 shows. Posts with no score show no badge.
2. **History reads either field.** The score is `platformFitScore ?? engagementScore`, so studio posts get a badge for the first time and old repurposed posts keep theirs. No migration: stored documents are not changed.
3. **History sorts "By Platform Fit".** Highest first. Posts with no score come after every scored post, including posts that scored 0.
4. **Repurpose cards label the score.** The card badge reads "Platform Fit 72" with the 80 / 60 colours and the same accessible name as History. The one-line explanation appears once above the result cards when there are results (designer's call if it fits better elsewhere, but it must be on screen, not only in a tooltip).
5. **Repurpose saves `platformFitScore`.** New saves write `platformFitScore` instead of `engagementScore`. The other saved fields are unchanged.
6. **Repurpose sends objective ids the backend knows.** "Generate Leads" sends `lead-generation`, "Build Awareness" sends `awareness`. Labels unchanged.
7. **One set of character limits, chosen by content type.**
   - Backend: one helper, e.g. `charLimitFor(platform, format)` in `contentDefinitions.js`, returns `{ max, kind }` with `kind` `'platform'` (a real platform limit) or `'guide'` (POSTL's suggestion). Values: Twitter 280, Instagram 2,200 and LinkedIn 3,000 as `platform`; TikTok caption 4,000 `platform`, TikTok script 1,000 `guide`, TikTok hooks 300 `guide`; Ad 500, Email 2,000 and Blog 6,000 as `guide`. The prompt's "Platform max characters" line, Platform Fit's length factor and `PLATFORMS[...].maxChars` all come from it. (`maxChars` stays on `PLATFORMS` for `/api/models`, set to each platform's default-format value.) Bump `PROMPT_TEMPLATE_VERSION` (`promptBuilder.js:14`), because the TikTok prompt changes and the old cached drafts were scored against 300.
   - Each variant's `analysis` gains `charLimit: { max, kind }`, the limit Platform Fit used.
   - Result view: the character bar uses the variant's `analysis.charLimit`. The hard-coded `platformLimits` table (`PostResultView.tsx:77-79`) goes. With no `charLimit` (old cached response), the bar is hidden rather than guessed. Wording: for `platform`, as today ("Fits TikTok", "N characters over the TikTok limit"); for `guide`, something like "Within the suggested length" / "N characters over the suggested length for Ad Copy" (designer owns the words). Either way the count reads "N / max".
   - TikTok scripts generated after this ask the model for up to 1,000 characters instead of 300. That is intended: it matches the 60-second promise.
8. **Objective factor wording.** The objective factor names the goal in plain words and says what it looked for, e.g. "Looked for signs of your goal (engagement: a question, or an invitation to reply, share or save) and found some." / "…and found none." Use one short plain-language description per objective in `strategy.service.js`, next to its pattern. No change to scoring.

Implementation notes (not prescriptive beyond this):
- Put the explanation sentence, the thresholds and the label function in one small shared module, e.g. `src/lib/platformFit.ts` (`PLATFORM_FIT_EXPLANATION`, `platformFitLabel(score)`, `platformFitTone(score)`), and use it in `PostResultView`, `PostHistory` and `RepurposeStudio`. `PostResultView`'s existing text must not change.
- Keep the existing badge classes (`text-success bg-success/10`, `text-warm …`, `text-danger …`). No retheme.
- Suggested commits: (a) shared Platform Fit helper; History badge, read-either-field and sort; Repurpose badge, explanation, `platformFitScore` and objective ids. (b) Backend `charLimitFor` and `analysis.charLimit`, the prompt version bump, and the result view bar reading it. (c) Objective factor wording.

## Out of scope

Follow-ups, most severe first. Each should be its own spec:
- **Likely broken: some platform and format pairs are rejected.** The studio offers every content type on every platform (`src/components/studio/FormatSelector.tsx:5-14`) and starts at `single` (`GeneratePost.tsx:153`). The server rejects pairs a platform does not list (`generation.service.js:14-15`, `contentDefinitions.js:2-8`): TikTok, Email, Blog and Ad Copy do not list `single`. Repurpose's "Email copy" and "Blog snippet" targets send `email-single` and `blog-single` (`RepurposeStudio.tsx:29-30`), which would also be rejected. This was found by reading the code and has not been reproduced. qa-user should confirm it with no generation, by watching for `invalid_platform_format` if it happens anyway. If confirmed, it is the next spec.
- **Repurpose tones the backend does not know** (`inspirational`, `educational`, `empathetic`, `authoritative`, `RepurposeStudio.tsx:42-45`, vs `TONES` in `contentDefinitions.js:16`): the prompt falls back to professional instructions and the tone factor gives full points.
- **The studio's "Launch brief" ring** (`GeneratePost.tsx:76-80`, `:383-404`) shows an unexplained 0-100 score labelled "Launch-ready" / "Strong brief", based on word count and punctuation. It doesn't claim to predict reach, but it doesn't say what it measures either. It should be explained, or replaced by the backend's Brief Score.
- **The "Platform rule" card** (`GeneratePost.tsx:66-73`) is a third, hand-written list of limits. Its numbers agree with this spec for Twitter, Instagram, LinkedIn and TikTok scripts, so it is left alone. It could later read `/api/models`.
- **Per-format limits elsewhere**: LinkedIn articles, email subject lines and Twitter threads have their own real limits. Only TikTok's formats are split here.
- The objective silently defaulting to `engagement` when no campaign is chosen (`ContextSelector.tsx:62`, schema default `generation.schema.js:12`).
- Showing Platform Fit's factor breakdown in the UI.
- Migrating stored `engagementScore` fields. Removing the `engagementScore` read path, which needs a migration first.
- No Firestore rules, Render, Firebase or paid-credit changes.

## Flag

none

## Acceptance criteria

Tests mock Firestore (`firebase/firestore`, `../firebase`), `repurposeContent` and the provider registry. No real model calls.

1. `PostHistory` with mocked posts `{ platformFitScore: 72 }`, `{ engagementScore: 55 }` (old repurposed doc), `{ platformFitScore: 0 }` and `{}`: cards show "Platform Fit 72", "Platform Fit 55" and "Platform Fit 0"; the fourth card has no badge. Each badge's accessible name contains "Platform Fit" and "Not a prediction of reach or engagement" (query with `getByRole`/`getByLabelText` or the text of the visually hidden element, not `title`) (unit test).
2. With the sort set to "By Platform Fit", the order is 72, 55, 0, then the unscored post. The menu contains no "By engagement score" option (unit test).
3. Badge colours: 80 gets the success class, 79 and 60 get the warm class, 59 gets the danger class, in both History and Repurpose (unit test).
4. No rendered text in `PostHistory` or `RepurposeStudio` with results matches `/engagement score/i`. `/engagement/i` appears only in the "Not a prediction of reach or engagement" sentence and the "Drive engagement" objective option (unit test).
5. `RepurposeStudio` with a mocked result of two assets (scores 85 and 40): each card shows "Platform Fit 85" / "Platform Fit 40" and "Strong fit" / "Needs work", and the explanation sentence is on screen. Saving an asset calls `addDoc` with `platformFitScore: 85` and no `engagementScore` key. With no `analysis`, it saves `platformFitScore: null` (unit test).
6. Choosing "Generate Leads" and "Build Awareness" in Repurpose calls `repurposeContent` with `objective: 'lead-generation'` and `'awareness'` (unit test).
7. Backend: `charLimitFor` returns `{ max: 4000, kind: 'platform' }` for `tiktok`/`caption`, `{ 1000, 'guide' }` for `tiktok`/`script`, `{ 300, 'guide' }` for `tiktok`/`hooks`, `{ 500, 'guide' }` for `ad`/`ad`, and `{ 3000, 'platform' }` for `linkedin`/`single`. `scorePlatformFit` on a 900-character TikTok script gets 25 length points, and on a 1,100-character one gets fewer than 25. Its `analysis.charLimit` equals `charLimitFor`'s result. The prompt for a TikTok script contains "Platform max characters: 1000" (new test in `backend/scripts/`, run with `node`).
8. Backend: for objective `engagement`, the objective factor's explanation names the goal in plain words and does not contain "could align more clearly". Every id in `OBJECTIVES` has a description (same test).
9. `PostResultView` given a variant with `analysis.charLimit = { max: 1000, kind: 'guide' }` and 1,100 characters shows "1100 / 1000" and "suggested length" wording, and not "limit". Given `{ max: 280, kind: 'platform' }` on Twitter, it behaves as today. Given no `charLimit`, there is no bar and no "/ 2200" or "/ 600" (unit test). `grep -n "platformLimits" src/components/studio/PostResultView.tsx` returns nothing.
10. Existing tests pass, including spec 001's Platform Fit tests and spec 002's variant tests (fixtures updated only for the new `charLimit` field). `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node --check` on each changed backend file, `node backend/scripts/voice-profile.test.mjs` and `node backend/scripts/generation-strategies.test.mjs` all pass.
11. qa-user, local and signed in, at most 2 generations and 1 repurpose:
    1. With no generation, open History. Any older repurposed post still shows its score, now as "Platform Fit N". "By Platform Fit" sorts scored posts first, highest first. Note whether studio posts now show badges.
    2. Repurpose one short note to LinkedIn and Twitter / X (one request). Both cards show "Platform Fit N" with a label and the explanation line. Save one. In History, it appears with its badge.
    3. Generate a TikTok **Video Script** without a brand. The bar reads "N / 1000" with suggested-length wording. Platform Fit shows as before. (If the request fails with `invalid_platform_format`, report it against the first out-of-scope item.)
    4. Generate a LinkedIn Single Post with a brand that has samples. Voice Match shows, the bar reads "N / 3000", and History shows the new post with a Platform Fit badge.
    5. With no generation, save and delete a brand and a campaign.

## Must not break

Sign-in, generation with and without a brand (Voice Match on branded drafts), "Generate 3 variants", repurpose (same outputs and partial-failure message), history (existing posts with only `engagementScore` still show and sort; favourite, status, copy and delete still work), brand and campaign saving. No migration of stored data. No Firestore rules, Render, Firebase or paid-credit changes.
