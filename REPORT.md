# POSTL — M0 report (2026-12-03 to 2026-12-04)

Covers everything since the start of this work on 2026-12-03 (baseline commit `e6c0e10`). Evidence comes from the test suite, the reviewer's checks and the qa-user's browser runs on the local app; details per cycle are in `STATUS.md`.

## 1. Significant improvements

| What | Before | Now | Evidence |
|---|---|---|---|
| Platforms that generate with the default format | 2 of 7 (Twitter, LinkedIn); the rest returned "does not support format 'single'" | 7 of 7 | qa-user checked every platform's format list and generated on TikTok, Email and Instagram (cycle 4) |
| Repurpose targets the server accepts | 3 of 6 always rejected (Instagram, Email, Blog) | 6 of 6 | unit test runs every target through the server's validator; qa-user repurposed to Instagram caption and Email newsletter |
| Saving a brand | spun forever (no Firestore database; no timeout) | saves in under 3 s; any write that hangs fails after 15 s with a clear message | qa-user, every cycle |
| "Generate 3 variants" | 2 of 3 came back, the first a copy of the draft on screen, time shown 33.7 s for an ~83 s wait | 3 of 3, your draft kept as variant 1, missing ones reported, time shown 83.7 s for ~83 s | qa-user cycles 1–2 |
| Untrue numbers on screen | "Engagement" ring, "Momentum %", "349 / 25" counter, "Local" for a cloud model, "By engagement score" | all removed or corrected; every score says what it measures and that it doesn't predict reach | unit tests fail on the old code |
| Proof that the database key works | none ("initialized" without contacting Google) | startup check logs "Firestore check ok" (≈300 ms) or "failed" with a hint | live: real key ok; revoked old key → UNAUTHENTICATED |
| Backend dependency advisories | 2 critical, 4 high, 11 moderate | 0 critical, 0 high, 8 moderate | `npm audit` |
| Automated tests | 73 tests in 12 files | 190 tests in 24 files, passing in a fresh checkout | `npm run test:unit` |

## 2. New features

- **Your brand's voice, measured.** Saving a brand with writing samples builds a voice profile (shown on the brand card: "Voice profile: 4 samples, medium confidence").
- **Voice Match on every branded draft:** a 0–100 score, a label ("Close to your voice") and up to three plain notes such as "Sentences run longer than yours (11 vs 6.6 words per sentence)". It follows whichever variant is on screen.
- **Drafts survive switching tabs**, including a generation still running.
- **Regenerate gives a genuinely new draft** instead of the cached one.
- **"Generate 3 variants" keeps your draft** and tells you if a variant didn't finish and why.
- **History and Repurpose explain their scores** (Platform Fit, with what it checks) and History sorts by it.
- **The format picker only offers formats that work** for the chosen platform.
- Live since 2026-12-03: brand and campaign pickers in the studio, loaded on the server; a clear message when the daily quota is used up; failed generations give the quota back.

## 3. Groundbreaking work — honestly

**Genuinely uncommon (we believe; not verified against every competitor):**
- **Voice Match is a measurement, not a promise.** Many AI writing tools let you upload samples and "write in your voice". POSTL also *measures* each draft against your own samples with a deterministic engine (no model call, free to run on every draft) and explains the gap in numbers. The profile is never sent to the model, so the score is an independent check.

**Good but ordinary:** Platform Fit scoring, multiple variants, repurposing one text to several platforms, per-platform limits, brand and campaign context, a post history. Comparable tools have these.

**Not built yet:** the things that would be most distinctive — the critic loop that revises drafts toward your voice, learning from your edits before posting, the free no-sign-in Voice Check page, and portable `.timbre` profiles — are on the roadmap (M1–M4), not in the product.

## 4. Old features improved

| Feature | Before | After |
|---|---|---|
| Score panel in the studio | "Engagement 90 · Excellent" | "Platform Fit 90 · Strong fit" + what it checks + "not a prediction of reach or engagement" |
| Character count | two counters, one comparing against the 25-point score ("349 / 25"); frontend and backend limits disagreed | one bar, from the same limit the prompt and the score use ("349 / 3000", or "suggested length" where there is no platform limit) |
| Variants | Framework, Pro Tip and scores stuck on variant 1; switching retyped the text | everything follows the variant on screen; switching is instant |
| Errors | shown as if they were a draft, with Copy and "Was this useful?" | an alert notice |
| Topic | defaulted to "Tech & AI" | defaults to "General" |
| Platform Fit goal check | said "engagement" whatever the goal | names the goal in plain words |
| Feedback | filed under whatever the controls showed | filed under the draft's own platform and brief |

## 5. Live vs local

**Live in production now** (Render backend at `50a8824`, pushed 2026-12-03; Render uses key `8060bd57`; Firestore database, rules and indexes deployed): the free Pollinations model, brand and campaign pickers with server-side context, quota refund and the 429 message, the 15 s write timeout, the voice engine code (not yet wired to any screen).

**Local only, waiting for the push** (30 commits): Voice Match on brands and drafts (4 commits), and all of M0 — the truthful result view, variants that follow the screen, History and Repurpose scores, one character limit, every platform working, drafts surviving tab switches, fresh Regenerate, the startup Firestore check, the backend audit fixes and LF checkouts, plus `COMPANY.md`, the agents, specs 001–006, `STATUS.md` and this report.

**Not verified:** whether the frontend on Vercel deploys automatically from `main` (there is a `vercel.json`; I can't see the Vercel project).

## 6. Known gaps

- **Slow on the free tier:** "Generate 3 variants" ≈ 88 s and repurposing to 2 targets up to ≈ 210 s, with only a spinner.
- **Duplicate drafts:** an identical brief returns a word-for-word identical draft (POSTL's one-hour cache on plain Generate, and Pollinations), so History collects duplicates.
- **"Email Subject"** sometimes returns a whole email.
- **Small UI issues:** Regenerate shows the empty placeholder while it runs; "Hashtags 0" in the stats while the card lists tags; the brief score calls 53 "Strong brief"; icon-only buttons have no accessible names; the Meridian scroll readout overlaps score panels at ~620 px.
- **Unverified facts:** the TikTok caption limit of 4,000 (marked in code to re-check).
- **Tests and tooling:** `cd backend && npm test` fails on the vitest-based backend tests (they pass under the root `npm run test:unit`); `/api/ready` stays "pending" on a deploy that never calls `listen` (e.g. Lambda).
- **Dependencies:** backend 8 moderate (`uuid`, needs firebase-admin 14); frontend `npm audit` 35 findings (2 critical, 14 high) not yet addressed.
- **Locally**, OpenRouter's configured models aren't found, so "Balanced Cloud" can be picked but doesn't work locally (production's `/api/ready` reported OpenRouter ready on 2026-12-03).
- **Untested:** sign-up (automated QA never creates accounts); old repurposed posts with only `engagementScore` in the UI (no such posts exist; covered by unit tests); Voice Match and the startup check in production (they arrive with this push).
