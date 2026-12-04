# 004: The studio works on every platform, and keeps your draft

Goal: fix (M0 "Truthful screens"). qa-user findings: the format error on TikTok, Email, Blog and Ad (confirmed this cycle); an error shown as a draft; STATUS.md cycle 2 findings 1, 2 and 4; STATUS.md cycle 2 "Next", cycle 4.

## Problem

### 1. Five of the seven platforms fail on the default format (most severe)

- The studio starts on format `'single'` (`src/components/GeneratePost.tsx:154`) and the picker shows the same eight formats for every platform (`src/components/studio/FormatSelector.tsx:5-14`). Changing the platform never changes the format (`PlatformSelector.tsx:46` only calls `setPlatform`).
- The backend accepts only the formats listed per platform (`backend/src/services/generation/contentDefinitions.js:28-36`), after mapping two old ids: `blog` → `outline` and `email` → `subject` (`:2-5`, `normalizeFormat` `:62-64`). `generateContent` rejects anything else with HTTP 400 `invalid_platform_format` (`generation.service.js:14-15`, message built at `contentDefinitions.js:71`).
- So with the default `'single'`, **Instagram, TikTok, Email, Blog and Ad Copy all fail**. Instagram's list is `caption, carousel, script, ad` (`:30`), so it fails too, which the qa-user report did not mention. Only Twitter / X and LinkedIn work.
- Which picker ids each platform accepts today (after `normalizeFormat`):

| Platform | Accepted from the picker | Rejected from the picker |
|---|---|---|
| Twitter / X | single, thread, ad | caption, script, blog, email, pitch |
| Instagram | caption, script, ad | single, thread, blog, email, pitch |
| LinkedIn | single, ad | thread, caption, script, blog, email, pitch |
| TikTok | script, caption | single, thread, blog, email, ad, pitch |
| Email | email (sent as `subject`, labelled "Email Subject") | all others |
| Blog | blog (sent as `outline`, labelled "Blog Outline") | all others |
| Ad Copy | ad | all others |

- `pitch` ("Elevator Pitch", `FormatSelector.tsx:13`) is accepted by the schema (`backend/src/validation/generation.schema.js:4`) but by no platform, so it always fails.
- Backend formats the picker never offers: `carousel`, `article`, `hooks`, `newsletter`, `seoBrief`, and the full-email `email` format. That last one cannot be reached at all, because `LEGACY_FORMAT_MAP` turns `email` into `subject` (`contentDefinitions.js:4`). See Out of scope.
- Cost: the controller reserves quota before `generateContent` validates the format and releases it on failure (`backend/src/controllers/generation.controller.js:40`, `:56`). So the error costs the user nothing, but it is the first thing four of every seven platform choices show.

**Repurpose has the same bug.** Its targets are `twitter-single`, `linkedin-single`, `instagram-single`, `tiktok-script`, `email-single`, `blog-single` (`src/components/RepurposeStudio.tsx:27-34`). The controller splits on the first hyphen and passes the rest as the format (`backend/src/controllers/repurpose.controller.js:26-34`). **Instagram, Email copy and Blog snippet are always rejected.** They are reported as "N of M outputs were skipped" (`RepurposeStudio.tsx:238`), or, if the user picked only those, the whole repurpose fails.

### 2. An error is shown as if it were a draft

- `handleGenerate`'s catch puts the error text into `result` (`GeneratePost.tsx:265`: `` `AI Engine Error: ${…}` ``). The missing-Firebase message does the same (`:191`).
- `PostResultView` treats any non-empty `result` as a draft (`PostResultView.tsx:306`, `:322`). The error is typed out by the typewriter, with Words / Sentences / Hashtags / Read stats (`:384-400`), Copy and Export buttons (`:367-380`), Regenerate, the footer Copy button and "Was this useful?" Yes / No (`:550-569`). Pressing "No" sends feedback about the error text.
- `errorNotice` (spec 002) is rendered only inside the result card (`:484-488`), so it cannot be shown when there is no draft.

### 3. Leaving the Studio tab throws the draft away

- `Dashboard` renders only the active tab's panel inside `AnimatePresence`, keyed by `activeTab` (`src/pages/Dashboard.tsx:121-128`, `:194-204`). Switching to Library, Repurpose, Brand, Campaign or Analytics unmounts `GeneratePost`, and all of its state goes with it: `result`, `variants`, `resultFor`, notices, platform, topic, format and the chosen brand and campaign (`GeneratePost.tsx:135`, `:152-171`). Only the prompt survives, through localStorage (`:138-151`).
- A generation still running when the user leaves finishes on the server (and is saved to History) but its result is set on an unmounted component and lost.
- "Generate 3 variants" drafts are not saved to History, so they are lost for good.

### 4. Switching variants replays the typing animation

- `useTypewriter` restarts whenever the text changes (`PostResultView.tsx:101-125`). Switching variants changes the text (`:308-310`), so it types again from nothing.
- While it types, `isTyping` hides the stats (`:384`), the character bar (`:405`), Voice Match (`:490`) and the Platform Fit / Framework / Pro Tip panel (`:493`). The card shrinks to a line and grows back, which is the scroll jump qa-user saw.

### 5. Regenerate returns POSTL's own cached draft

- ↻ calls `handleGenerate` (`GeneratePost.tsx:516`, `PostResultView.tsx:358`). With the same brief, the request is the same, so `generateVariant`'s cache key (`generation.service.js:66`, `cache.service.js:6-9`) matches and the server returns the stored draft (`:67-68`) for `CACHE_TTL_MS`, one hour by default (`backend/src/config/env.js:53`). The user asked for a new draft and gets the same one back, and is still charged one generation (quota is reserved before the cache lookup, `generation.controller.js:40`).
- Even without our cache, Pollinations may answer an identical request with its own cached copy (STATUS.md cycle 2 finding 4: a 149 ms answer identical to an earlier one). The request has no seed (`backend/src/services/providers/pollinations.provider.js:54`, body at about `:64-72`).

## Change

What the user sees:

1. **The format picker only offers formats the chosen platform supports**, and switching platform switches to a valid one. It keeps the current format when the new platform supports it, and otherwise picks that platform's first format:

   | Platform | Formats offered (first = default) |
   |---|---|
   | Twitter / X | Single Post, Thread, Ad Copy |
   | Instagram | Caption + Tags, Video Script, Ad Copy |
   | LinkedIn | Single Post, Ad Copy |
   | TikTok | Video Script, Caption + Tags |
   | Email | Email Subject |
   | Blog | Blog Outline |
   | Ad Copy | Ad Copy |

   "Elevator Pitch" is removed from the picker. The ids sent stay as they are today (`email` and `blog` keep going through `LEGACY_FORMAT_MAP`), so the result view's formatting (`PostResultView.tsx:172-258`, which checks `'blog'`), History and Feedback are unaffected. When a platform has only one format, the picker shows that one format, selected (the designer may make it look non-interactive; the label stays).
2. **Repurpose targets are all valid:** `instagram-single` → `instagram-caption` ("Instagram caption"), `email-single` → `email-newsletter` ("Email newsletter"), `blog-single` → `blog-outline` ("Blog outline"). Twitter, LinkedIn and TikTok are unchanged. The designer owns the final labels; each must describe the format really generated.
3. **Errors are notices, not drafts.** When Generate fails (including quota and the missing-Firebase case), the result area shows the empty state with the error as a `role="alert"` notice, styled like spec 002's `errorNotice`. No typewriter, stats, Copy, Export, Regenerate or "Was this useful?". The words "AI Engine Error" go away; the message is `describeApiError`'s text (the designer may add a short lead-in such as "Couldn't generate:").
4. **Your draft stays when you switch tabs.** The studio stays mounted and is hidden while another tab is open; everything (draft, variants, the variant on screen, notices, controls, brand and campaign, a generation still running) is there when you come back. When you return to the studio, the brand and campaign lists reload, so a brand created or edited in the Brand tab is offered, and a selected brand or campaign that was deleted is cleared (that matters because audience and CTA are read from the client-side brand object, `ContextSelector.tsx:56-66`).
   - **Across a full page reload:** only what persists today persists: the prompt (localStorage) and preferences (the zustand `persist` store, `src/store/useStore.ts:54`, `:90`). The draft and variants do not; the Generate draft is in History. Do not add the draft to persisted storage.
5. **Only a newly generated draft types itself out.** Switching variants shows the variant's full text at once, and the stats and panels stay on screen. "Generate 3 variants" does not retype variant 1 (it is the draft already on screen). Generate and Regenerate still animate their new draft.
6. **Regenerate asks for a new draft.** ↻ sends `fresh: true`. The server skips the cache read for that request, still writes the new draft to the cache, and passes a random seed to the provider so a provider-side cache is not hit either. Plain Generate keeps its cache: an accidental second press, or Ctrl+Enter pressed twice, with an unchanged brief, returns at once instead of spending a call on the free tier, which allows one call per 46 s (`env.js:33`). Because Regenerate writes the cache, a later plain Generate with the same brief returns the newest draft, not the first one.

Implementation notes (not prescriptive beyond this):

- **Formats.** Put the per-platform list and a `formatsFor(platform)` / `defaultFormatFor(platform)` helper next to the picker (e.g. in `FormatSelector.tsx`); `FormatSelector` takes `platform`. In `GeneratePost`, set the format when the platform changes (in the `setPlatform` handler, not an effect that fires on mount). `ContentType` keeps its existing ids minus `pitch` (check `tsc` for other uses).
- **Errors.** In `handleGenerate`, `setErrorNotice(...)` instead of `setResult(...)` in the catch and in the `!db` branch. `PostResultView` renders `errorNotice` in the empty state too, above or instead of the "Your draft will appear here" copy.
- **Tabs.** In `Dashboard`, render `<GeneratePost />` once, outside the keyed `AnimatePresence`, in a wrapper with `hidden={activeTab !== 'generate'}`; the other panels keep the existing `AnimatePresence`. Pass `active` to `GeneratePost`, which passes a reload key to `ContextSelector` (its effect depends on it as well as `uid`, `ContextSelector.tsx:80-93`). `hidden` is `display: none`, so the Meridian scroll engine sees no extra height; check the qa step at a narrow width. Lifting the state into zustand was considered: it touches every piece of studio state and still loses a generation that is running when the user leaves, so keep-mounted is the smaller change.
- **Typewriter.** Animate only when `setId` changes and the first variant's text differs from the text on screen before the change; otherwise show the text in full. A variant switch never animates.
- **Regenerate.**
  - Schema (`generation.schema.js`): optional `fresh: Joi.boolean()`, default `false`.
  - `generateVariant` (`generation.service.js:66-68`): build the key from the request without `fresh` (so Generate and Regenerate share an entry); skip `cacheGet` when `request.fresh`; `cacheSet` as now. When `fresh`, pass `seed` (a random integer) to `provider.generate`; Pollinations adds it to the request body (`pollinations.provider.js:54`, `:132`); other providers ignore it. Repurpose never sends `fresh` and is unchanged.
  - Frontend: `onRegenerate={() => handleGenerate({ fresh: true })}`. Do not pass `handleGenerate` directly: `PostResultView.tsx:358` would hand it the click event as its argument. Plain Generate and Ctrl+Enter send no `fresh`. `GenerationRequest` in `src/api/client.ts` gains `fresh?: boolean`.
  - The cache is in memory; restart the dev backend once after the change.
- Suggested commits, each tested on its own:
  (a) format picker per platform, plus Repurpose target ids;
  (b) errors as notices;
  (c) the studio stays mounted across tabs, and brand and campaign lists reload on return;
  (d) typewriter only for a new draft;
  (e) Regenerate sends `fresh`; server skips the cache read and seeds the provider.
- No retheme; existing classes and tokens only.

## Out of scope

- Offering the backend formats the studio has never offered: `carousel`, `article`, `hooks`, `newsletter` (studio), `seoBrief`, and a full email. A full email needs `LEGACY_FORMAT_MAP`'s `email` → `subject` mapping (`contentDefinitions.js:4`) to change, which would change what today's `email` id means. A later spec.
- Removing `pitch` and the other legacy ids from the backend schema (`generation.schema.js:4`); old clients may still send them.
- Validating platform and format in the controller before reserving quota (`generation.controller.js:40` vs `generation.service.js:14`); today the reservation is released, so the user is not charged.
- Repurpose's controller does not validate output ids before calling the provider chain (`repurpose.controller.js:26-34`); after this spec the client sends only valid ones.
- Regenerate uses the current controls, not the brief of the draft on screen (`handleGenerate` reads `prompt`, `platform`, `contentType`, `topic`, `GeneratePost.tsx:212-222`, while "Generate 3 variants" uses `resultFor`, `:288-299`). If the user changes a control and presses ↻, they get a draft for the new controls. Worth a small follow-up.
- A cached Generate still counts one generation against the daily quota (`generation.controller.js:40`).
- Generate clears the previous draft as soon as it starts (`GeneratePost.tsx:197`), so a failed Generate leaves no draft on screen (History still has it). Keeping the previous draft until the new one arrives is a separate change.
- Saving "Generate 3 variants" drafts to History; persisting drafts across a page reload.
- The typewriter ignoring the user's reduced-motion setting, and the panels hiding while a new draft types.
- Platform hints (`PlatformSelector.tsx:17-23`, e.g. "Captions • Hashtags • Reels", "SEO Outlines • Long-form") and the "Platform rule" card (`GeneratePost.tsx:66-74`) may still promise formats that are not offered; the designer should check them, but rewriting them is not part of this spec.
- Pollinations' cooldown and queue, cycle 1 QA findings 4-5, and cycle 2 finding 3 (Platform Fit wording).
- No Render, Firebase, Firestore rules or paid-credit changes.

## Flag

none

## Acceptance criteria

Unit tests mock `generatePost` / `repurposeContent` (frontend) and the provider registry (backend). No real model calls.

1. A unit test imports `assertPlatformFormat` from `backend/src/services/generation/contentDefinitions.js` and, for every platform in the picker and every format the picker offers for it, `assertPlatformFormat(platform, id).ok` is `true`. It also checks every platform's default format.
2. A unit test does the same for every Repurpose target in `RepurposeStudio.tsx` (split on the first hyphen, as `repurpose.controller.js:27-31` does).
3. `GeneratePost`: selecting TikTok then pressing Generate calls `generatePost` with `platform: 'tiktok'` and `contentType: 'script'`. For each of Instagram, Email, Blog and Ad Copy, the request carries that platform's default from the table above. Selecting Instagram with "Ad Copy" chosen on Twitter keeps `ad`. "Elevator Pitch" is not in the document.
4. `FormatSelector` for `email` shows exactly one option, "Email Subject", selected; for `twitter` it shows Single Post, Thread and Ad Copy and no others.
5. `GeneratePost`: when `generatePost` rejects, an element with `role="alert"` shows the `describeApiError` text; the document contains no "AI Engine Error", no "Was this useful?", no Copy or Export button and no Words stat. The same holds for a quota error.
6. `Dashboard`: after a mocked Generate shows a draft and "Generate 3 variants" adds two, switching to Library and back shows the same variant on screen ("Variant 2 of 3" if variant 2 was selected) and the same text; `generatePost` was not called again. A test that starts a generation, switches tab before the mock resolves, resolves it and switches back sees the draft.
7. `ContextSelector` reloads brands and campaigns when the studio becomes active again: with a mocked `loadOwnedDocs`, a brand added between two visits appears in the "Brand voice" select, and a selected brand that is gone afterwards is cleared.
8. `PostResultView`: rerendering with the same `setId` and a different selected variant shows the new variant's full text at once (no partial text at the next tick, with fake timers), and the stats, Voice Match and Platform Fit panels stay in the document throughout. A new `setId` with new first-variant text animates as before; a new `setId` whose first variant's text is unchanged does not.
9. Backend (`backend/scripts/`, mocked provider in the style of `generation-strategies.test.mjs`): two identical requests call the provider once (second is cached). The same request with `fresh: true` calls the provider again and receives a numeric `seed`; a plain request after that returns the `fresh` draft from the cache, and its provider call (if any) has no `seed`. The schema accepts `fresh: true`, defaults it to `false`, and rejects `fresh: 'yes'` with `validation_error`.
10. Frontend: pressing ↻ calls `generatePost` with `fresh: true`; pressing Generate calls it without `fresh` (or `fresh: false`). Repurpose requests are unchanged.
11. Existing tests pass, with fixtures updated only where ids change (e.g. Repurpose targets). `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node --check` on each changed backend file, and `node backend/scripts/voice-profile.test.mjs` all pass.
12. qa-user, signed in, local, at most 4 generations and 1 repurpose:
    1. Without generating: click each of the 7 platforms and check that the format picker shows exactly the formats in the table and one is selected.
    2. TikTok, no brand: Generate (1). A draft appears, no 400 error. Press "Generate 3 variants" (2). Switch between variants: the text changes at once, with no typing, and the stats and panels stay; the page does not jump.
    3. With variant 2 on screen, open Library, then Repurpose, then Studio. The same three variants are there, on variant 2.
    4. Press ↻ (3). The new draft's text differs from step 2's draft, and the time chip shows more than 1 s. If the text is identical, record it as a finding (provider cache) rather than a pass.
    5. Email with a brand that has writing samples: Generate (4). Voice Match shows; the header says Email / email.
    6. Repurpose one short note to Instagram caption and Email newsletter (1 repurpose). Both outputs come back, or any skipped one says why with a reason other than "does not support format".
    7. With no generation: History lists the steps 2, 4 and 5 drafts; create a brand in the Brand tab, return to Studio, and it is offered in "Brand voice" without a reload; then delete it, and save and delete a campaign.
    - The error notice (criterion 5) is checked by unit tests only, so it costs no generation.

## Must not break

Sign-in; generation with and without a brand (Voice Match on branded drafts); "Generate 3 variants" (keeps "Your draft" as variant 1, spec 002); repurpose (no `fresh`, same request otherwise; only the three target ids change); history (the studio still saves only the Generate draft, with `platformFitScore`; Regenerate saves its new draft as Generate does); brand and campaign saving. No paid model credits. Tests use mocks.
