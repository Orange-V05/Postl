# POSTL — company handbook

Read this after `CLAUDE.md`. It says what we are building, why, how we measure it, and how we work.

## Mission

**POSTL writes like you, and shows how close it got.**

Most AI writing tools produce competent, generic copy and leave you to make it sound like yourself. POSTL starts from your own writing, drafts in your voice, and tells you honestly how close each draft came, using plain-language notes rather than an unexplained number.

**Voice first.** The product is organised around *your voice*, not around platforms or campaigns. What users call "Brand" today is "Your Voice" everywhere they see it; the first thing a new user does is paste three of their posts, watch their voice profile appear, and get a first draft scored with Voice Match. People who write for clients can keep several voices. Campaigns leave the navigation (behind the `campaigns` flag, code and data kept) until a weekly plan replaces them.

## Visual identity

One identity for light and dark (decided 2026-12-04; replaces the earlier "don't retheme" rule):
- Paper-white and near-black surfaces. No gradient mesh, no glass blur.
- One vivid signature accent, used only for Voice Match and primary actions.
- An expressive display typeface for headlines; Geist stays for the UI.
- The Voice Match score dial is the signature visual element, wherever a voice score appears.
- Meridian stays, with its look (decided 2026-12-05; replaces "remove its effects"): no replacement and no new scroll library. It is improved in place: smoother, less floaty scrolling from its own options; only transform and opacity animated; reveals that finish fast enough that text is readable as soon as it enters the screen (decode and stripe effects kept, shorter and lighter); its readout never overlaps panels at narrow widths; prefers-reduced-motion respected. Every change is compared before and after in the browser on desktop and mobile, and reverted if it gets worse.
- The designer proposes two directions as screenshots in `STATUS.md`; the human picks one before the engineer builds it.
- **POSTL's own palette and the striped logo stay** (decided 2026-12-06; the human did not pick A or B as they were). Velvet: crimson `#a3213f`, tangerine `#ff8f45`, gold `#e6b84e`. Harbour: sky `#8cc8ee`, sea green `#2fa58a`, lime `#d6f04c`. The designer reworks the direction that fits best around these exact colours and shows it again; where the bullets above conflict with the palette, the palette wins.

## The technology: the voice engine

Everything lives in `backend/src/services/voice/`. It is deterministic and makes no model calls, so it is free to run on every draft.

| Part | Status | What it does |
|---|---|---|
| **Voice profile** | Shipped | `compileVoice()` turns a brand's writing samples into a profile: 12 style features (sentence length, reading ease, line breaks, emoji, punctuation, pronouns, contractions, length, hashtags), signature words, and the brand's words to use and avoid. Compiled when a brand is saved (`POST /api/brands/:id/voice-profile`) and refreshed automatically when the samples change. |
| **Voice Match** | Shipped | `scoreVoiceMatch()` scores a draft 0–100 against the profile and explains the three biggest differences ("Sentences run longer than yours (11 vs 6.6 words per sentence)"). Shown on every draft generated with a brand. |
| **Critic loop** | Planned (M4) | When a draft scores below a threshold, the Voice Match notes become revision instructions for one more model pass. The user sees both scores. |
| **Edit learning** | Planned (M5) | The user edits a draft before posting; POSTL keeps the posted version and learns from the difference, so the profile reflects how they actually publish. |

What the engine does **not** do: it measures style, not meaning, facts or quality, and it never predicts reach or engagement. Every screen that shows a score says this.

## Where we aim

These are things we believe are uncommon in AI writing tools today, each built on code that already exists here:

1. **A critic loop that revises toward your voice**, using the engine's own notes as the instructions, with the before and after scores shown.
2. **Learning from the edits you make before posting**, instead of from thumbs up or down.
3. **A free Voice Check page**: no sign-in, no storage. Paste a few of your posts and a draft, and see how close it is and why. It runs on the same deterministic engine, so it costs nothing to serve.
4. **Portable `.timbre` voice profiles**: a small, versioned JSON file you can export, keep, and import into another brand or the Voice Check page. It holds style features and word lists only, never your raw samples unless you choose to include them.

## Goals for the next milestones

Each goal is measurable from this repo.

| # | Goal | Measure | Target |
|---|---|---|---|
| G1 | **Drafts sound like the brand** | Median Voice Match of branded drafts on the fixed voice evaluation set (`backend/scripts/voice-eval.mjs`, built in M2 from 5 brand sample sets × 4 briefs, free models only) | Record the baseline in M2, then **+15 points** with the critic loop on, with no more than 1 extra model call per draft |
| G2 | **POSTL learns from edits** | Average edit distance between draft and posted text, per user, first 5 posted drafts vs the next 5 (from `posts.content` vs `posts.postedContent`) | **25% smaller** for users with 10+ posted drafts |
| G3 | **Anyone can check a voice for free** | The Voice Check page works signed out; server stores nothing; p95 server time for 10 samples plus a 3,000-character draft | Live behind its flag, **0 stored documents**, **p95 under 300 ms** |

Guardrails for every milestone: nothing that works today breaks; every score says what it measures; no paid model credits.

## Roadmap

| Milestone | What ships | Flag |
|---|---|---|
| **M0: Truthful screens** | Remove the result view's claims that predict engagement; fix the character counter; stop the topic defaulting to "tech"; make the result view follow the variant on screen; History and Repurpose label their scores. Operations: a startup check that does one real Firestore read and logs whether the key works; fix the backend `npm audit` findings (2 critical, 4 high) without breaking anything. | none |
| **M1: Safe** (done = pushed) | Frontend `npm audit` critical/high fixed; Firestore rules proven owner-only with emulator tests; security headers and a Content Security Policy on Vercel; brand and campaign text treated as untrusted in prompts (prompt-injection hardening); per-user rate limits on AI routes; secret scanning and `npm audit` in CI; users can export and delete their own data (EU). | `dataControls` until it passes QA |
| **M2: Voice first** | "Brand" becomes "Your Voice" everywhere users see it (multiple voices kept for people writing for clients); first-run onboarding: paste 3 posts → the voice profile appears → a first draft with Voice Match, within 2 minutes, no empty dashboards; Campaigns leave the navigation behind a flag (code and data kept); designed waits, empty states and errors that say what to do next; icon-button names, Escape closes menus; every screen works at 375 px. | `firstRun`, `campaigns` (off) |
| **M3: Retention** | Connect accounts and post or schedule: LinkedIn, Threads and Bluesky first (check X API pricing before committing to X; it may need the human's money). A weekly plan with reminders, replacing Campaigns. An idea inbox. | one flag per feature |
| **M4: Critic loop** | One optional revision pass when Voice Match is below 70; both scores shown; counts as one generation for quota. Build `voice-eval.mjs` first and record the G1 baseline. | `criticLoop` |
| **M5: Edit learning** | "Edit before posting" in the result view; save `postedContent`; posted texts feed the voice profile as weighted samples; avoided words learned from deletions. | `editLearning` |
| **New visual identity** | The identity in "Visual identity" above, around POSTL's own palette and striped logo: the designer's reworked direction → the human picks → build it across the app in both themes; the Voice Match dial as the signature element; Meridian kept and restyled with it. Scheduled once the human has picked. | none (a retheme can't be half on) |
| **Landing page** | Leads with voice, not "post everywhere": the hero scores a draft against a voice, live. After the identity. | none |
| **Voice Check page** | Public `/voice-check` route: paste samples and a draft, see Voice Match and notes. An unauthenticated, rate-limited endpoint that stores nothing. | `voiceCheck` |
| **.timbre profiles** | Export a voice profile as `.timbre`, import one to create a voice, use one on the Voice Check page. Versioned schema with a validator. | `timbre` |

**Add soon (alongside M3, each its own spec):**
1. A faster model for the first-run draft. Tell the human the cost before enabling anything paid.
2. Privacy-friendly analytics hosted in the EU, with consent, measuring sign-up → first draft and 7-day return. Choosing and creating the account is the human's (accounts, possibly money).
3. Error tracking (frontend and backend), with personal data scrubbed. Same account rule.
4. A privacy policy, terms of service and an AI-provider disclosure page: drafted by us, marked for legal review, published only after the human's lawyer approves.

**Later roadmap (not being built yet):**
1. Visible voice growth over time.
2. Performance learning from connected accounts (only once accounts are connected, and only from real account data — never predicted).
3. A browser extension with Voice Match in the composer.

Also later: per-platform voice profiles, team voices.

## How we work

The company is five agents in `.claude/agents/`, coordinated by the main Claude Code session:

| Role | Does | Never |
|---|---|---|
| `product-lead` | Picks the next most valuable thing against the goals; writes specs in `docs/specs/` with acceptance criteria | Writes code |
| `engineer` | Builds one spec at a time in small, tested changes | Commits without review |
| `designer` | Owns the visual identity (see "Visual identity"); proposes directions for the human to pick; keeps every screen consistent with it; writes the words users see | Ships a new direction the human hasn't picked |
| `qa-user` | Uses the local app like a first-time user; runs the must-not-break check | Signs in, signs up or types passwords outside the local emulated stack |
| `reviewer` | Checks the change against its spec and these rules | Reviews its own work, edits code |

**A cycle:** product-lead writes a spec → engineer builds it → designer checks UI and copy → qa-user tests it → reviewer approves → commit → append to `STATUS.md` (what shipped, what the user test found, what comes next).

**Before every commit:** `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`, and a qa-user must-not-break check of sign-in, generation with and without a brand, repurpose, history, and brand and campaign saving.

**Pushing:** only at milestone ends, done by the main session without asking once the full gate and a qa-user run pass, followed by one short summary of what users will notice. A push to `main` deploys the backend on Render.

**Needs the human:** anything that needs their accounts (Render, Vercel, Firebase console, GitHub settings) or money (paid AI credits), deleting anything outside the repo, and signing in. Don't ask the human to check deploys or the live site; verify what we can and list the rest in the milestone summary.

### Feature flags

Big new features ship off by default and are turned on only after qa-user and reviewer pass them.
- Frontend: `VITE_FLAG_<NAME>=true` in `.env.local`, read through `src/config/flags.ts`.
- Backend: `FLAG_<NAME>=true` in `backend/.env`, read through `backend/src/config/flags.js`.
- Both helpers are added with the first flagged feature. Each flag has a default in code: off while the feature is built, switched on in code (not in Render or Vercel settings) once qa-user and reviewer pass it. A flag is removed once its feature has been on in production for a milestone.

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-06 | Push the finished M2 cycles now (mid-milestone). Keep POSTL's palette (Velvet, Harbour) and striped logo; the designer reworks one direction around them. After M2 comes M3 Retention (accounts and posting/scheduling on LinkedIn, Threads, Bluesky; weekly plan with reminders; idea inbox), then the critic loop and edit learning. Add soon: a faster first-run model (cost first), EU analytics with consent, error tracking, and legal pages drafted for legal review. | The human's priorities. |
| 2026-12-03 | The voice engine stays deterministic, with no model calls. | Free to run on every draft, explainable, testable, and safe for the no-sign-in Voice Check page. |
| 2026-12-03 | The voice profile is never sent to the model; only the brand's text fields are. | The profile is for measuring. Keeping it out of the prompt keeps the score an independent check. |
| 2026-12-03 | Voice Match appears only on drafts generated with a brand that has writing samples. | Without samples there is nothing honest to compare against. Unbranded drafts stay exactly as before. |
| 2026-12-03 | Remove the "Engagement" ring and "Momentum %" from the result view (M0). | They imply a prediction of engagement that POSTL cannot make; CLAUDE.md forbids it. |
| 2026-12-03 | Automated QA never signs up or signs in; it uses the human's open session. | Creating accounts and entering passwords on a real identity provider is the human's call. A local Auth emulator is the planned way to test sign-up. |
| 2026-12-03 | Push only at milestones, with one human-approved summary. | A push to `main` is a production deploy. |
| 2026-12-05 | Keep the Meridian scroll engine and its look; tune it in place (smoothness, wheelMultiplier, transform/opacity only, faster and lighter reveals, readout fixed at narrow widths, reduced motion), with before/after browser comparisons and a revert if anything gets worse. | The human's direction; it replaces the earlier plan to remove Meridian's effects in M3. |
| 2026-12-04 | Voice first: "Brand" becomes "Your Voice", onboarding starts from three posts, Campaigns move behind a flag. A new visual identity replaces the "don't retheme" rule; the human picks between two designer directions. Landing page leads with voice. New later roadmap (accounts and posting, weekly plan, idea inbox, voice growth, performance learning, browser extension), not being built yet. M2 is now Voice first, M3 the identity, M4 the landing page; Voice Check, critic loop, edit learning and .timbre move to M5–M8. | The human's new direction. |
| 2026-12-04 | New M1 "Safe" and M2 "First run" ahead of the Voice Check page and the critic loop (now M3–M6). | The human asked for security and a first-run experience next; production is live, so security goes first. |
| 2026-12-04 | The main session pushes at milestone ends without asking, once gate and QA pass. Flags are switched on in code after QA and review. | The human delegated pushes; switching flags in code avoids needing their Render or Vercel accounts. |
| 2026-12-04 | Automated QA signs up and signs in only on the local emulated stack (project demo-postl) with seed or throwaway @postl.test users; on the real stack it still uses only the human's session. | The emulators touch no real account or data, and qa-user can now test sign-up and deletion without the human. |
| 2026-12-03 | M0 also includes a startup Firestore check and the backend `npm audit` fixes, before the M0 push. | `/api/ready` only proved Firebase Admin started, not that Google accepts the key; the backend had 2 critical and 4 high advisories. |
