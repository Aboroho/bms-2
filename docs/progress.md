# Implementation progress

## Current phase
Phase 4 — Frontend foundation and first connected workflows (in progress).

## Delivered
- **Phase 1 foundation:** Strict TypeScript Next.js App Router project, Tailwind base, ESLint, Vitest, environment template, shared API client, modular `src/app`, `src/frontend`, and `src/backend` boundaries. UI uses same-origin HTTP endpoints only.
- **Phase 2 database foundation:** Prisma 7 schema and initial InnoDB/utf8mb4 migration covering identity/roles/stores, catalog, stock balances and movements, suppliers/purchases/receipts, customers/orders, activity and idempotency. Seed establishes default settings, permissions, Administrator role and a main store; an administrator is only created when explicit bootstrap environment values are supplied.
- **Phase 3 backend foundation:** Persistent hashed HttpOnly sessions and login/me/logout routes; permission/store context; consistent JSON errors; product listing/creation with server-side price validation and cost redaction; inventory reads and an idempotent, locked, audited stock adjustment operation. Decimal average-cost and stock invariants have unit coverage.
- **Phase 4 UI foundation:** Responsive application shell and sign-in, live overview, catalog list/new-product workflow and inventory/adjustment screens wired to API endpoints.

## Architecture decisions
- `src/frontend` calls `/api/v1` through one typed client. Route handlers own transport validation/authorization and delegate stock rules to the domain module. Prisma is imported only in backend/infrastructure and API code.
- The single MariaDB/MySQL connection uses Prisma's MariaDB adapter; no second database, Redis or worker is introduced.
- See `docs/additional-change.md` for environment and migration-validation blockers.

## Checks run
- `npm test`: passed, 4 inventory domain tests.
- `npm run lint`: passed.
- `npm audit`: passed with 0 reported vulnerabilities after dependency pin/override.
- `npm run typecheck`: blocked because Prisma client generation could not run (the Prisma engine host is unreachable); remaining diagnostics stem from the missing generated client and its Prisma-derived callback types.
- `prisma validate` / `prisma generate`: attempted; blocked while Prisma CLI attempted to download its schema engine from a host unavailable in this sandbox.
- `npm run build`: attempted with a placeholder `DATABASE_URL`; blocked at the same Prisma engine download, before Next.js compilation.
- No database URL or disposable database was provided; migrations, transactions and API persistence have not been executed against MariaDB/MySQL. Local Node is 22.22.3, not the specified Node 24.

## Remaining work / next tasks
- Validate the schema and generated initial migration with Prisma 7 and the actual Hostinger MySQL/MariaDB version, then generate the Prisma client and run typecheck/build.
- Complete foundation hardening: login rate limits, full user/role/store administration, CSRF/session revocation coverage, activity search and notifications.
- Implement remaining business modules in dependency order: complete catalog attributes/media/edit/archive; inventory transfers and reconciliation; suppliers/purchase receiving and weighted average cost; customers/orders and status/reservation workflows; courier integrations/webhooks; returns/exchanges/refunds; courier payments; reports and remaining administration.
- Add database integration and Playwright acceptance coverage for concurrency, permissions, receiving, orders, returns, exchanges, refunds and reconciliation. Verify Hostinger deployment/runtime/scheduled-task support before depending on it.
