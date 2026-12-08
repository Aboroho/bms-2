# Implementation progress

## Current phase
Phase 4 — Connected operational screens and transactional workflows (in progress; major business modules remain).

## Delivered
- **Foundation/access:** Next.js App Router, TypeScript, Tailwind, Vitest/ESLint, same-origin API client, modular app/frontend/backend boundaries, hashed HttpOnly sessions, login/logout/me, permission/store context, CSRF-origin checks, and common JSON errors.
- **Schema and migration draft:** Prisma schema and manually maintained initial InnoDB/utf8mb4 migration covering identity, roles/stores, catalog, inventory/transfer, supplier/purchase/receiving, customers/phones/addresses, orders/lines/reservations/status history/revisions, return/inspection history, warnings, activity and idempotency. Current Prisma WASM DMMF validation succeeded for 38 models; SQL parser accepted 47 statements after excluding its unsupported `SET NAMES` statement. Migration is unapplied and has not been compared through Prisma Migrate or run against MariaDB/MySQL.
- **Catalog/inventory:** product list/create, overview, inventory reads and locked/idempotent stock adjustment. Stock and transfer domain helpers/tests.
- **Purchasing/transfers:** supplier create/list, purchase create/list/detail/receipt/cancel, weighted-average costing, and transfer create/list/detail/action flows with transaction, authorization, audit and idempotency logic.
- **Customers:** paginated list/create/match-phone/detail/edit/archive/restore/delete and address add/edit/default/remove API workflows; customer list/detail UI and phone helpers/tests.
- **Orders:** server-side decimal discount/totals calculation; create/list/detail/options APIs; new-order, list and detail UI; in-store sale stock deduction; Pending-to-Confirmed reservation with row locks, stock shortage responses/authorized override warning; Pre-order move-to-Pending, hold/release, and cancellation with reservation release. Order totals use deterministic proportional largest-remainder allocation; see pending owner review in `docs/additional-change.md`.
- **Returns/inspections:** configurable seeded reasons; idempotent start-return, physical-receipt and inspection endpoints with order/store authorization, version checks, line split allocation, row-locked inventory movements/balance updates, warnings, order status derivation, audit and history reads; order-detail UI for selecting partial quantities, recording receipt dates and allocating inspected units to restock/damaged. Return defaults remain owner-review pending.

## Architecture and decisions
- Frontend uses `/api/v1` through the shared client only. Route handlers validate/authorize; stock, transfer, customer-phone and order-money rules are in domain modules. Database access stays in backend/API code.
- One MariaDB/MySQL database using Prisma's MariaDB adapter; no Redis, worker or external courier service assumed.
- Purchase receiving requires both `purchases.receive` and `costs.view` because actual unit cost is mandatory and must be visible; see `docs/additional-change.md` for owner review before production role rollout.
- Protected specification files `docs/master-prompt.md`, `docs/database.md`, `docs/ui.md` and `docs/api.md` remain unchanged.

## Latest checks (2026-12-08)
- Node 24.23.0 was used through the npm `node@24` package (system Node remains 22.22.3).
- TypeScript typecheck passed.
- ESLint passed with no warnings or errors.
- Vitest passed: 7 files / 21 tests.
- Direct optimized Next production build with placeholder `DATABASE_URL` passed, including compilation, typecheck and static page generation. `npm run build` itself still cannot complete here because `prisma generate` tries to fetch a blocked Prisma engine.
- Prisma `getInternalDMMF` from the locally installed Prisma 7.10.1 internals validated the current schema and returned DMMF for 38 models. An ignored local TS client was regenerated with the Prisma 7.10.1 TS generator. This is not the standard Prisma CLI generation path and must be reproduced using `prisma generate` in an environment that can download the required engine.
- `node-sql-parser` accepted 47 migration statements; its parser does not accept the migration's leading `SET NAMES`. This is syntax-only. There is no database service/connection to execute the migration or test transaction behavior.
- No database integration, concurrency, Playwright/browser acceptance, or deployment verification has passed. No DB credentials or disposable instance were supplied.

## Remaining work / blockers
- **Immediate next:** run Prisma CLI validate/generate and apply the migration on a disposable instance matching the target MariaDB/MySQL version; test transaction, locking and migration semantics. The current SQL was only parsed, not executed.
- Complete backend/UX per the protected specs: catalog editing/archiving/attributes/media, inventory movement history/reconciliation, user/role/store administration, auth rate limits/password reset, order editing/partial delivery/dispatch/courier/webhooks, exchange selection/order links/goods receipt, refunds, courier payment reconciliation, reports, notifications and remaining settings/activity pages.
- Add database integration and Playwright coverage for sign-in, catalog/inventory, order reservations and in-store sales, receiving, transfers, customer matching, returns/exchanges/refunds, courier updates and reconciliation.
- Verify Hostinger Node runtime, DB version/privileges, deployment mode and scheduled task support before production release. Current application is not deployment-ready.
