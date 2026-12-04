# 013: Voice Match, one shared component and its data
Goal: M2 "Voice first": Voice Match is the score the product is built around, so one component must carry it everywhere (result view, first run in spec 019, later the Voice Check page in M5). Supports G1 by making the score readable.

> **Visuals come with M3.** M3's identity makes the Voice Match **dial** the signature element (COMPANY.md "Visual identity"), and the human has not yet picked between the designer's two directions. This spec builds only the shared component, its data and its accessibility semantics, rendered **in the current look** (existing tokens and classes, the current panel's layout). No new bar, ticks, icons, chips or colours. M3 replaces the rendering inside this component with the dial; its props and tests must not need to change for that.

## Problem
- Voice Match is a small text block wired only into the result view (`src/components/studio/VoiceMatchPanel.tsx:13-38`, used at `src/components/studio/PostResultView.tsx:508`). First run (019) and Voice Check (M5) need the same thing.
- The band thresholds live only in the backend (`backend/src/services/voice/voiceProfile.js:156`); the frontend repeats the band names by hand (`VoiceMatchPanel.tsx:5`).
- No `role="meter"`: a screen reader hears "74 / 100" with no scale or meaning. The band is shown mostly by colour (`VoiceMatchPanel.tsx:10`, `:20`, `:22`).
- "Profile confidence: medium" (`:34`) does not say how many samples it rests on; `scoreVoiceMatch` does not return the sample count (`voiceProfile.js:154-163`).
- `signatureHits` (the user's recurring words found in the draft, `voiceProfile.js:139`) is sent but never shown.
- With 3 variants only the variant on screen shows its score; the switcher (`PostResultView.tsx:449-483`) gives no hint which sounds most like the user.
- With no notes the panel shows nothing between the score and the footnote (`VoiceMatchPanel.tsx:26`).

## Change
One component `VoiceMatch` in `src/components/voice/VoiceMatch.tsx`, replacing `VoiceMatchPanel`. Props: one score object (the `VoiceMatch` type from `src/api/client.ts:116-127`) and `size: 'full' | 'compact'`. It takes a single score so M6's critic loop can render two side by side later; no M6 UI now.

**Full** (result view, first run), content in this order, styled as the current panel:
1. "Voice Match" and "74 / 100", on an element with `role="meter"`, `aria-valuemin=0`, `aria-valuemax=100`, `aria-valuenow`, `aria-valuetext` such as "74 of 100: close to your voice".
2. The band **in words** next to the score ("Off voice", "Close", "Sounds like you"), so the band never depends on colour alone. Colour stays as today.
3. "Biggest differences": the server's notes (up to three, plus the avoided-words note) as a list; with none, "No big style differences from your samples."
4. "Your words in this draft: shipping, tiny" when `signatureHits` has any (up to 5), as plain text.
5. "Based on N writing samples (medium confidence)." and the server's `measures` sentence, which says it does not predict reach or engagement. That clause is always visible.

**Compact** (variant switcher, anywhere a one-line score is needed): "Voice 74 · Close" as text, with an `aria-label` equal to the full size's `aria-valuetext`; no notes.

Backend: `scoreVoiceMatch` adds `sampleCount: profile.sampleCount` (`voiceProfile.js:154-163`); the client type gains optional `sampleCount?: number`. When absent (a cached response), the line reads "Based on your writing samples (medium confidence)."

Result view: the full component replaces `VoiceMatchPanel` at `PostResultView.tsx:508`. With 2+ variants carrying `voiceMatch`, each variant dot's accessible name includes its score ("Show variant 2, Voice 81") and the label row (`:476-481`) shows the compact score for the variant on screen.

Thresholds (60, 80) and band words come from `src/lib/voiceMatch.ts`, mirroring `src/lib/platformFit.ts`; a unit test checks they match `voiceProfile.js:156`. Band words use "you/your voice", never "brand" (spec 021).

## Out of scope
- **Any visual design**: the dial, a bar, ticks, icons, chips, new colours or type. All M3.
- How the score is computed, weights or thresholds (engine unchanged except `sampleCount`).
- The voice card in Your Voice: it shows the profile (spec 018), not a Voice Match.
- Drafts without a voice: still no Voice Match (decision log 2026-12-03).
- Platform Fit's ring (`PostResultView.tsx:148-181`).

## Flag
none. It replaces an existing panel with the same data and look.

## Acceptance criteria
1. `node backend/scripts/voice-profile.test.mjs` asserts `scoreVoiceMatch(...).sampleCount === profile.sampleCount`. `node --check` passes on `voiceProfile.js`.
2. `src/components/voice/VoiceMatch.test.tsx`: for scores 45, 74 and 91, an element has `role="meter"` with `aria-valuenow` equal to the score and `aria-valuetext` containing "off voice", "close" or "sounds like you"; the band word is present as visible text.
3. With `notes: []` the text "No big style differences from your samples." is shown; with three notes exactly three list items, in order.
4. With `signatureHits: ['shipping', 'tiny']` both words are shown; with `[]` the "Your words" line is absent.
5. With `sampleCount: 3, confidence: 'medium'` the text "Based on 3 writing samples (medium confidence)" is present; without `sampleCount` the fallback sentence is shown. "does not predict reach or engagement" is present and visible.
6. Compact size renders "Voice 74" and the band word, has the same accessible text as the full meter, and renders no notes.
7. `src/lib/voiceMatch.ts` test: 59 → off voice, 60 → close, 79 → close, 80 → sounds like you.
8. `PostResultView` test: with three variants scoring 70, 81, 64, the dot for variant 2 is named "Show variant 2, Voice 81"; switching variants updates the meter's `aria-valuenow`. Existing tests pass; `VoiceMatchPanel.tsx` is removed and nothing imports it.
9. Gate: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
10. qa-user, emulated stack, seed user, at most 2 generations, 1280 px and 375 px:
    1. Generate with the seed voice (1): the panel shows score, band in words, up to three differences, "Based on N writing samples" and the "does not predict reach or engagement" sentence; it looks like the current panel (no new visual style). At 375 px nothing overflows horizontally.
    2. "Generate 3 variants" (2): the compact score shows next to "Variant N of 3" and changes on switching; switching is instant (spec 004).
    3. In the accessibility tree the meter reads "N of 100: …".

## Must not break
Sign-in, generation with and without a voice (no Voice Match without one), repurpose, history, voice and campaign saving. "Generate 3 variants" keeps "Your draft" as variant 1 (spec 002). No paid credits.
