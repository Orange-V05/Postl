# 027: Privacy policy, terms and AI-provider pages
Goal: COMPANY.md "Add soon" item 4 ("A privacy policy, terms of service and an AI-provider disclosure page: drafted by us, marked for legal review, published only after the human's lawyer approves").

> **Publication rule.** The drafts in `docs/legal/` are not legal advice. Nothing is shown to users until the human's lawyer has approved the final text and the human has said so. Until then the flag stays off and the routes do not exist.

## Problem
- POSTL stores accounts, voices, writing samples, drafts and feedback (`firestore.rules`; spec 012's table) and sends brief and voice text to outside AI providers (`backend/src/services/generation/promptBuilder.js`, `backend/src/services/providers/`). Yet no page tells users what is stored, who receives it, or on what terms.
- The landing footer has only the logo and "Made by …" (`src/pages/Home.tsx:459-474`). Sign-up (`src/pages/Signup.tsx:196-201`) and "Your data" (`src/pages/Account.tsx:158-176`) link to nothing about privacy.

## Change
### Drafts (this spec's first deliverable, already written)
- `docs/legal/privacy-policy.md`, `docs/legal/terms-of-service.md`, `docs/legal/ai-providers.md`. Each opens with the banner "DRAFT — NOT LEGAL ADVICE — FOR REVIEW BY A QUALIFIED LAWYER BEFORE PUBLICATION". `[PLACEHOLDER: …]` marks facts only the human knows. `[CHECK: …]` marks facts the human or lawyer must verify (provider terms, regions, retention).
- Every factual statement in them is based on the code at the time of writing. When a spec changes what is stored or sent, its engineer updates the matching draft in the same commit (the reviewer checks this). Specs 024, 025 and 026 each touch these drafts.

### Pages (built only after approval; behind `legalPages`)
- Public routes `/privacy`, `/terms`, `/ai-providers` in `src/App.tsx` (no `PrivateRoute`), each rendering the approved text with a "Last updated" date and a document title.
- The approved text is copied into `src/content/legal/{privacy-policy,terms-of-service,ai-providers}.md` and imported with Vite's `?raw`. It is rendered by a small in-repo renderer (headings, paragraphs, lists, bold, links), with no raw HTML. Add a dependency only if the renderer cannot handle the approved text, and run `npm audit` if one is added.
- Links:
  - landing footer (`Home.tsx:459-474`): "Privacy", "Terms", "AI providers";
  - sign-up, under the form (`Signup.tsx:196`): one sentence linking Terms and Privacy. Its exact wording comes from the lawyer; the placeholder is "By creating an account you agree to the Terms and confirm you have read the Privacy policy.";
  - "Your data" (`Account.tsx`): a line under the page intro linking all three;
  - spec 025's banner "Details" link goes to `/privacy`.
- Current visual identity, theme tokens only, readable at 375 px, no Meridian effects on body text (it must be readable at once).

## Out of scope
- Cookie banners and consent logic (specs 025, 026).
- Translations; versioned acceptance records (storing who accepted which version needs a Firestore change and the lawyer's view).
- Changing what POSTL collects. If the review finds something we should stop collecting, that becomes its own spec.
- Choosing a lawyer, governing law or legal entity: the human's.

## Flag
`legalPages`: `VITE_FLAG_LEGAL_PAGES` through `src/config/flags.ts`. **Default off.** It is switched on in code only after the human records the lawyer's approval in STATUS.md, not after QA alone.

## Acceptance criteria
1. Flag off: `/privacy`, `/terms`, `/ai-providers` render the 404 page; the footer, sign-up and "Your data" show no legal links (unit tests with the flag mocked off).
2. Flag on: each route renders its heading and "Last updated" while signed out; the three links appear in the footer, on sign-up and on "Your data", and lead to the right routes.
3. Guard test (always runs, flag on or off): no file in `src/content/legal/` contains "DRAFT — NOT LEGAL ADVICE", "[PLACEHOLDER", "[CHECK" or "[REVIEWER NOTE". So unreviewed drafts cannot be published by copying them in.
4. The renderer escapes HTML: a fixture with `<script>` renders it as text (unit test).
5. Full gate in COMPANY.md passes.
6. qa-user, flag on, signed out and signed in, 1280 and 375 px: each page is readable, with no horizontal scroll; keyboard focus reaches every link; no console or CSP report errors.
7. Before the flag is switched on: STATUS.md records the lawyer's approval date and which text was approved, and the guard test passes.

## Must not break
Sign-in, sign-up, generation with and without a voice, repurpose, history, voice and campaign saving, "Your data" export and delete, the 404 page for unknown routes.
