# Project Progress

## Current phase

**Phase 1 — Project structure: foundation scaffold complete; deployment verification pending.** Phases 2–4 are not complete.

## Delivered

- Established strict TypeScript Next.js App Router foundation with a modular frontend/backend/shared-contract layout and dependency rules documented in `README.md`.
- Added a centralized same-origin API client with typed success/error handling and support for explicit idempotency keys.
- Added lazy, server-only Zod environment validation; no credentials or database values are committed.
- Added Tailwind CSS, React Hook Form/Zod resolver, Vitest and Playwright project setup.
- Added an initial non-data-bearing foundation screen and focused API-client unit tests plus a browser smoke test.
- Recorded decisions and specification gaps in `docs/additional-change.md`.

## Architecture and decisions

- Frontend features communicate with the backend only through `/api/v1` HTTP calls; no Prisma or database code is present.
- Domain/application/infrastructure boundaries are planned per business capability and documented in the README. Avoid empty modules until their code is implemented.
- The repository's `docs/ui.md` is used as the UI source; other docs refer to it as `uiflow.md`.

## Migrations and database changes

None. `docs/database.md` is missing and Prisma has not been added. No Hostinger capability has been assumed or verified.

## Checks

- `npm run typecheck` — passed.
- `npm run lint` — passed without warnings.
- `npm test` — passed (3 API-client tests).
- `npm run build` — passed (Next.js 16.5.1 production build).
- `npm audit` — passed, 0 vulnerabilities.
- `npm run test:e2e` — attempted but blocked: Chromium is not installed in the environment. The Playwright test is present but is not claimed as passing.

## Blockers and remaining work

- Verify Hostinger-supported Node.js/Next.js deployment, MySQL version and scheduled-task capabilities before relying on those capabilities.
- Reconcile the absent `docs/database.md`; derive and document schema decisions from the policy/API contract without changing business rules.
- Phase 2 database implementation; Phase 3 backend; Phase 4 frontend workflows.

## Next task

Verify Hostinger's supported Node.js/Next.js and MySQL versions, then settle and record database schema guidance before Phase 2 implementation. Keep the E2E browser limitation visible until Chromium is available.
