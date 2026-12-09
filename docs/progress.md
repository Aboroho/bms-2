# Project progress

**Current phase:** Phase 4 — frontend/API integration (partially implemented). The modular monolith is functional for several core workflows, but the specification is not yet complete and must not be treated as production-ready.

## Delivered so far

- Next.js App Router application, shared shell/navigation, API client, login/session authentication, role/permission checks, store-scoped APIs and browser-persistent active-store selection.
- Prisma 7 MySQL schema and initial SQL migration; 31 models and 6 enums currently represented. Seed requires `BOOTSTRAP_ADMIN_PASSWORD` (12+ characters) and does not generate transaction fixtures.
- Catalog/product and variant listing/creation, product detail/edit with optimistic versions, variant price/SKU/active edits, deactivate/archive/restore, customers, supplier listing/creation, inventory balances/adjustments, purchases and receiving with idempotency.
- Order creation with integer-paisa BDT calculations, line/order fixed or percentage discounts, price permission checks, Bangladesh phone normalization, browser draft recovery, customer phone-match selection, pre-order release, hold/release, cancellation, confirmation, dispatch and dispatched-line delivery resolution. Order status history and activity entries are persisted. In-store sale applies stock movement transactionally.
- Customer create/edit/archive/restore and guarded deletion APIs; order-time matching by normalized primary/alternate phone; customer edit/archive screens. Historical orders preserve their customer/address snapshots.
- Inventory movement-history API and UI with bucket-level running balances and paged history. Initial reports, business-name/low-stock settings and activity-history screens. Reports disclose their limited provisional contribution calculation instead of labelling it net profit. In-transit transfer quantities now appear in stock valuation, counted once.
- Added store transfers with draft creation, permission-scoped store/variant selection, atomic confirm-and-send stock deductions, destination-only full receipt, draft cancellation requiring a reason, immutable transfer movements and an in-transit valuation. Draft transfer editing and detailed timeline remain outstanding.
- Added migration-column alignment checking to `npm run db:validate`; manual client generation uses the Prisma schema WASM and TypeScript generator so builds do not require downloading the Prisma schema-engine binary.
- Updated Next.js to 16.5.1; production dependency audit (`npm audit --omit=dev`) reports 0 vulnerabilities.

## Architecture and boundaries

The repo uses `src/app` for Next.js routes/pages, `src/frontend` for the API client and shared shell/context, `src/backend/modules` for application/domain logic, and `src/shared/contracts` for Zod transport schemas. Database access is server-side only. Architecture is not fully compliant yet: several route handlers still make Prisma calls directly, feature modules are incomplete, and dedicated repositories/feature API services are not consistently separated.

## Validation run on 2026-12-09

- `npm run db:generate` — passed using local Prisma WASM/type generator.
- `npm run db:validate` — passed: 31 models, 6 enums; all scalar model columns exist in the initial migration.
- `npm run typecheck` — passed.
- `npm run lint` — passed without warnings after the latest edits.
- `npm run typecheck` — passed.
- `npm test` — passed, 18 domain tests.
- `npm run db:validate` — passed, schema and migration scalar columns checked.
- `npm run build` — passed with Next.js 16.5.1/Turbopack and route output.
- `npm audit --omit=dev` — passed, zero production vulnerabilities.
- Next 16 development preview on port 3001 started; `/login`, `/transfers`, `/inventory`, `/customers`, `/products` and `/products/test` returned HTTP 200; unauthenticated `/api/v1/auth/me` and `/api/v1/products` returned HTTP 401.
- Vitest emitted a non-failing config-loader warning. Node available in this sandbox is 22.22.3, below the specified Node 24 engine. No MySQL server/client is available here; migration application, DB-backed integration tests, concurrency tests, and Hostinger capability checks have not been run. No end-to-end Playwright journeys have been run.

## Required remaining work / blockers

1. Run final checks and a Next 16 preview smoke test; test with the required Node 24 runtime.
2. Obtain a disposable MySQL 8/MariaDB database and verify the initial migration and seed, schema constraints/indexes/foreign keys, transaction behavior and migrations against the actual supported database. The current migration has only been mechanically checked for scalar-column presence; this is not proof of application or full schema equivalence.
3. Implement the remaining specification modules and workflows: draft-transfer editing/detail timeline, catalog categories/brands/attributes/media, permanent-delete safeguards and variant-combination management; full customer detail and multiple-address management; order editing/bulk actions/admin override and courier state; courier submission/webhooks/events/provider configuration; returns/inspection, exchanges, refunds, courier-payment/COD reconciliation; user/role administration, notifications, full operational settings and exports.
4. Improve API contract consistency, thin route handlers, audit completeness, idempotency/optimistic concurrency and cost/store authorization across every endpoint.
5. Add database-backed integration and Playwright tests for authentication, product/stock, order dispatch, returns, exchanges, refunds and payment reconciliation; perform an architecture-boundary check.
6. Commit `53b1512` has been pushed to `arena/6091e8df-bms-2` as an incremental delivery; continue pushing coherent completed phases to this same branch.

**Next action:** continue implementing the outstanding required modules and database-backed/end-to-end tests. Verify the schema and migration against the supported MySQL/MariaDB version and run the release checks on Node 24 before calling the system production-ready.
