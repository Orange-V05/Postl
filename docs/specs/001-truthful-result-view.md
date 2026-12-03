# 001: Truthful result view

Goal: M0 "Truthful screens" (COMPANY.md roadmap; decision log 2026-12-03 "Remove the 'Engagement' ring and 'Momentum %' from the result view"). Also the guardrail "every score says what it measures".

## Problem

Three things in the studio's result view tell the user something untrue.

**1. An "Engagement" score and a "Momentum %" stat.**
- `src/components/studio/PostResultView.tsx:101-133` renders a ring captioned "Engagement" (`:128`) with the labels Excellent / Good / Needs Work at 75 / 50 thresholds (`:105-106`). Nothing on screen says what it measures.
- The number is the backend's Platform Fit Score: `src/components/GeneratePost.tsx:193` and `:265` set `engagementScore: …analysis?.score`, and `analysis` comes from `scorePlatformFit()` in `backend/src/services/generation/strategy.service.js:3-30`. That function scores length, hook, readability, objective fit, CTA and tone (`:9-25`), labels the result `strong` / `usable` / `needs-work` at 80 / 60 (`:28`), and returns the disclaimer "This is a heuristic Platform Fit Score, not a prediction of reach or engagement." (`:29`). The client already receives it (`src/api/client.ts:100`) but never shows it.
- The first stat tile is "Momentum" (`PostResultView.tsx:356`), computed in `analyzeContent` as `45 + hashtags×5 + questions×10 + words/4`, capped at 100 (`:47`). It is a made-up number shown as a percentage and reads as a forecast of how well the post will do.
- `strategyBrief.engagementScore && …` (`:449`) also hides a legitimate score of 0.

**2. A character counter that compares against the wrong number.**
- The strategy panel shows "Characters N / maxChars" (`PostResultView.tsx:452-460`). `maxChars` is set from the `length` factor's `max` (`GeneratePost.tsx:195`), which is the 25 points that factor is worth (`strategy.service.js:10`), not a character limit. A 349-character LinkedIn post showed "349 / 25" in red.
- The same view already has a correct character bar against the platform limit (`PostResultView.tsx:59-61`, `:369-392`: "Fits LinkedIn … 349 / 3000"). The second counter is a duplicate even when its limit is right.
- "Generate more" does not set `maxChars` at all (`GeneratePost.tsx:259-267`), so the counter appears or disappears depending on which button was used.

**3. Topic defaults to "tech".**
- `GeneratePost.tsx:117` initialises `topic` to `'tech'`. It is sent with every generation (`:168`, `:245`) and the prompt includes `Topic angle: ${request.topic}` (`backend/src/services/generation/promptBuilder.js:60`), so a coffee-shop announcement was drafted with "Topic angle: tech" unless the user noticed and changed it.
- `TopicSelector` offers `general` first, labelled "General" (`src/components/studio/TopicSelector.tsx:14`), and the backend schema defaults to `general` (`backend/src/validation/generation.schema.js:11`, values from `contentDefinitions.js:17`).

## Change

What the user sees after this spec:

1. **Platform Fit instead of Engagement.** The ring stays (same size, colours, animation) but is captioned "Platform Fit", with the backend's label in words: "Strong fit" (80+), "Usable" (60-79), "Needs work" (under 60), matching the backend thresholds rather than the old 75 / 50. Under the ring, one muted line says what it measures, using the backend's `disclaimer` when present and otherwise the fallback: "Checks length, opening line, readability, call to action and tone for this platform. Not a prediction of reach or engagement." A score of 0 is shown, not hidden.
2. **No Momentum tile.** The four stat tiles become Words, Sentences, Hashtags, Read. `momentum` is removed from `analyzeContent`. (Sentences is already computed there; no new heuristic is introduced.)
3. **One character counter.** The "Characters N / maxChars" block in the strategy panel is removed. The existing platform-limit bar at the top of the view is the only character count. `maxChars` is dropped from `strategyBrief` and from `GeneratePost`. The Platform Fit ring takes the full row.
4. **Topic starts at General.** The studio opens with "General" selected. Choosing another topic works as before.

Implementation notes for the engineer (not prescriptive beyond this):
- Rename the prop to say what it is, e.g. `strategyBrief.platformFit?: { score: number; label: string; disclaimer?: string } | null`, filled from `variant.analysis` in both `handleGenerate` and `handleGenerateMore`. Rename the component to `PlatformFitScore`. Remove the now-unused `FaFire` / `FaChartLine` imports if they are unused.
- Give the ring's container `aria-label="Platform Fit"` (role `region`) so it can be tested the same way as the Voice Match panel.
- Keep to existing tokens and classes (`--muted-color`, `--success`, `--accent-warm`, `--danger`, `text-xs`). No retheme.
- Suggested commits: (a) Platform Fit ring + remove Momentum, (b) remove duplicate character counter, (c) topic default.

## Out of scope

Follow-ups found while checking other screens; each should be its own spec:

- **History shows the same unlabeled score as "engagement".** `src/components/PostHistory.tsx:27` reads `engagementScore`, sorts "By engagement score" (`:110`, `:261`), and shows a coloured badge with no explanation (`:472-480`). Only repurposed posts have it: `RepurposeStudio.tsx:263` saves `engagementScore: asset.analysis?.score`, while the studio saves `platformFitScore` (`GeneratePost.tsx:220`), so studio posts never get a badge and the sort mixes populated and empty values. Proposed spec 002: write `platformFitScore` from Repurpose, read `platformFitScore ?? engagementScore` in History (existing documents keep the old field; no migration), relabel the sort "By Platform Fit", and give the badge a title/tooltip saying what it measures.
- **Repurpose result cards show a bare score.** `RepurposeStudio.tsx:62`, `:89-97` show a coloured number with no caption and 75 / 50 thresholds. Fold into spec 002.
- **Frontend and backend disagree on platform limits.** `PostResultView.tsx:60` has TikTok 2200 and Ad 600; `backend/src/services/generation/contentDefinitions.js:5,8` has TikTok 300 and Ad 500, and Platform Fit's length factor uses the backend values. A TikTok draft of 1,000 characters shows "Fits TikTok" while losing length points. Needs a decision on which number is the real limit; separate spec.
- **"Topic angle: general" in the prompt.** Harmless, so left as is; dropping the line when the topic is `general` is a possible backend tidy-up.
- Analytics (`src/pages/Dashboard.tsx:36-119`) only shows usage counts from the store (`src/store/useStore.ts:12-28`); it makes no engagement claim. No change.
- "Best Time" card: already labelled with its source ("Generic industry benchmark"); not changed here.
- Feature-flag helpers (also listed under M0 in COMPANY.md) are not part of this spec; per COMPANY.md they arrive with M1.

## Flag

none

## Acceptance criteria

1. In `PostResultView`, with `strategyBrief.platformFit = { score: 72, label: 'usable', disclaimer: 'This is a heuristic Platform Fit Score, not a prediction of reach or engagement.' }`, the region named "Platform Fit" contains "72", "Usable" and "not a prediction of reach or engagement" (unit test).
2. With no `disclaimer`, the region still contains the fallback text including "Not a prediction of reach or engagement" (unit test).
3. A score of 0 renders the region with "0" and "Needs work" (unit test).
4. No rendered text in `PostResultView` matches `/engagement/i` other than inside the "not a prediction of reach or engagement" sentence, and none matches `/momentum/i` or `/excellent/i` (unit test over a finished render, branded and unbranded).
5. The stat tiles read Words, Sentences, Hashtags, Read (unit test).
6. For `platform: 'linkedin'` and a 349-character draft, exactly one character count is on screen and it reads "349 / 3000"; the text "/ 25" does not appear (unit test).
7. `grep -rn "maxChars\|engagementScore" src/components/GeneratePost.tsx src/components/studio/PostResultView.tsx` returns nothing.
8. `GeneratePost` renders with "General" as the selected topic, and the first generation request body has `topic: 'general'` (unit test, or qa-user: open the studio, check the selected chip, generate, check the request payload in the network panel).
9. qa-user: generate a LinkedIn post without a brand, then with a brand, then use "Generate more". Each time the panel says "Platform Fit" with its one-line explanation, no "Engagement" or "Momentum" appears, and there is one character count.
10. `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs` all pass. The existing Voice Match tests in `PostResultView.test.tsx` still pass unchanged.

## Must not break

Sign-in, generation with and without a brand (including Voice Match on branded drafts), "Generate more" variants, repurpose, history, brand and campaign saving. Saved post documents keep the same fields (`platformFitScore` from the studio is unchanged). No backend, Firestore rules, Render or Firebase changes; no paid model credits.
