# 017: Every screen works at 375 px; the Meridian ruler stops covering panels; small wording fixes

Goal: M2 "Voice first": "every screen works at 375 px". Also fixes four places where the screen says something misleading (STATUS.md cycle 1 finding 5, cycle 4 findings): these come first, as untrue screens.

> **Layout, not look.** This spec fixes overflow, wrapping and spacing at small widths with existing classes and tokens. It makes no decision on type scale, colour, display font or the Meridian look: M3 decides those and removes Meridian's HUD effects (COMPANY.md "Visual identity"). The one Meridian change here is switching the ruler off, which M3's decision already implies.

## Problem

### Meridian readout over the panels
- The tape ruler draws at `x = VW - 16` and right-aligns its percentage and "PX/S" readout at `x - 24 - speed * 40` (`src/lib/meridian.js:919`, `:939-943`), so it occupies roughly the last 60–110 px of the viewport. The canvas is fixed at z-index 40 above the content (`meridian.js:135`). Dashboard content runs to 16–24 px from the edge below the `max-w-6xl` width (`src/pages/Dashboard.tsx:140`), so at ~620 px and below (and anywhere the right gutter is under ~110 px) the readout sits on top of the score panels while scrolling (STATUS.md cycle 1 finding 5). `useMeridian` always enables it (`src/hooks/useMeridian.ts:22-26`).

### What breaks at 375 px (from reading the components; qa-user confirms)
1. **Result header squeezes the draft's labels.** One `justify-between` row holds the platform / format / engine chips and the time chip plus three 36 px buttons (`src/components/studio/PostResultView.tsx:352-400`). Inside `p-8` (`:350`) at 375 px the right group takes ~190 of ~280 px, so the chips wrap into a narrow column.
2. **Result card padding** `p-8 lg:p-12` (`:350`) leaves ~280 px for the draft; the default draft font is 28 px (`src/components/GeneratePost.tsx:87`) capped at 36 (`PostResultView.tsx:308`), so a sentence shows 2–3 words per line inside a nested scroll box of `max-h-[55vh]` (`:492`).
3. **Strategy cards** are `grid-cols-2` at every width (`PostResultView.tsx:526`): ~130 px cards with an icon and hashtags.
4. **Empty result box** is `min-h-[500px]` (`:596`) below the long form on stacked layouts: a first-time user scrolls past 500 px of dashed border.
5. **Repurpose card header** puts the target name, "Platform Fit 93", the band label and three buttons on one row (`src/components/RepurposeStudio.tsx:90-130`); the badge wraps to two lines ("Platform Fit / 93"), the QA finding. Library cards do the same next to the star (`src/components/PostHistory.tsx:460-486`). The badge has no `whitespace-nowrap` (`src/components/PlatformFitBadge.tsx:32`).
6. **Brand and Campaign forms** use `p-7` panels and `p-12` empty states (`src/components/BrandVoiceForm.tsx:316`, `:406`; `src/components/CampaignForm.tsx:345`, `:466`): ~260 px of usable width.
7. **Studio panel** uses `p-7` (`GeneratePost.tsx:388`); the Launch brief's four `grid-cols-2` tiles (`:437-449`) are ~120 px each.
8. **Library header**: "CONTENT LIBRARY" heading, count pill and Favorites pill in one non-wrapping row (`PostHistory.tsx:221-235`).

### Small untrue or confusing words
- **"on the left"** in stacked layouts: `BrandVoiceForm.tsx:420`, `CampaignForm.tsx:480`. Below `lg` the list is above, not to the left.
- **Empty pill in Library cards:** cards render `post.category` (`PostHistory.tsx:467-469`), but the studio saves the format as `contentType` (`GeneratePost.tsx:268`), so every studio draft shows an empty pill (Repurpose saves `category`, `RepurposeStudio.tsx:265`). STATUS.md cycle 4: "History's format tag is missing on new posts".
- **"Hashtags 0" next to a Hashtags card:** the stat counts tags inside the draft text (`PostResultView.tsx:68`, `:411`), while the card lists the separate suggested tags (`:536-544`, from `variant.hashtags`, `GeneratePost.tsx:103`). Both are called "Hashtags".
- **The brief score calls 53 "Strong brief".** `getPromptReadiness` (`GeneratePost.tsx:76-81`) scores words, punctuation and length; 50–79 is "Strong brief", 80+ "Launch-ready". It does not say what it measures (CLAUDE.md: every score must). It is a client heuristic, not the server's `briefAnalysis` (`src/api/client.ts:134`).

## Change

1. **Meridian:** `useMeridian` passes `ruler: false` on every page and width, so the tape ruler and its readout are never drawn. Everything else in Meridian is unchanged until M3. (Replaces the earlier plan to gate the ruler by gutter width: M3 removes HUD-style effects, so building the gate would be thrown away.)
2. **375 px layout,** existing tokens and classes only:
   - Result header wraps: chips on one line, actions on the next, below `sm` (`flex-wrap` and `gap-3`); card padding `p-5 sm:p-8 lg:p-12`; at 375 px the draft shows at least 5 words per line on typical text (cap the size below `sm` as needed; M3 sets the final type scale); strategy cards `grid-cols-1 sm:grid-cols-2`; empty result box `min-h-[240px] lg:min-h-[500px]`.
   - `PlatformFitBadge` never wraps (`whitespace-nowrap`); in Repurpose and Library card headers the badge moves to its own line below the title when space is short (`flex-wrap`).
   - Studio, Your Voice, Campaign and Repurpose panels use `p-5 sm:p-7`; empty states `p-6 sm:p-12`; Launch brief tiles `grid-cols-1 min-[420px]:grid-cols-2` (or equivalent).
   - Library header wraps.
   - Any other 375 px break that qa-user finds and that is a one-line class change is fixed here; anything larger becomes a finding for a new spec.
3. **Words:**
   - "Choose a voice from your list…" / "Choose a campaign from your list…" (no direction; "voice" per spec 021).
   - Library cards show the format from `post.category ?? post.contentType`, mapped to the same labels as the format picker (e.g. "Single Post", "Video Script"), and render no pill when neither exists. Old posts are read as they are; nothing is rewritten.
   - Result stats: "Hashtags" stat becomes "Hashtags in draft"; the card becomes "Suggested hashtags". 
   - Brief score: heading "Brief detail" with the number, labels by band: 0–39 "Add detail", 40–69 "Some detail", 70–100 "Detailed"; one line under it: "Counts the words, punctuation and length of your brief. It is not a prediction of how the post will do." The designer may change the words; the bands must not call a mid score "Strong".

## Out of scope

- Any visual identity work (M3): colours, fonts, type scale, logo, the mesh and Meridian's other effects are unchanged; only the ruler is switched off.
- Icon names, Escape and focus (spec 016); empty-state copy (spec 015); Voice Match layout (spec 013, which has its own 375 px check).
- Changing the server's `briefAnalysis` or showing it.
- Landing, Login and Signup pages beyond what qa-user finds (they were not reported broken).

## Flag

none.

## Acceptance criteria

1. Unit test: `useMeridian` initialises Meridian with `ruler: false` (with `innerWidth` 375 and 1440).
2. `PlatformFitBadge` has `whitespace-nowrap` (class assertion) and its accessible text is unchanged (existing tests pass).
3. `PostHistory` test: a post with `contentType: 'script'` and no `category` shows "Video Script"; a post with neither renders no empty pill (no element with empty text in the tag row); a Repurpose post with `category: 'caption'` still shows its label.
4. `PostResultView` test: the stats contain "Hashtags in draft" and the card heading "Suggested hashtags"; the strategy grid has `grid-cols-1` and `sm:grid-cols-2`.
5. `GeneratePost` test: a brief scoring 53 shows "Some detail", not "Strong"; the explanation line containing "not a prediction" is present.
6. `BrandVoiceForm` and `CampaignForm` contain no "on the left".
7. Regression (spec 004, already fixed, must stay fixed): a `Dashboard` test where a draft survives switching to Library and back, and a `PostResultView` test where switching variants shows full text at once (existing tests pass unchanged).
8. Gate: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
9. qa-user, emulated stack, seed user, `VITE_FLAG_CAMPAIGNS=true` for the Campaign screens, at most 2 generations, screenshots at **375 px** of every screen (Landing, Studio before and after a draft, Library, Repurpose with results, Your Voice list and form, Campaign list and form, Analytics, nav menu open) in light and dark mode, and at **620 px** and **1280 px** for Studio with a draft:
   1. No horizontal scroll on any screen at 375 px (`document.documentElement.scrollWidth <= 375`).
   2. Scroll the Studio with a draft at 620 px, 1024 px and 1440 px: no ruler or percentage readout appears anywhere.
   3. "Platform Fit N" is on one line in Library and Repurpose cards at 375 px.
   4. The result header at 375 px shows platform, format and engine chips on one line, actions on the next.
   5. Library cards from the Studio show their format; none shows an empty pill.
   6. Regression: generate (1), switch to Library and back: the draft is still there; "Generate 3 variants" (2), switch variants: no typing replay, no jump.
   7. List any remaining 375 px breakage as findings, most severe first.

## Must not break

Sign-in, generation with and without a voice, repurpose, history, voice and campaign saving. The Meridian scroll engine still runs on every page (only the ruler is off). No visual identity changes before M3.
