# 022: Campaigns leave the navigation, behind the `campaigns` flag
Goal: M2 "Voice first": "Campaigns leave the navigation behind a flag (code and data kept)" until a weekly plan replaces them (COMPANY.md later roadmap item 2).

## Problem
- The Dashboard shows a "Campaign" tab (`src/pages/Dashboard.tsx:19`, panel `:126`) and the Studio shows a "Campaign" picker whenever the user has an active campaign (`src/components/studio/ContextSelector.tsx:129-137`). Both pull attention from the voice, which is now the product's organising idea.
- A chosen campaign changes the request: it sends `campaignId` and fills `objective`, `audience` and `callToAction` from the campaign (`ContextSelector.tsx:56-66`, used at `src/components/GeneratePost.tsx:149`, saved on the post at `:273`). The server loads the campaign by id and fails with `campaign_not_found` if it is gone (`backend/src/services/context/generationContext.service.js:69`).
- There are no frontend flag helpers yet unless spec 012 has landed (`src/config/flags.ts` does not exist).

## Change
1. **Flag helper.** If `src/config/flags.ts` does not exist yet, create it as COMPANY.md "Feature flags" describes (spec 012 creates it for `dataControls`; whichever lands first creates it, the other adds a line). Add `flags.campaigns = import.meta.env.VITE_FLAG_CAMPAIGNS === 'true'`, default **off**. Frontend only; the backend needs no flag.
2. **Flag off (the new default):**
   - The Dashboard has no Campaign tab; the tab list is Studio, Library, Repurpose, Your Voice, Analytics.
   - The Studio has no Campaign picker, and `ContextSelector` does not load the `campaigns` collection.
   - **A previously selected campaign is dropped, not carried silently.** The selection lives only in component state (`GeneratePost.tsx:148`; nothing persists it), so after a reload it is already gone. While the flag is off, `buildGenerationContext` is called with `campaign = null`: requests send `campaignId: null`, `objective` defaults to `engagement`, and `audience` / `callToAction` come from the voice (brand) only. New posts save `campaignId: null`. Reason: a hidden picker must not keep shaping drafts the user cannot see or change.
   - Saved data is untouched: campaign documents stay in Firestore, old posts keep their `campaignId`, export (spec 012) and account deletion still include campaigns, and `firestore.rules` is unchanged.
3. **Flag on:** everything exactly as today (tab, picker, request fields).
4. **Backend unchanged.** It still accepts and loads `campaignId`, so an old browser tab or API caller that sends one keeps working; a deleted campaign still gives `campaign_not_found`, as today.
5. Code stays: `CampaignForm.tsx`, `CampaignOption`, the objective map and their tests are kept and still run.
6. **QA wording.** The main session updates `.claude/agents/qa-user.md` must-not-break item 6 to: "Save a voice (and, with `VITE_FLAG_CAMPAIGNS=true`, a campaign) …"; until the flag is removed, campaign saving is checked with the flag on.

## Out of scope
- The weekly plan that replaces campaigns (later roadmap).
- Deleting campaign code, data or rules; any backend change.
- Specs 015/016/017's campaign items: they still apply to `CampaignForm` and are checked with the flag on.

## Flag
`campaigns` (`VITE_FLAG_CAMPAIGNS`), default **off**. Unlike other flags it is not switched on after QA: off is the intended state. It is removed when the weekly plan ships or campaigns are deleted.

## Acceptance criteria
1. `src/config/flags.ts` exports `campaigns`, `false` unless `VITE_FLAG_CAMPAIGNS === 'true'` (unit test with stubbed env).
2. `Dashboard` test, flag off: no tab named "Campaign"; five tabs in the order above. Flag on: the Campaign tab is present and opens `CampaignForm`.
3. `ContextSelector` test, flag off, with mocked `loadOwnedDocs` returning one brand and one active campaign: no combobox named "Campaign"; `loadOwnedDocs` is never called with `'campaigns'`. With 0 brands and 1 campaign it renders nothing. Flag on: the picker shows as today.
4. `GeneratePost` test, flag off: with a voice selected, `generatePost` receives `campaignId: null`, `objective: 'engagement'`, and audience/CTA from the brand; the saved post has `campaignId: null`. Flag on: an existing test with a campaign still sends its id and objective.
5. Existing `CampaignForm` tests pass unchanged.
6. Gate: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
7. qa-user, emulated stack, seed user (who has `qa-seed-campaign`), at most 2 generations, 1280 px and 375 px:
   1. Flag off: no Campaign tab, no Campaign picker; generate with the seed voice (1): a draft with Voice Match, no error; the new Library entry is there.
   2. Restart with `VITE_FLAG_CAMPAIGNS=true`: the tab and picker are back; pick the seed campaign and generate (2): works; save and delete a "QA " campaign.
   3. Turn the flag off again: the seed campaign still exists in the emulator (flag on shows it).

## Must not break
Sign-in, generation with and without a voice, for users with and without saved campaigns, repurpose, history (old posts with a `campaignId` still show), voice saving, campaign saving with the flag on. No Firestore rules, Render or Firebase changes.
