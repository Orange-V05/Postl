# 007: Fix the frontend npm audit critical and high findings

> **M1 order** (dependencies first; each spec ships on its own and is QA'd before the next):
> 1. **007** frontend dependency audit (this spec). Decides the Firebase major (stays 11), which fixes the `@firebase/rules-unit-testing` version used by 008, and must land before 011's audit gate can pass.
> 2. **011** CI secret scan and `npm audit` gate. Locks in 007 and guards every later M1 commit.
> 3. **008** Firestore rules proven owner-only. Adds the emulator setup that 012 reuses; the tightened rules are what 012's export/delete must respect.
> 4. **010** prompt-injection hardening and per-user AI rate limits. Adds the per-uid limiter that 012's routes reuse.
> 5. **012** export and delete my data, behind `dataControls`. Uses 008's emulator and 010's limiter.
> 6. **009** security headers and CSP. Last, so the policy is tested against the finished M1 app, including 012's download.
> 7. Milestone push: gate + full qa-user run, then (with the human's approval, see 008) `firebase deploy --only firestore:rules`.

Goal: M1 "Safe" (COMPANY.md roadmap: "Frontend `npm audit` critical/high fixed"). Follows spec 006, which listed this as information only (`docs/specs/006-backend-audit-fixes.md:241`).

## Problem

Root `npm audit` on 2026-12-04 (read-only, confirmed by product-lead): **35 vulnerabilities: 1 low, 18 moderate, 14 high, 2 critical.** Direct dependencies in `package.json:29-71`.

`npm audit fix --dry-run` (no `--force`, run read-only; the working tree was unchanged afterwards) would make these changes, all within the current ranges:

| Package | Severity | Path (`npm ls`) | Dry-run change |
|---|---|---|---|
| `cross-spawn` | critical | `cypress` → `execa`; `jest` → `glob` → `foreground-child` | 7.0.6 → 7.1.2 |
| `websocket-driver` | critical | `firebase@11.10.0` → `@firebase/database@1.0.20` → `faye-websocket@0.11.4` | 0.7.5 → 0.8.3 |
| `vite` | high | direct `^6.0.7` (installed 6.4.3); advisories in `launch-editor`, dev-server only | 6.4.3 → **6.4.6** (newest 6.x; still major 6) |
| `vitest` / `@vitest/mocker` | moderate | direct `^4.1.2` | 4.1.2 → 4.1.12 |
| `undici` | high | `jsdom@29` | 7.29.0 → 7.30.3 |
| `ws` | high | `jsdom@26` (jest-environment-jsdom) | 8.21.1 → 8.23.1 |
| `nanoid`, `source-map-js` | high | `postcss` | 3.3.16 → 3.3.20; 1.2.1 → 1.3.0 |
| `browserslist`, `brace-expansion`, `js-yaml`, `systeminformation` | high | autoprefixer/babel, jest, jest, cypress | bumped |
| `glob`, `minimatch`, `jest*`, `moment`, `qs`, `terser`, `postcss-selector-parser`, `baseline-browser-mapping` | moderate | dev tooling | bumped |

Three groups are **not** fixed by `npm audit fix`:

1. **`firebase` / `@firebase/firestore` / `@firebase/firestore-compat` (high).** The only cause is `@grpc/grpc-js@1.9.16` (`<1.13.6`: GHSA-m9gg-hp2v-232j high, GHSA-f596-whhp-79r4 low). `npm audit` suggests `firebase@9.14.0`, a downgrade: do not do that. Product-lead checked every line (`npm view firebase@<v> dependencies`, then `@firebase/firestore@<v> dependencies`):

   | firebase | @firebase/firestore | @grpc/grpc-js range |
   |---|---|---|
   | 11.10.0 (installed; last 11.x) | 4.8.0 | `~1.9.0` |
   | 12.0.0 / 12.10.0 / 12.19.0 (last 12.x) | 4.9.0 / 4.12.0 / 4.17.2 | `~1.9.0` |
   | 13.0.0 / 13.4.0 (latest) | 4.18.0 / 4.20.0 | `~1.9.0` |

   **No Firebase release clears the advisory**: every one pins `~1.9.0`, and the newest 1.9.x is 1.9.16. So a Firebase major bump buys nothing here and is not needed. `grpc-js` is only used by Firestore's **Node** build; the browser bundle uses WebChannel. Product-lead confirmed: `grep -l grpc dist/assets/*.js` finds nothing. The advisories are about a gRPC **server** (`getAuthContext`, server error messages), which POSTL's browser client never runs.
2. **`react-router` (high) via `react-router-dom@6.30.4`.** GHSA-x8j4-g9rr-8j87 (ReDoS in `matchPath` trailing-slash handling) is patched only in `react-router@7.18.3`; GitHub's advisory lists no 6.x fix. The dry run's 6.30.6 is still in range. Usage is small: `src/main.tsx:3` (`BrowserRouter`), `src/App.tsx:2` (`Routes`, `Route`), `src/components/Navbar.tsx:2` (`Link`, `useNavigate`, `useLocation`), `src/components/PrivateRoute.tsx:2` (`Navigate`), `src/hooks/useMeridian.ts:2`, `src/pages/home.tsx:2`, `src/pages/Login.tsx:4`, `src/pages/Signup.tsx:3`, `src/components/Navbar.test.tsx:2` (`MemoryRouter`). Every one of these exists unchanged in v7.
3. **`esbuild` (low).** The direct devDependency `esbuild@^0.27.4` (`package.json:54`, installed 0.27.7) needs 0.28.x. Nothing in the repo imports it (grep: only `package.json`); Vite uses its own `esbuild@0.25.12`, which is not affected.

Backend re-check (2026-12-04): `cd backend && npm audit` gives **8 moderate, 0 high, 0 critical**, the `uuid` chain from spec 006. Unchanged; nothing to do.

## Change

**Commit 1: `npm audit fix` plus a grpc-js override.**
- Run `npm audit fix` at the repo root, **without `--force`**.
- Add to the existing `overrides` block (`package.json:22-27`): `"@grpc/grpc-js": "^1.14.7"` (1.14.7 is the current latest; anything `>=1.13.6` clears both advisories). Run `npm install` so the lockfile records it.
- Keep `firebase` on `^11.8.1` (installed 11.10.0, the last 11.x). Do not change the range to 12 or 13.
- Review the diff. `package.json` should change only in `overrides`. The lockfile should only bump the packages in the table, plus `@grpc/grpc-js` 1.9.16 → 1.14.x. Any other major bump: stop and report.
- Write the before → after versions of `vite`, `websocket-driver`, `cross-spawn` and `@grpc/grpc-js` in the commit message, with the new audit summary line.

**Commit 2: react-router 7.**
- Replace `react-router-dom@^6.30.1` with `react-router-dom@^7.18.3`. v7 still ships `react-router-dom` as a re-export package, so no imports change.
- Fix only what TypeScript, the tests or the dev console report. Expected: nothing, or removing v6 future-flag props if any exist (`grep -rn "future" src/main.tsx`: none today).
- `vite.config.ts:31` keeps working. The chunk test `id.includes('react')` already places `react-router` in `vendor`. Do not change chunking.
- Rollback: if v7 breaks something that cannot be fixed in this commit, drop commit 2. Record `react-router` as a remaining high finding with this reason: it is client-only, and the worst case is a crafted URL hanging the visitor's own tab. Then open a follow-up spec.

**Optional, same commit 1:** remove the unused `esbuild` devDependency (`package.json:54`) to clear the low finding. Do this only if `grep -rn "esbuild" --include=*.{js,mjs,cjs,ts} . --exclude-dir=node_modules` finds no use. Otherwise leave it and list it.

## Out of scope
- Any Firebase major (12 or 13), because it does not fix the finding. `@firebase/rules-unit-testing` must match the major, so spec 008 uses `^4` (peer `firebase ^11`).
- Vite 7 and Vitest majors.
- The remaining moderate findings, if `npm audit fix` leaves any. List them in the commit message with the reason (dev or test tooling).
- Backend dependencies (spec 006; re-confirmed above).
- `npm audit` in CI (spec 011).

## Flag
none.

## Acceptance criteria
1. `npm audit` at the root reports **0 critical and 0 high**. Paste the summary line in the commit message. If commit 2 was dropped, the only high is `react-router` (rollback note above).
2. `npm ls @grpc/grpc-js` shows only `>=1.13.6` versions. `npm ls firebase` shows `11.x`. `npm ls vite` shows `6.4.6` or a later 6.x. `npm ls react-router` shows `>=7.18.3` (after commit 2). `npm ls` exits 0.
3. `npm run build` passes, and `grep -l grpc dist/assets/*.js` still finds nothing.
4. The full gate in COMPANY.md "Before every commit" passes after each commit: `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
5. Firestore's Node build loads with the overridden grpc-js: `node --input-type=module -e "await import('firebase/firestore'); console.log('ok')"` prints `ok`. Spec 008's emulator tests later exercise it for real.
6. `cd backend && npm audit` still reports 0 critical and 0 high.
7. qa-user, Firebase QA plan, desktop and 375 px, on `npm run dev` after **each** commit:
   - Sign-in: reload `/dashboard` with the existing session. Still signed in, email shown in the nav. qa-user does **not** press Logout (it cannot sign back in) and never types a password; the human's open session must survive the reload. The `/login` page renders its form.
   - Firestore reads: Library lists existing posts and both sorts work. The Brand and Campaign pickers list existing items.
   - Firestore writes: generate a draft, which saves to `posts` and shows in the Library. Toggle favourite and status. Create, edit and delete a brand and a campaign. Save a Repurpose asset. Send feedback.
   - Routing (commit 2): `/`, `/login`, `/signup`, `/dashboard` and `/generate` load. A signed-out redirect from `/dashboard` is covered by a unit test of `PrivateRoute` (add one if none exists), not by logging out. In-app nav links work, as do Back and Forward. On a hard reload of `/dashboard` the page is not blank.
   - No new console errors.

## Must not break
Sign-in, generation with and without a brand, repurpose, history, brand and campaign saving.
