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
- Open question for the human: production's `/api/ready` only checks that Firebase Admin started, so it cannot show which key Render uses (see the cycle 1 summary).
