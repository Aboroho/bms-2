# Implementation progress

## Current phase
Phase 4 — Connected operational screens and transactional workflows (in progress; major business modules remain).

## Delivered
- **Foundation/access:** Next.js App Router, TypeScript, Tailwind, Vitest/ESLint, same-origin API client, modular app/frontend/backend boundaries, hashed HttpOnly sessions, login/logout/me, permission/store context, CSRF-origin checks, and common JSON errors.
- **Schema and migration draft:** Prisma schema and manually maintained initial InnoDB/utf8mb4 migration covering identity, roles/stores, catalog, inventory/transfer, supplier/purchase/receiving, customers/phones/addresses, orders/lines/reservations/status history/revisions, return/inspection, exchange-selection/link/goods-receipt, refund, warnings, activity and idempotency records. Prisma WASM DMMF validation succeeded for 43 models; SQL parser accepted 55 statements after excluding its unsupported `SET NAMES` statement. Migration is unapplied and has not been compared through Prisma Migrate or run against MariaDB/MySQL.
- **Catalog/inventory:** product list/create/detail/edit, variant price/status edits, activate/deactivate/archive/restore, history, and guarded permanent deletion only without transaction or stock records. Catalog Settings category tree and brand list/create/edit/activate/deactivate plus deletion guards. Category reparenting rejects cycles and categories/brands in use cannot be deleted. Overview, inventory reads, locked/idempotent stock adjustment, and per-variant movement history API/UI with store/bucket/type/date filters and reconstructed balance-after values. Movement history user filtering and CSV export, inventory adjustments list, and fuller inventory filters/summary remain incomplete. Stock and transfer domain helpers/tests.
- **Purchasing/transfers:** supplier create/list, purchase create/list/detail/receipt/cancel, weighted-average costing, and transfer create/list/detail/action flows with transaction, authorization, audit and idempotency logic.
- **Customers:** paginated list/create/match-phone/detail/edit/archive/restore/delete and address add/edit/default/remove API workflows; customer list/detail UI and phone helpers/tests.
- **Orders:** server-side decimal discount/totals calculation; create/list/detail/options APIs; new-order, list and detail UI; in-store sale stock deduction; Pending-to-Confirmed reservation with row locks, stock shortage responses/authorized override warning; Pre-order move-to-Pending, hold/release, cancellation and per-line Mark Delivered. Order totals use deterministic proportional largest-remainder allocation; see pending owner review in `docs/additional-change.md`.
- **Returns/inspections:** configurable seeded reasons; idempotent start-return, physical-receipt and inspection endpoints with order/store authorization, version checks, line split allocation, row-locked inventory movements/balance updates, warnings, order status derivation, audit and history reads; order-detail UI for partial quantities, receipt dates, inspection outcomes and stock movements.
- **Exchanges:** server-side short-lived exchange selection records, eligibility and partial-line splitting, ordinary replacement-order creation with atomic exchange links, original-order status lifecycle on replacement delivery/cancellation, exchange goods receipt into Pending Inspection using the common inspection records, receipt reversal limited to goods still pending inspection, related-order history and order-detail UI.
- **Refunds:** refund list/create/edit/void APIs with collected-amount limit, authorized override, configurable methods/reasons, idempotency/audit/version checks, and order-detail financial summary/record/edit/void UI. Refund limit logic has unit tests.

## Architecture and decisions
- Frontend uses `/api/v1` through the shared client only. Route handlers validate/authorize; stock, transfer, customer-phone, order-money, exchange selection and refund-limit rules are in domain modules. Database access stays in backend/API code.
- One MariaDB/MySQL database using Prisma's MariaDB adapter; no Redis, worker or external courier service assumed.
- Purchase receiving requires both `purchases.receive` and `costs.view` because actual unit cost is mandatory and must be visible; see `docs/additional-change.md` for owner review before production role rollout.
- Return reasons, refund methods/reasons, and order discount allocation are implementation assumptions pending owner review in `docs/additional-change.md`.
- Protected specification files `docs/master-prompt.md`, `docs/database.md`, `docs/ui.md` and `docs/api.md` remain unchanged.

## Latest checks (2026-12-08)
- Node 24.23.0 was used through the npm `node@24` package (system Node remains 22.22.3).
- TypeScript typecheck passed; ESLint passed with no warnings/errors; Vitest passed: 9 files / 27 tests.
- Direct optimized Next production build with placeholder `DATABASE_URL` passed, including compilation, typecheck and static page generation. `npm run build` itself still cannot complete here because `prisma generate` tries to fetch a blocked Prisma engine.
- Prisma `getInternalDMMF` from locally installed Prisma 7.10.1 internals validated the current schema and returned DMMF for 43 models. An ignored local TS client was generated using the Prisma 7.10.1 TS generator. This is not the standard Prisma CLI generation path and must be reproduced using `prisma generate` in an environment that can download the required engine.
- `node-sql-parser` accepted 53 migration statements; its parser does not accept the migration's leading `SET NAMES`. This is syntax-only. There is no database service/connection to execute the migration or test transaction behavior.
- No database integration, concurrency, Playwright/browser acceptance, or deployment verification has passed. No DB credentials or disposable instance were supplied.

## Remaining work / blockers
- **Immediate next:** run Prisma CLI validate/generate and apply the migration on a disposable instance matching the target MariaDB/MySQL version; test transaction, locking and migration semantics. The current SQL was only parsed, not executed.
- Complete backend/UX per the protected specs: catalog attribute/value schema and variant Cartesian generation/preview, product image gallery and secure media upload/URL validation (not implemented; category/brand settings are partial), inventory movement history/reconciliation, user/role/store administration, auth rate limits/password reset, order editing/partial delivery/dispatch/courier/webhooks, courier payment reconciliation, reports, notifications and remaining settings/activity pages. Exchange and refunds still need full browser acceptance and integration coverage.
- Add database integration and Playwright coverage for sign-in, catalog/inventory, order reservations and in-store sales, receiving, transfers, customer matching, returns/exchanges/refunds, courier updates and reconciliation.
- Verify Hostinger Node runtime, DB version/privileges, deployment mode and scheduled task support before production release. Current application is not deployment-ready.
