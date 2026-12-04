# 006: Fix the backend npm audit findings; check out JS/TS with LF
Goal: M0 operations (COMPANY.md roadmap M0: "fix the backend `npm audit` findings (2 critical, 4 high) without breaking anything"; decision log 2026-12-03). STATUS.md cycle 2 "Next", cycle 6. Item B is a "fix" for a Windows test failure.

## Problem

### A. Backend advisories

`cd backend && npm audit` on 2026-12-04 (read-only, confirmed by product-lead): **17 vulnerabilities: 2 critical, 4 high, 11 moderate.**

| Package (installed) | Severity | Pulled in by (`npm ls`) | Fix |
|---|---|---|---|
| `proxy-addr` 2.0.7 | critical | `express@5.1.0` | `npm audit fix` |
| `websocket-driver` 0.7.5 | critical | `firebase-admin@13.10.0` → `@firebase/database-compat` → `@firebase/database` → `faye-websocket@0.11.4` | `npm audit fix` |
| `body-parser` 2.3.0 | high | `express@5.1.0` | `npm audit fix` |
| `@fastify/busboy` 3.2.0 | high | `firebase-admin` | `npm audit fix` |
| `@grpc/grpc-js` 1.14.4 | high | `firebase-admin` → `@google-cloud/firestore@7.11.6` → `google-gax@4.6.1` | `npm audit fix` |
| `joi` 18.2.3 | high | **direct** (`backend/package.json`: `^18.1.1`); used by `backend/src/config/env.js` and `backend/src/validation/` | `npm audit fix` (stays within `^18`) |
| `fast-xml-parser`, `ip-address`, `qs` | moderate | transitive (firebase-admin / express) | `npm audit fix` |
| `uuid` <11.1.1 and its chain: `gaxios`, `google-gax`, `teeny-request`, `retry-request`, `@google-cloud/storage`, `@google-cloud/firestore`, `firebase-admin` (8 entries) | moderate | `firebase-admin@13` | **only** `npm audit fix --force`, which installs `firebase-admin@14.5.1` (major) |

So the brief's "all fixable without --force" is true for every critical and high finding, but **not** for the 8-entry `uuid` moderate chain.

### B. A test fails in a fresh Windows checkout

- There is no `.gitattributes`. This machine has `core.autocrlf=true`, so a fresh checkout writes CRLF.
- `scripts/verify-firebase-auth-config.mjs:1` starts with `#!/usr/bin/env node`. Under vitest (`scripts/verify-firebase-auth-config.test.ts` imports it), a CRLF shebang line fails with `SyntaxError: Invalid or unexpected token`. CI on Linux checks out LF and passes.
- `git ls-files --eol` today: every tracked text file is LF in the index (`i/lf`, 159 files). 19 working-tree files are CRLF (`w/crlf`), e.g. `backend/src/config/env.js`, `src/components/GeneratePost.tsx`, `postcss.config.js`; they are not modified in content. Binary/untyped files: `background.mp4`, `tree.jpg`, `push_error.txt` (`-text`), `tsconfig.tsbuildinfo`.

## Change

### A. `npm audit fix` in `backend/` (commit 1)

1. Run `cd backend && npm audit fix` (**no `--force`**). Node and npm versions must satisfy `backend/package.json` `engines` (Node >=22 <25, npm >=10), same as Render.
2. Review the diff before anything else:
   - `backend/package.json`: expected unchanged, or at most the `joi` range raised within major 18. Any major bump in `package.json` → stop and report.
   - `backend/package-lock.json`: only version bumps of the packages in the table above and their own sub-dependencies. Write in the commit message the before → after version of `express`'s `body-parser` and `proxy-addr`, `joi`, `@grpc/grpc-js`, `@fastify/busboy`, `websocket-driver`, and confirm `firebase-admin` and `express` stay on their current majors (13 and 5).
3. Run `npm audit` again and record the result in the commit message. Expected: 0 critical, 0 high, 8 moderate (the `uuid` chain).
4. Do not run `npm audit fix` at the repo root.

### B. `.gitattributes` (commit 2, separate)

Add `/.gitattributes`:
```
*.js   text eol=lf
*.mjs  text eol=lf
*.cjs  text eol=lf
*.ts   text eol=lf
*.tsx  text eol=lf
```
- Because the index is already LF for all of these, `git add --renormalize .` should stage **no** content changes; run it and confirm `git diff --cached --stat` shows only `.gitattributes`. If it shows anything else, stop and report rather than committing a mass renormalisation.
- The CRLF working-tree copies on this machine are not changed by the commit. The engineer refreshes them with `git checkout -- <file>` on the listed `w/crlf` .js/.ts/.tsx files only when they have no local edits (check `git status` first). Never `git reset --hard` or `git rm -r --cached .`.
- Markdown files (`DEPLOYMENT.md`, `UPGRADE_REPORT.md`) are not covered and stay as they are.

## Out of scope

- **`uuid` moderate chain**: needs `firebase-admin@14` (major). Its Firestore/Auth API and Node support must be reviewed first; a later spec, not M0. The advisory is a missing bounds check in `uuid` v3/v5/v6 when a caller passes a buffer; POSTL's own code does not call `uuid` (product-lead's reading; the engineer confirms with a grep of `backend/src`).
- **Frontend `npm audit`** (information only): at the repo root on 2026-12-04, 35 vulnerabilities (1 low, 18 moderate, 14 high, 2 critical). Some fixes are `--force` only and would install `firebase@9.14.0` (a downgrade) or a new `esbuild`. The frontend is a static Vite build on Vercel; most findings are build-time or dev-server (e.g. esbuild dev-server file read on Windows). Worth its own spec after M0.
- Upgrading `express`, `firebase-admin` or any other direct dependency beyond what `npm audit fix` picks.
- Any Render setting (the deploy runs `npm ci && npm run build`, `DEPLOYMENT.md:95`, which picks up the new lockfile with no settings change).
- Line endings for non-JS/TS files.

## Flag
none.

## Acceptance criteria

1. `cd backend && npm audit` reports 0 critical and 0 high; the remaining moderate entries are only the `uuid` chain listed above (paste the summary line in the commit message).
2. `cd backend && npm ls firebase-admin express joi` shows `firebase-admin@13.x`, `express@5.x`, `joi@18.x`; `npm ls` exits 0 (no invalid or missing peers).
3. The `backend/package.json` diff has no major-version change; the lockfile diff touches only dependencies of `express`, `firebase-admin` and `joi`.
4. `cd backend && npm ci && npm run build` passes (syntax check, `config:check`, `smoke:import`), and `cd backend && npm test` passes.
5. Real local boot: `cd backend && npm start` listens, `curl localhost:<PORT>/api/health` returns 200 with the usual body, `/api/ready` returns the same status as before the change, and (if spec 005 has landed) the log shows "Firestore check ok". A JSON POST with a malformed body still gets the structured 400 envelope (body-parser changed).
6. The full gate in COMPANY.md "Before every commit" passes, including `node backend/scripts/voice-profile.test.mjs`.
7. qa-user runs the full must-not-break check against the local backend after commit 1: sign-in, generation with and without a brand, repurpose, history, brand and campaign saving all pass, with no new console errors.
8. Commit 2 contains only `.gitattributes`. After it, `git ls-files --eol -- '*.mjs' '*.js' '*.ts' '*.tsx'` shows `attr/text eol=lf` on every file; in a fresh clone on Windows (`git clone` into the scratchpad, `npm ci`, `npx vitest run scripts/verify-firebase-auth-config.test.ts`) the test passes.
9. `git status` is clean after commit 2 (no files shown modified purely by line endings).

## Must not break
Sign-in, generation with and without a brand, repurpose, history, brand and campaign saving. Render deploys from the lockfile, so qa-user's run in criterion 7 is required before the M0 push.
