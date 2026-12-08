# Implementation progress

## Current phase
Phase 3 — Backend workflow foundation and Phase 4 connected screens (in progress; major business modules remain).

## Delivered
- **Foundation/access:** Next.js App Router, TypeScript, Tailwind, Vitest/ESLint, one same-origin API client, modular app/frontend/backend boundaries, hashed HttpOnly sessions, login/logout/me, permission/store context, CSRF-origin checks, and common JSON errors.
- **Schema and migration draft:** Prisma schema and a manually maintained initial InnoDB/utf8mb4 migration covering identity, roles/stores, catalog, inventory/transfer, supplier/purchase/receiving, customers/phones/addresses, orders/lines/reservations/status history/revisions, warnings, activity and idempotency. Prisma Schema WASM validation passed; the migration has only been parser-checked, not applied or compared using Prisma Migrate against a database.
- **Catalog/inventory:** product list/create, overview, inventory reads and locked/idempotent stock adjustment. Stock and transfer domain helpers/tests.
- **Purchasing/transfers:** supplier create/list, purchase create/list/detail/receipt/cancel, weighted-average costing, and transfer create/list/detail/action flows, with transaction, authorization, audit and idempotency logic.
- **Customers:** paginated list/create/match-phone/detail/edit/archive/restore/delete and address add/edit/default/remove API workflows; customer list/detail UI and phone helpers/tests.
- **Orders:** server-side decimal discount/totals calculation; create/list/detail/options APIs; new-order, list and detail UI; in-store sale stock deduction; Pending-to-Confirmed reservation with row locks, stock shortage responses/authorized override warning; Pre-order move-to-Pending, hold/release, and cancellation with reservation release. Order totals use deterministic proportional largest-remainder allocation; see the pending owner review in `docs/additional-change.md`.

## Architecture and decisions
- Frontend uses `/api/v1` through the shared client only. Route handlers validate/authorize; stock, transfer, customer-phone and order-money rules are in domain modules. Database access stays in backend/API code.
- One MariaDB/MySQL database using Prisma's MariaDB adapter; no Redis, worker or external courier service assumed.
- Purchase receiving requires both `purchases.receive` and `costs.view` because actual unit cost is mandatory and must be visible; see `docs/additional-change.md` for owner review before production role rollout.
- Protected specification files `docs/master-prompt.md`, `docs/database.md`, `docs/ui.md` and `docs/api.md` remain unchanged.

## Latest checks (2026-12-08)
- Node 24.23.0 was used through the npm `node@24` package (the system Node remains 22.22.3).
- `npm test`: passed, 5 files / 16 tests.
- `npm run lint`: passed with no warnings or errors.
- `npm run typecheck`: passed after generating an ignored local Prisma client from validated WASM DMMF using the Prisma 7.10.1 TypeScript client generator. This is not the normal CLI generation path and must be reproduced with `prisma generate` in a network-enabled environment.
- Direct optimized Next build (`DATABASE_URL='mysql://user:pass@127.0.0.1:3306/bms' npx -y node@24 node_modules/next/dist/bin/next build`): passed; Next compile, typecheck and static page generation completed. `npm run build` itself still cannot complete here because its `prisma generate` step attempts to fetch the blocked Prisma engine.
- Prisma Schema WASM validator/DMMF from `@prisma/prisma-schema-wasm` 7.10.0-5: validated schema and produced DMMF for 34 models. The pinned Prisma CLI `validate` and `generate` have not run successfully; their schema-engine download from `binaries.prisma.sh` fails in this environment.
- MySQL SQL parser accepted all migration fragments; this is syntax-only and not a substitute for MariaDB/MySQL execution. No test database/credentials were supplied; no database integration, transaction/concurrency test, Playwright run, or deployment verification has passed.

## Remaining work / blockers
- **Next:** validate and apply migrations on a disposable instance matching the target MariaDB/MySQL, then run the standard Prisma CLI validate/generate/build path and database integration tests. Review the manual migration's constraints/indexes and snapshot/locking semantics.
- Complete backend/UX per the protected specs: catalog editing/archiving/attributes/media, inventory movement history/reconciliation, user/role/store administration, auth rate limits/password reset, order editing/partial delivery/dispatch/courier/webhooks, returns/inspections/exchanges/refunds, courier payment reconciliation, reports, notifications and remaining settings/activity pages.
- Add database integration and Playwright coverage for sign-in, catalog/inventory, order reservations and in-store sales, receiving, transfers, customer matching, returns/exchanges/refunds, courier updates and reconciliation.
- Verify Hostinger Node runtime, DB version/privileges, deployment mode and scheduled task support before production release. Current application is not deployment-ready.
