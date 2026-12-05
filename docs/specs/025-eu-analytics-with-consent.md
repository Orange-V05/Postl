# 025: EU-hosted analytics, only with consent
Goal: COMPANY.md "Add soon" item 2 ("Privacy-friendly analytics hosted in the EU, with consent, measuring sign-up → first draft and 7-day return"). It gives M2's first-run target and M3 Retention a measure. Commit 1 is also a **fix**.

## Problem
- **Google Analytics can load today with no consent.** `src/firebase.ts:2` imports `getAnalytics`, and `src/firebase.ts:40-46` starts it in every production build when `VITE_FIREBASE_MEASUREMENT_ID` is set. `.env.example` and `.env.local` carry that key; whether Vercel sets it is unknown (open question for the human). The Content Security Policy allows Google Analytics and Tag Manager (`vercel.json`, `script-src`, `img-src`, `connect-src`). Spec 012 already noted that this data is not keyed by uid, so "Download my data" and "Delete my account" cannot reach it.
- Beyond that, POSTL measures nothing about its funnel. We cannot tell how many new users reach a first draft, or come back within a week.

## Change

### Commit 1 (fix, no account needed): stop loading Google Analytics
- Remove the `firebase/analytics` import and the `getAnalytics` block from `src/firebase.ts`. `measurementId` may stay in the parsed config, unused (or be removed with its tests).
- Remove the Google Analytics and Tag Manager origins from the CSP in `vercel.json`.
- The human is told in the milestone summary that the Google Analytics property (if one exists) can be deleted in their Firebase / Google console.

### Commit 2 (no account needed): consent, the wrapper, and "Your data"
**The wrapper** (`src/lib/analytics/`), provider-agnostic:
- `track(name, props)`, `getConsent()`, `setConsent('granted' | 'denied')`, `resetAnalytics()`.
- A typed event map (below). TypeScript rejects unknown event names and properties; at runtime, unknown properties are dropped and string values outside each property's allowed set are dropped.
- Adapters in `src/lib/analytics/adapters/` implement `{ load(): Promise<void>; capture(name, props, analyticsId): void; reset(): void }`. `noop` is the default. `VITE_ANALYTICS_PROVIDER` picks one. The provider's script is loaded with a dynamic `import()` **only after consent is granted**; nothing loads, and no request goes out, before that.
- Events before consent are dropped, not queued.
- **Analytics id:** a random UUID made when consent is granted, kept in `localStorage` as `postl:analytics:id`. It is never derived from the uid or email and is never sent to POSTL's backend. Decline, withdrawal and account deletion remove it. So analytics are per browser, not per person: a user on two devices counts twice. This is accepted for privacy.

**Consent** (stored in `localStorage` as `postl:consent` = `{ "analytics": "granted" | "denied", "version": 1, "at": "<ISO date>" }`):
- **Default off.** No choice means no tracking.
- If the browser sends Global Privacy Control (`navigator.globalPrivacyControl === true`), it counts as "denied", no banner is shown, and "Your data" says why.
- If `version` changes (new events or a new provider), the banner asks again.

**The banner** shows at the bottom of any page (signed in or out) until a choice is made. It is not a modal, does not block the page, works at 375 px, and is keyboard reachable. The designer may polish the words without changing their meaning:
> **Can POSTL count how it's used?**
> We'd like to count things like sign-ups and drafts made, so we can see where POSTL is slow or confusing. The counts never include your posts, drafts or email, and they aren't linked to your account. You can change this any time in "Your data".
> [No thanks]  [Allow]   Details

- "No thanks" and "Allow" are the same size and style, side by side. Neither is pre-selected or highlighted. There is no third "close" option that hides the banner without a choice.
- "Details" links to `/privacy` when `legalPages` (spec 027) is on, otherwise to the "Usage statistics" section of "Your data" (signed in) or nothing (signed out).

**"Your data"** (`src/pages/Account.tsx`) gets a section, "Usage statistics", with the same explanation, the current state ("On" / "Off" / "Off: your browser asks sites not to track"), and one switch. Turning it off stops tracking at once, removes the analytics id, and calls the adapter's `reset()`. The text says counts already sent are not linked to your account, so they can't be found or removed by it. Account deletion (spec 012) calls `resetAnalytics()` before sign-out.

### Commit 3 (needs the human's account): the provider adapter and the events
Only after the human has chosen a provider and created the account (see "Options"):
- One adapter for that provider, configured for the EU region, with IP addresses not stored (or truncated) and no cookies beyond the analytics id above, if the provider allows it.
- Its host is added to the CSP `connect-src` (and `script-src` only if its script must load from that host; prefer an npm package bundled with the app).
- The events below are wired at the places listed.

## Events
No event carries the uid, email, voice name, brief, draft, sample text, campaign text, request id, full URL, query string, referrer or free text of any kind.

| Event | When (where in code) | Properties (all optional, all from fixed sets) |
|---|---|---|
| `page_viewed` | Route change (`App.tsx` routes) | `path`: one of `/`, `/login`, `/signup`, `/dashboard`, `/account`, `/privacy`, `/terms`, `/ai-providers`, `other` |
| `sign_up_completed` | After `createUserWithEmailAndPassword` succeeds (`Signup.tsx:52`) | `method`: `email` |
| `app_opened` | First signed-in page view of a calendar day (UTC) in this browser; the day is remembered in `localStorage` (`postl:analytics:lastOpen`) | none |
| `first_run_started` | First-run flow step 1 shown (spec 019) | `entry`: `signup`, `add_voice`, `link` |
| `first_run_skipped` | "Skip for now" | `step`: `1`, `2`, `3` |
| `voice_saved` | A voice is created (shared `createBrand`) | `source`: `first_run`, `form`; `samples`: `1`, `2`, `3`, `4+` |
| `first_draft_generated` | The first-run draft is on screen | `platform`; `format`; `fast_path`: `true`, `false` (spec 024); `seconds`: `<5`, `5-10`, `10-20`, `20-45`, `45+` |
| `draft_generated` | Any successful generation or repurpose | `source`: `studio`, `first_run`, `repurpose`; `platform`; `format`; `has_voice`: `true`, `false`; `variants`: `1`, `3` |
| `generation_failed` | An API error is shown for a generation | `code`: the API error code (e.g. `ai_busy`, `ai_timeout`, `quota_exceeded`), or `other` if not in the known list |

`platform` and `format` take only values from `PLATFORMS` and `FormatSelector.tsx`.

## The two measures
- **Sign-up → first draft:** of the analytics ids with `sign_up_completed` on UTC day D, the share with `first_draft_generated` or `draft_generated` within 24 hours, and within 7 days. Also the median time between the two events.
- **7-day return:** the cohort is analytics ids with `sign_up_completed` on UTC day D. An id has returned if it has `app_opened` on any UTC day from D+1 to D+7. 7-day return = returned / cohort. It is reported weekly, only for cohorts whose D+7 has passed.
- Both count only people who allowed analytics, on the browser where they signed up. Wherever we report them (STATUS.md), they are labelled "consenting browsers only, a sample, not all users".
- If the chosen provider cannot express these as saved queries, the engineer adds `scripts/analytics-report.mjs`, which reads the provider's export API (read-only key, the human's) and prints both numbers.

## Options (the coordinator researches every "TO CONFIRM"; the human chooses and creates the account)
| Option | Where data is held | Can it compute 7-day return per analytics id? | Cost | Notes |
|---|---|---|---|---|
| Self-hosted Umami, Matomo or Plausible Community Edition on an EU server | EU server the human rents | TO CONFIRM per tool (Matomo and Umami: likely; Plausible: aggregate only) | TO CONFIRM (server cost; human's hosting account) | We run updates and backups; most control over data |
| Plausible Cloud | EU (TO CONFIRM) | TO CONFIRM (aggregate-focused; may not support per-id cohorts) | TO CONFIRM | Cookieless by design |
| Matomo Cloud | EU (TO CONFIRM) | TO CONFIRM | TO CONFIRM | Has a consent mode |
| PostHog EU Cloud | EU (TO CONFIRM region) | TO CONFIRM (has retention insights) | TO CONFIRM (free tier limits) | Session recording and autocapture must stay **off** (they would capture draft text) |
| Pirsch or similar EU SaaS | EU (TO CONFIRM) | TO CONFIRM | TO CONFIRM | |

The choice, any data processing agreement, and any cost are the human's. The privacy policy (spec 027, `docs/legal/privacy-policy.md`) names the provider once chosen.

## Out of scope
- Tracking anything on the backend; server-side events.
- Ads, marketing pixels, cross-site tracking, fingerprinting, session recording, heatmaps, autocapture.
- A/B testing.
- Error tracking (spec 026), which gets its own switch in "Your data".
- Dashboards inside POSTL.

## Flag
`analytics`: `VITE_FLAG_ANALYTICS` through `src/config/flags.ts`. Default off. With it off: no banner, no "Usage statistics" section, `track()` is a no-op, nothing loads. Commit 1 (removing Google Analytics) is **not** behind the flag.

## Acceptance criteria
1. Commit 1: `src/firebase.ts` no longer imports `firebase/analytics`; `npm run build` output contains no `googletagmanager` or `google-analytics` string; `src/config/securityHeaders.test.ts` asserts the CSP has no Google Analytics or Tag Manager origin.
2. Unit: with no stored consent, `track()` calls no adapter method and `load()` is never called; after `setConsent('granted')`, `load()` is called once and `capture` gets the event with an analytics id; after `setConsent('denied')`, nothing is captured and `postl:analytics:id` is removed.
3. Unit: `globalPrivacyControl = true` → `getConsent()` is `denied` and the banner does not render.
4. Unit: an event with an extra property (`email`, `content`, `brief`) has it removed before `capture`; a `platform` value outside `PLATFORMS` is removed; an unknown event name is dropped (also a compile error in a type test).
5. Unit: the banner's two buttons have the same class names; neither has `autoFocus` or a "primary" style; Escape does not record a choice.
6. Unit: "Your data" switch off → `reset()` called and the id removed; account deletion calls `resetAnalytics()` before `logout`.
7. Unit: `app_opened` fires once per UTC day per browser (fake clock).
8. Flag off: no banner, no section, no adapter import (unit test with the flag mocked off).
9. Full gate in COMPANY.md passes.
10. qa-user, emulated stack, flag on with the `noop` adapter set to log to the console in dev: banner on Landing at 1280 and 375 px; "No thanks" → no event logs on sign-up and first draft; reload → no banner. Clear storage, "Allow" → sign-up, first draft and reload log `page_viewed`, `sign_up_completed`, `first_draft_generated`, `app_opened` with only allowed properties; the logged payloads contain no email, brief or draft text (qa-user searches the console output for them). "Your data" → switch off → no further logs. Network tab: no request to any analytics host before "Allow".
11. Commit 3 only: after the human's account exists, qa-user repeats step 10 against the real provider in its EU region and confirms events arrive without IP addresses (provider setting) and without personal data.

## Must not break
Sign-in, sign-up, generation with and without a voice, repurpose, history, voice and campaign saving, "Your data" export and delete. With the flag off nothing changes except that Google Analytics no longer loads.
