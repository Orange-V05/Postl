# 016: Every control has a name, Escape closes menus, focus is visible

Goal: M2 "Voice first": "icon-button names, Escape closes menus" (COMPANY.md roadmap); STATUS.md cycle 1 finding 4.

> **Semantics, not style.** Names, states, keyboard behaviour and focus visibility are decided here; their look is not. The focus style uses only the existing `--ring-color` / `--accent-primary` tokens, so M3 restyles it by changing tokens. Names follow spec 021 ("voice", not "brand"). Campaign items are tested by rendering `CampaignForm` directly and, for qa-user, with `VITE_FLAG_CAMPAIGNS=true` (spec 022).

## Problem

**Icon-only buttons with no accessible name** (no text, no `aria-label`; `title` alone is not reliably announced and does not show on touch):
- Brand card edit and delete: `src/components/BrandVoiceForm.tsx:256-267`; form close ✕: `:330-332`.
- Campaign card edit and delete: `src/components/CampaignForm.tsx:298-303`; form close ✕: `:359-361`.
- Result view Regenerate, Copy, Export (title only): `src/components/studio/PostResultView.tsx:374-398`; variant previous/next chevrons (nothing): `:451-457`, `:469-475`.
- Library card: select checkbox (nothing) `src/components/PostHistory.tsx:449-456`; favourite star (nothing) `:478-483`; copy and delete (title only) `:522-535`.
- Repurpose card: copy and save (title only) `src/components/RepurposeStudio.tsx:104-122`; expand/collapse chevron (nothing, no `aria-expanded`) `:123-128`.

**Hidden until hover**, so invisible on touch screens and to keyboard users even when focused (`opacity-0 group-hover:opacity-100`): brand card actions `BrandVoiceForm.tsx:255`, campaign card actions `CampaignForm.tsx:297`, Library select `PostHistory.tsx:451`, star `:480`, copy/delete `:521`. At 375 px on a phone a user cannot copy or delete a Library draft or edit a brand except by tapping the whole card.

**Escape does nothing:**
- Mobile nav menu (`src/components/Navbar.tsx:147-186`); focus is not returned to the toggle (`:135-142`).
- Library Sort menu (`PostHistory.tsx:252-289`): no Escape, no outside click, no `aria-expanded`/`aria-haspopup`; Filters toggle (`:292-299`) has no `aria-expanded`.
- Delete confirmations on brand and campaign cards (`BrandVoiceForm.tsx:272-297`, `CampaignForm.tsx:307-…`): Escape should mean "No".

**Focus is hard to see on form fields.** The global ring (`src/index.css:163-167`) is overridden by `focus:outline-none` on most fields, leaving only a faint border change: `BrandVoiceForm.tsx:349`, `:356`; `CampaignForm.tsx:400`, `:412`, `:420`; `PostHistory.tsx:321`, `:328`, `:339`; `RepurposeStudio.tsx:336`, `:390`; `src/components/studio/ContextSelector.tsx:76`; the prompt's ring is 10% opacity (`src/components/studio/PromptInputArea.tsx:81`).

**Toggles without state:** Repurpose target buttons look like checkboxes but expose no checked state (`RepurposeStudio.tsx:360-378`); Repurpose source-type and tone chips (`:307-318`, `:403-413`) and campaign status buttons (`CampaignForm.tsx:371-382`) expose no pressed/selected state.

## Change

1. Every icon-only button gets an `aria-label` naming the action and, where there is a list, the item: "Edit voice Acme", "Delete voice Acme", "Close", "Regenerate draft", "Copy draft", "Export as Markdown", "Previous variant", "Next variant", "Select draft", "Add to favourites" / "Remove from favourites" (with `aria-pressed`), "Copy draft", "Delete draft", "Save to Library", "Collapse" / "Expand" (with `aria-expanded`). Keep `title` where it exists, matching the label.
2. Card actions are visible whenever the card has keyboard focus inside it (`group-focus-within`) and always visible on devices without hover and below the `md` breakpoint. Desktop hover behaviour is unchanged.
3. Escape closes: the mobile nav menu (focus returns to the toggle), the Sort menu (focus returns to Sort), the Filters panel, and any open delete confirmation (= "No"). The Sort menu also closes on an outside click. Sort and Filters buttons expose `aria-expanded`; Sort has `aria-haspopup="menu"` and its items `role="menuitemradio"` with `aria-checked`.
4. One shared focus style for text fields, selects and textareas: on `:focus-visible`, a 2 px ring in `var(--ring-color)` plus the border in `var(--accent-primary)`. Tokens only; both themes already define `--ring-color` (`src/index.css:47`, `:112`). Buttons keep the global outline.
5. Toggle state is exposed: Repurpose targets as `role="checkbox"` with `aria-checked` (or real checkboxes); single-choice chip groups as `aria-pressed` buttons (as `TopicSelector` already does, spec 001) or a `radiogroup` (as `ToneSelector` does, `src/components/studio/ToneSelector.tsx:25`).

## Out of scope

- Visual redesign of any control; colour, size and position stay (except actions now visible on touch). The new identity is M3.
- Arrow-key navigation for the Dashboard tab list (`src/pages/Dashboard.tsx:155-190`); a later spec.
- 375 px layout problems (spec 017), the Meridian overlap (spec 017), error and empty-state wording (spec 015).
- A full WCAG audit or colour-contrast changes.

## Flag

none.

## Acceptance criteria

1. Unit test per component, using `getByRole('button', { name })`: BrandVoiceForm "Edit voice Acme" and "Delete voice Acme"; CampaignForm "Edit campaign Spring launch" and "Delete campaign Spring launch"; PostResultView "Regenerate draft", "Copy draft", "Export as Markdown", and with 3 variants "Previous variant" / "Next variant"; PostHistory "Select draft", "Add to favourites" (`aria-pressed=false`), "Copy draft", "Delete draft"; RepurposeStudio card "Copy draft", "Save to Library", "Collapse" with `aria-expanded=true`.
2. A test that renders each of those components and asserts that every `button` has a non-empty accessible name (no exceptions list).
3. `Navbar` test: open the mobile menu, press Escape: the menu is gone and the toggle has focus with `aria-expanded=false`.
4. `PostHistory` test: open Sort, press Escape: menu closed, focus on Sort, `aria-expanded=false`; open Sort and click outside: closed. Selecting "By platform" sets `aria-checked=true` on it.
5. `BrandVoiceForm` test: open a delete confirmation, press Escape: the confirmation is gone and the brand is not deleted (mocked `deleteDoc` not called).
6. `RepurposeStudio` test: target "LinkedIn" is a checkbox with `aria-checked=true` by default and toggles.
7. Gate: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
8. qa-user, emulated stack, seed user, `VITE_FLAG_CAMPAIGNS=true`, no generation needed (use existing drafts), at 1280 px and 375 px, screenshots:
   1. Keyboard only (Tab, Shift+Tab, Enter, Space, Escape) on Studio, Library, Repurpose, Your Voice and Campaign: every focused control shows a visible focus indicator in light and dark mode; record any that does not.
   2. Library at 375 px: copy and delete buttons are visible on cards without hovering; copy a draft.
   3. Your Voice: Tab into a voice card; edit and delete buttons appear; open delete, press Escape: nothing deleted.
   4. At 375 px open the nav menu and press Escape (with a keyboard attached): it closes. Open Sort in Library and press Escape.
   5. Accessibility tree (browser devtools): no unnamed buttons on the five tabs.

## Must not break

Sign-in, generation with and without a voice, repurpose, history (favourite, status, select, delete), voice and campaign saving and deleting. Desktop hover look unchanged.
