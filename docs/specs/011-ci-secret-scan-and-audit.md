# 011: CI runs a secret scan and fails on high or critical npm advisories
Goal: M1 "Safe" (COMPANY.md roadmap: "secret scanning and `npm audit` in CI").

## Problem
- `.github/workflows/ci.yml` has two jobs, `frontend` (build and unit tests, `:10-44`) and `backend` (syntax and smoke, `:46-76`). It has no secret scan and no `npm audit`, so a committed key or a new critical advisory would pass CI.
- History (107 commits, read-only check by product-lead):
  - **No** `.env`, `firebase-key.json`, `service-account.json` or `*.pem` was ever added (`git log --all --diff-filter=A --name-only`). `.gitignore` covers `.env` and `.env.*` but not `.env.example`.
  - **Expected finding:** a Firebase **web** API key (`AIza…`) was hard-coded in `src/firebase.ts`, added in `1c474ab` ("Initial commit for deployment") and removed in `7a4c94a`. Firebase web keys are public by design (every built bundle contains one) and are not a credential. But gitleaks' `gcp-api-key` rule will flag it, so it needs an explicit, reviewed allowlist entry (see Change 3).
  - **Expected noise:** `backend/node_modules/` was committed in early history (for example `jose`, `google-auth-library` and `@grpc/grpc-js` sources). Their test fixtures can match generic rules.
  - **Test strings, not secrets:** `backend/scripts/firestore-check.test.mjs:197` and `docs/specs/005-startup-firestore-check.md:57` contain the literal `-----BEGIN PRIVATE KEY-----` followed by `MIIEv...`, a fake key used to prove the logger redacts.
- `.env.example` and `backend/.env.example` hold placeholders only (no `AIza` string). The CI build passes its own `ci-placeholder` values (`ci.yml:33-40`).
- Licence: `gitleaks/gitleaks-action@v2` needs a `GITLEAKS_LICENSE` secret for repositories owned by a GitHub **organization**; personal-account repos are free. The remote is `github.com/Orange-V05/Postl`, and product-lead cannot confirm whether that is a user or an organization. To avoid the question and any repo-settings change, **do not use gitleaks-action**: run the MIT-licensed gitleaks CLI directly.

## Change

**Commit 1: config and local scan.**
1. `.gitleaks.toml` at the root. It extends the default rules (`[extend] useDefault = true`) and adds an `[allowlist]` with:
   - `paths`: `(^|/)node_modules/`, `package-lock\.json$`.
   - `regexes`: `ci-placeholder`, `MIIEv\.\.\.`, `your[-_]?(api[-_]?)?key`, `<[A-Z_]+>`. Match the real placeholders in both `.env.example` files: the engineer reads them and keeps the list minimal.
2. `.gitleaksignore` holds **only** the fingerprint of the Firebase web API key finding in `src/firebase.ts` (commit `1c474ab`), with a comment: "Firebase web API key: public client identifier, removed in 7a4c94a. Restrictions are set in Google Cloud console (human)." Never allowlist by rule id. The key itself is not written anywhere in the repo.
3. `scripts/scan-secrets.mjs` with `npm run scan:secrets`. It runs `gitleaks git . --config .gitleaks.toml --redact --no-banner --exit-code 1` (full history) and then `gitleaks dir . …` (working tree, which skips `.gitignore`d files such as `.env.local`; the script passes the repo's ignore rules, or scans `git ls-files` output). It uses a `gitleaks` binary on PATH if present, otherwise Docker (installed locally): `docker run --rm -v <repo>:/repo ghcr.io/gitleaks/gitleaks:v8.<pinned> git /repo …`. If neither exists, it prints how to get one and exits 1. No pre-commit hook. Pin the same version in the script and in CI.

**Commit 2: CI.**

4. New job `secrets` in `ci.yml` on `ubuntu-latest`. Steps: `actions/checkout@v4` with `fetch-depth: 0` (full history), then `docker run --rm -v "$GITHUB_WORKSPACE:/repo" ghcr.io/gitleaks/gitleaks:v8.<pinned> git /repo --config /repo/.gitleaks.toml --redact --exit-code 1`. It runs on push and PR to `main`, like the existing triggers (`ci.yml:3-7`). No secrets or licence needed.
5. `npm audit --audit-level=high` as its own step in each existing job, after `npm ci`: root in `frontend`, and `backend/` in `backend` (that job already uses `working-directory: backend`). Moderate and low findings do not fail. Known accepted moderates: the backend `uuid` chain (spec 006) and any frontend dev-tool moderates spec 007 leaves.
   - Note: a new upstream advisory can turn CI red on a push that changed nothing. That is intended; it gets fixed by a small spec like 006 or 007.

## Out of scope
- GitHub's own secret scanning and push protection, and Dependabot. Those are repository settings: the human's GitHub account, optional, listed for the human.
- Rewriting history. Nothing found so far needs it.
- Rotating any key. If the scan finds anything other than the expected Firebase web key and test strings above, **stop and report** to the main session. Rotation needs the human (Firebase console, Render env).
- Restricting the Firebase web API key in Google Cloud console (human, optional).

## Flag
none.

## Acceptance criteria
1. `npm run scan:secrets` locally exits 0 over the **full history and working tree**. Its redacted output, saved to the scratchpad and not committed, shows only the expected findings, each suppressed by `.gitleaksignore` or the path or regex allowlist above. Anything else: stop and report (do not add it to the allowlist).
2. Negative test: write `AKIA` followed by 16 uppercase letters and digits (gitleaks' AWS access key rule) into a throwaway file in the working tree, outside any allowlisted path. `npm run scan:secrets` exits 1 and names the file. Delete the file afterwards and do not commit it.
3. `.env.example` and `backend/.env.example` produce no finding.
4. `npm audit --audit-level=high` exits 0 at the root (after spec 007) and in `backend/`. With 007 not yet merged, the root step fails; that proves the gate works, and is why 011 lands after 007.
5. On the PR or push, the CI jobs `secrets`, `frontend` and `backend`, and `rules` if spec 008 has landed, are all green. The `secrets` job log shows the commit count scanned, equal to `git rev-list --count HEAD`.
6. `node --check scripts/scan-secrets.mjs` passes. The full gate in COMPANY.md "Before every commit" passes.
7. No user-facing change, so qa-user runs only the must-not-break check (desktop and 375 px).

## Must not break
Sign-in, generation with and without a brand, repurpose, history, brand and campaign saving. CI must stay green for the existing jobs.
