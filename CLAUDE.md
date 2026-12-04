# POSTL — notes for Claude Code

POSTL is an AI writing studio for social content. Its core idea is that every draft should sound like the person or brand it is written for, and the app should be able to show that it does.

## Layout

- `src/` — React 18 + TypeScript + Vite + Tailwind. Zustand store in `src/store/useStore.ts`. Studio controls in `src/components/studio/`. Firestore reads/writes from the client go through `src/lib/ownedDocs.ts` and the forms.
- `backend/src/` — Express (ES modules, plain JS). Routes → controllers → services.
  - `services/generation/` — the pipeline: `briefAnalyzer` (scores the brief) → `promptBuilder` → provider call → `outputParser` → `strategy.service` (Platform Fit Score).
  - `services/providers/` — provider registry and model catalog. Pollinations and OpenRouter free models are the zero-cost path; Ollama is dev-only; Hugging Face is a fallback.
  - `services/voice/` — the voice engine: `compileVoice(samples)` builds a profile, `scoreVoiceMatch(draft, profile)` scores a draft 0–100 with plain-language notes. Deterministic, no model calls.
  - `services/quota/` — per-user daily quotas in Firestore (`usageQuotas`).
- `firestore.rules` / `firestore.indexes.json` — every user-owned document carries `userId`.

## Commands

- Frontend: `npm run dev` (port 3005), `npm run build`, `npm run test:unit`
- Backend: `cd backend && npm start`, `npm run build` (syntax check)
- Voice engine test: `node backend/scripts/voice-profile.test.mjs`
- After touching any backend file: `node --check <file>`

## Rules

- **Write files with the Edit/Write tools, never by piping strings through a shell.** `outputParser.js` was once corrupted this way: every `\s`, `\\` and `\n` was turned into a literal character and the backend stopped booting. After editing any file that holds regexes or escape sequences, run `node --check` on it.
- Never commit `.env*`, `backend/firebase-key.json`, `backend/service-account.json` or `node_modules`.
- Brand and campaign context should be loaded on the server from `brandProfileId` / `campaignId`, not trusted as free text from the client.
- Scores shown to users (Brief Score, Platform Fit, Voice Match) must say what they measure and must not claim to predict reach or engagement.
- Follow the visual identity in COMPANY.md ("Visual identity"). Changes to it go through the designer's proposals and the human's pick; don't restyle ad hoc.
- Small, separate commits: one concern per commit.
