# 021: "Brand" becomes "Your Voice" everywhere a user sees it
Goal: M2 "Voice first": "'Brand' becomes 'Your Voice' everywhere users see it (multiple voices kept for people writing for clients)" (COMPANY.md roadmap, decision log 2026-12-04).

## Problem
The product is about the user's own voice, but every screen calls it a brand:
- Dashboard tab "Brand" (`src/pages/Dashboard.tsx:18`), which is also the page heading (`:143`).
- Studio picker "Brand voice" with "None" and "Untitled brand" (`src/components/studio/ContextSelector.tsx:122-125`).
- Brand form: "Brand Voice DNA" (`src/components/BrandVoiceForm.tsx:193`, `:325`), "Create your first brand voice" (`:215`), "Build Your Brand DNA" and its paragraph (`:426-431`), field labels "Brand Name" / "Brand Description" and hints "brand voice profile", "Off-brand words" (`:40-45`), errors "Brand Name is required." (`:127`), "Brand profiles cannot be saved." (`:123`), success "profile created." (`:158`).
- Voice Match: band label "Sounds like your brand" (`src/components/studio/VoiceMatchPanel.tsx:5`); the server's sentence "matches the brand's writing samples … the brand's words to avoid" (`backend/src/services/voice/brandVoice.service.js:5`) and note "Contains words your brand avoids" (`backend/src/services/voice/voiceProfile.js:151`).
- Server messages that can reach the screen: "Brand profiles are unavailable…" (`backend/src/controllers/brandVoice.controller.js:21`), "Brand and campaign profiles are unavailable…" (`backend/src/services/context/generationContext.service.js:65`).
- Spec 012 (M1, not yet built) describes its export as "brands with their voice profiles" (`docs/specs/012-export-and-delete-my-data.md:39`).

## Change
1. **Words users see**, the designer owns the final copy, using this vocabulary:
   - Tab and heading: **"Your Voice"**. The list heading: "Your voices". The new-item button: **"Add a voice"**. A user can keep several voices (for clients); nothing limits it to one.
   - Studio picker: label **"Voice"**, first option "None (no Voice Match)", unnamed item "Untitled voice".
   - Form: "Voice name" (hint: "Whose voice is this? For example 'Me' or a client's name"), "About this voice", "Words to avoid" (hint without "off-brand"); the "DNA" headings become "Your voice" / the voice's name. Errors: "Give this voice a name." and "POSTL can't save voices right now: Firebase is not configured." Success: "Voice "X" saved."
   - Voice Match: band "Sounds like you"; `VOICE_MATCH_MEASURES` says "your writing samples" and "your words to avoid", and still ends "It does not predict reach or engagement."; the avoided-words note reads "Contains words you avoid: …".
   - The two server messages say "Voices are unavailable…" / "Voices and campaigns are unavailable…".
   - Library, Repurpose and History show no brand wording today (checked by grep); if any appears while this is built, it follows the same vocabulary. POSTL sends no emails today, so there is nothing to rename there.
   - When spec 012 is built, its copy says "your voices (with their voice profiles)", not "brands".
2. **Nothing below the words changes.** Keep exactly: the Firestore collection `brands` and its field names (`brandName`, `sampleContent`, …); the API routes (`/api/brands/:id/voice-profile`), request fields (`brandProfileId`, `brandId` on posts) and error codes (`brand_not_found`); component, file, type and variable names (`BrandVoiceForm`, `BrandOption`, `BRAND_LIMITS`); the tab id `"brand"`; `firestore.rules`. No data migration. This is deliberate: renaming identifiers would touch rules, indexes, stored posts and the export format for no user benefit.
3. Code comments may keep saying "brand"; a one-line comment at the top of `BrandVoiceForm.tsx` and `ContextSelector.tsx` says users see it as "Your Voice".

## Out of scope
- The first-run creation flow (spec 019) and the live profile preview (spec 018).
- Error mapping for `brand_not_found` (spec 015 writes it in the new words).
- Accessible names on card buttons (spec 016 writes them as "Edit voice X").
- The landing page (M4) and any visual change (M3).
- Removing or merging any of the form's nine fields.

## Flag
none. A wording change on existing screens; it cannot be half on.

## Acceptance criteria
1. Unit tests: the Dashboard tab list has a tab named "Your Voice" and none named "Brand"; with brands loaded, `ContextSelector` has a combobox named "Voice" whose first option is "None (no Voice Match)".
2. A test renders `Dashboard` (each tab), `BrandVoiceForm` (empty, with one profile, and with the form open) and `ContextSelector`, and asserts the visible text contains no `/\bbrand/i` (word boundary, so "personal brand" in a placeholder idea is the only allowed match; list it explicitly if kept).
3. `BrandVoiceForm` test: saving with an empty name shows "Give this voice a name."; the `addDoc` payload still writes to collection `brands` with `brandName` and `userId` (unchanged keys).
4. `node backend/scripts/voice-profile.test.mjs` asserts the avoided-words note starts "Contains words you avoid" and `VOICE_MATCH_MEASURES` contains "does not predict reach or engagement" and not "brand". `node --check` on every changed backend file; `cd backend && npm run build`.
5. `grep -rn "collection(db, 'brands'" src` and `loadOwnedDocs(.*'brands'` still match (identifiers unchanged); `firestore.rules` has no diff.
6. Gate: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
7. qa-user, emulated stack, seed user, 1 generation, 1280 px and 375 px: every tab and the Studio show "Your Voice"/"Voice", never "Brand"; save a voice named "QA Voice", pick it in the Studio's Voice picker, generate (1): Voice Match shows "Sounds like you" or another band and the measures line has no "brand"; delete the voice. The seed brand "QA Seed Brand" still loads (its stored name is user data, not UI copy).

## Must not break
Sign-in, generation with and without a voice, repurpose, history, voice (brand) and campaign saving. Existing brands, posts and exports read exactly as before; no Firestore, Render or Firebase changes.
