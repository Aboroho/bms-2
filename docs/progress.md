# Project Progress

## Current phase

**Phase 2 — Database: in progress.** The database guide has now been incorporated from `main`; schema draft and domain arithmetic are started. No migration has been generated or applied. Phases 3–4 are not complete.

## Completed work

### Phase 1 — Project structure

- Established strict TypeScript / Next.js App Router foundation, modular frontend/backend/shared-contract structure and same-origin API client.
- Added Tailwind CSS, Zod, React Hook Form, Vitest, Playwright and server-side environment validation.
- Added a starter foundation screen with no fabricated business data.
- Phase 1 checks passed in the previous turn; deployment capability verification remains open.

### Phase 2 — Database (partial)

- Added `docs/database.md` from `origin/main` commit `aff585d` without switching branches.
- Added a Prisma 7.10.1 schema draft with 61 models and 15 enums covering setup/access control, catalog, inventory, purchasing, customers/orders, courier, returns/exchanges, refunds, payments, warnings, audit and settings.
- Added a Prisma config and explicit database scripts; no fallback database URL or credentials are supplied.
- Added exact Decimal money and weighted-average-cost functions with unit tests, following BP-19 and the database guide's decimal rules.
- Used Prisma's WASM schema validator/formatter via npm packages to validate the schema structure and generate its DMMF: **61 models and 15 enums passed validation**.

## Architecture and decisions

- Frontend-to-backend traffic remains HTTP-only through `src/frontend/lib/api-client`; Prisma code is not imported into UI code.
- Prisma 7 with `@prisma/adapter-mariadb` is selected for the MySQL target. The local runtime is Node 22.22.3; the selected Prisma package requires Node `^20.19`, `^22.12` or `>=24`, now reflected in `package.json`.
- `decimal.js` is used for weighted average cost and other exact money calculations; Javascript floating-point is not used for financial math.
- Decisions and deviations are recorded in `docs/additional-change.md`.

## Migrations and database changes

- No migration SQL exists yet; no MySQL database is available in this environment. The Prisma CLI's native schema engine attempted to fetch from `binaries.prisma.sh`, which is not reachable from this sandbox. `npm run db:validate` therefore cannot run here; WASM validation did run successfully.
- No database connection or migration was run. Do not apply a migration until generated SQL is reviewed and tested against a disposable database matching Hostinger's actual MySQL version.

## Checks

- `npm run typecheck` — passed.
- `npm run lint` — passed without warnings.
- `npm test` — passed (6 tests: API client and exact money/weighted-average-cost tests).
- `npm run build` — passed (Next.js 16.5.1 production build).
- `npm audit` — passed, 0 vulnerabilities.
- Prisma schema WASM validation — passed (61 models, 15 enums).
- `npm run test:e2e` — still blocked because Chromium is not installed; no browser test is claimed as passing.

## Blockers and remaining work

- Confirm the Hostinger plan's supported Node.js/Next.js deployment, MySQL version/collation/privileges and scheduled-task capabilities; the database guide prefers MySQL 8.0 but requires confirming the real server.
- Generate and review the initial migration with Prisma's native engine, then exercise it and transactional repository operations against a disposable matching MySQL database.
- Review the schema against every explicit FK, immutable-history, idempotency and transaction requirement in `docs/database.md`; add seed/install flow and database integration tests.
- Complete Phase 2 before backend Phase 3; then implement frontend Phase 4 workflows.

## Next task

Finish the database-schema review, make Prisma CLI/migration generation available in a compatible environment, and test the initial migration against a disposable MySQL target before treating Phase 2 as complete.
