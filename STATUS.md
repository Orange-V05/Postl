# POSTL status

One entry per cycle, newest last. See `COMPANY.md` for goals and how cycles run.

## Cycle 1 — 2026-12-03 — M0 Truthful screens (spec 001)

**Shipped** (local commits, not pushed)
- `99cc340`: the result view's "Engagement" ring is now **Platform Fit**, with the backend's thresholds (Strong fit / Usable / Needs work) and a line saying what it checks and that it is not a prediction of reach or engagement. A score of 0 now shows. The made-up "Momentum %" tile is replaced by Sentences. The duplicate "349 / 25" character counter is gone; the platform-limit bar ("349 / 3000") is the only count.
- `92ee24c`: the studio starts on the **General** topic instead of Tech & AI. Topic buttons expose `aria-pressed`.
- `eb4835d`: COMPANY.md, the five agent roles, spec 001.
- Tests: 87 → 95. The new result-view tests fail on the old code.

**Process notes**
- Designer: the backend always sends its own disclaimer ("heuristic Platform Fit Score…"), so the line saying what is checked would never have shown. The engineer now always shows the plain line. Reviewer accepted this deviation from the spec.
- Reviewer: approved with no blockers.
- New agent types in `.claude/agents/` load only in a new session; this cycle ran each role as a general-purpose agent working from its role file.

**User test (qa-user, local, signed in)**
- Must-not-break: sign-in, generation without a brand (4.9 s) and with a brand (29 s, Voice Match 75), repurpose, Library, brand and campaign save and delete all **pass**. No console errors.
- Criterion 9 passes on unbranded, branded and multi-variant results. Criterion 8 passed: the "General" chip is selected on load; the `topic: 'general'` payload check is covered by a unit test, since the browser tools cannot read request bodies.
- Findings for later, most severe first:
  1. "Generate 3 variants" returned 2 variants; variant 1 was word for word the previous draft; the meta chip said 22.9 s when the wait was about 2 minutes.
  2. On variant 2, Framework and Pro Tip still show variant 1's values (stats and Voice Match update correctly).
  3. The meta row says "Local" for a cloud provider (Pollinations).
  4. Icon-only edit and delete buttons on brand and campaign cards have no accessible name; Escape does not close the nav menu.
  5. The Meridian scroll readout overlaps the right edge of the score panels at about 620 px; the empty brand panel says "on the left" in the stacked layout.

**Next**
- Cycle 2 (fix, M0): the result view's remaining untrue or stale information: QA findings 1–3, so variants, timing, framework, tip and the engine label all match the variant on screen.
- Then spec 002 (M0): History and Repurpose show Platform Fit, labelled and explained; and decide the real TikTok and ad character limits, where the frontend and backend disagree.
- Then M1: the Voice Check page, behind the `voiceCheck` flag, with the feature-flag helpers.
- Open question for the human: production's `/api/ready` only checks that Firebase Admin started, so it cannot show which key Render uses (see the cycle 1 summary). **Resolved:** the human confirmed Render uses `8060bd57`. Retested old key `8843ce1a`: it still works (the earlier UNAUTHENTICATED results were all caused by the clock skew). Revoking `8843ce1a` and `94ce3ab3` is the human's call.

## Cycle 2 — 2026-12-03 — M0 fix: the result view follows the variant (spec 002)

**Root cause found by product-lead:** "Generate 3 variants" started its strategy list at Authority again, so its first call sent the provider a byte-identical request to the draft already on screen (same text back) and used a queue slot. That pushed the third variant past Pollinations' 100 s queue cap, and `allSettled` dropped it silently. The time chip showed only the first call's latency. POSTL's own cache was not the cause.

**Shipped** (local commits, not pushed)
- `1b136c7` backend: optional `strategies` in the request; each variant carries `strategyId` and `provider.local`; the response lists `failedVariants`. Requests without `strategies` (Generate, repurpose) are unchanged.
- `b1839cb` result view: one object per variant, so Framework, Pro Tip, Hashtags, Platform Fit, Voice Match and the engine chip all follow the variant on screen; the engine chip says Local only for a local provider (it said Local for every cloud model).
- `d0799aa` "Generate 3 variants" keeps the draft as variant 1 ("Your draft") and asks only for the two other strategies; missing variants are reported ("2 of 3 drafts…"); a failure keeps the draft on screen; the time chip shows the wall-clock wait.
- Tests: 95 → 109 (7 new backend tests, 7 new frontend tests). Each intermediate commit was tested on its own.
- Designer: notice ending now points at Generate (the variants button is gone by then); switcher row wraps on narrow screens; engine chip has a tooltip. Reviewer: approved, no blockers.

**User test (qa-user, local)**
- Criterion 13: all four steps pass. 3 variants came back; Framework, Pro Tip and Platform Fit followed every switch; engine chip "Cloud"; time chip 83.7 s vs ~83 s observed (old code would have shown 33.7 s). Branded generation with Voice Match 75, repurpose, Library, brand and campaign save and delete all pass. No console errors after reload.
- Findings for later:
  1. Leaving the Studio tab (Library, Repurpose, Brand) clears the result, so a user loses their variants by switching tabs. This also stopped qa-user checking the switcher row at mobile width and in light mode.
  2. Switching variants replays the typing animation; while it runs, the stats and score panels disappear and the page scroll jumps.
  3. A Platform Fit factor says "could align more clearly with engagement" when the goal is authority: backend wording.
  4. Pollinations returned a 149 ms answer identical to an earlier run's post, which suggests a provider-side cache; Regenerate with an unchanged brief also returns POSTL's own cached draft for an hour (spec 002 out of scope).
  - Not a bug: the brief scored 60 on the unbranded variants request and 100 on the branded one, because the brand fills audience, CTA and context.

**Process notes**
- The five agents loaded as their own types this cycle (engineer and designer did their own work; the coordinator only staged and committed).
- Splitting commit (b) out of files shared with (c) caused a `git stash pop` conflict; the final files were restored exactly from the kept stash and checked against it before committing. Next time: stage intermediate versions with `update-index` and test with a separate worktree instead of stash.

**Next**
- Cycle 3 (M0): spec 003, History and Repurpose show Platform Fit labelled and explained (they still show an unexplained score, sorted "By engagement score"); decide the real TikTok and ad character limits.
- Cycle 4 (M0): the result survives switching Studio tabs; switching variants doesn't replay the typing animation; Regenerate skips the cache.
- Cycle 5 (M0, operations): at startup the backend does one real Firestore read and logs whether the key works (no key material in the log); `/api/ready` reports that result instead of "Admin initialized".
- Cycle 6 (M0, operations): fix the backend `npm audit` findings. As of 2026-12-03: 2 critical (`proxy-addr`, `websocket-driver`), 4 high (`@fastify/busboy`, `@grpc/grpc-js`, `body-parser`, `joi`) and 11 moderate, all with non-major fixes available. Gate plus a full qa-user must-not-break run.
- Then M0 is ready to push.
- Keys: the human revoked the old keys on 2026-12-03. A retest minutes later showed `8843ce1a` still minting tokens and reading Firestore; recheck before the M0 push.
- Then M1: the Voice Check page, behind `voiceCheck`.
