# Implementation progress

## Current phase
Phase 4 — Frontend foundation and first connected workflows (in progress; not production-ready).

## Delivered so far
- **Foundation:** Next.js App Router, strict TypeScript, Tailwind, ESLint and Vitest; modular `src/app`, `src/frontend` and `src/backend` boundaries; same-origin `/api/v1` browser client; environment template and setup notes.
- **Database draft:** Prisma 7 schema and a hand-authored initial MySQL/MariaDB migration for identity, roles, stores, catalog, inventory, suppliers, purchases/receipts, transfers, customers/orders, activity and idempotency; development seed for settings, permissions, administrator role/main store, and explicit administrator bootstrap.
- **Access/API foundation:** hashed HttpOnly sessions and login/me/logout routes; permission/store context, same-origin checks, consistent API errors; catalog read/create, inventory read/adjustment, overview, supplier, purchase/receipt, transfer, store-option routes. Purchase/receipt and transfer workflows include transactional locking/idempotency patterns, audit entries and permission/store checks.
- **Inventory and purchasing domain:** stock and transfer invariants, weighted-average-cost helper, purchase quantity/status/decimal-total helpers, with unit tests. Purchase receipt flow updates stock and cost snapshots; UI collects actual cost and flags permission requirements.
- **UI:** responsive shell, sign-in, overview, product list/create, inventory and adjustment; supplier directory/create; purchase list/create/detail/receiving/cancellation; transfer list/create/detail/actions.

## Architecture and business decisions
- `src/frontend` calls `/api/v1` through the shared client. Route handlers handle transport validation/authorization; reusable stock, transfer and purchase rules live in domain modules. Prisma is used only by backend/API code.
- One MariaDB/MySQL connection via Prisma's MariaDB adapter; no extra database, Redis or worker assumed.
- Purchase receiving currently requires both `purchases.receive` and `costs.view` because staff must provide and verify actual unit cost. See `docs/additional-change.md`; owner review is needed before production role rollout.
- Protected specifications `docs/master-prompt.md`, `docs/database.md`, `docs/ui.md` and `docs/api.md` have not been changed.

## Latest checks (2026-12-08)
- `npm test`: passed, 3 files / 10 unit tests.
- `npm run lint`: passed with no warnings/errors.
- `git diff --check`: passed.
- `npm run typecheck`: failed. Prisma client is not generated, producing missing-client and Prisma callback implicit-`any` diagnostics across API/backend routes; also exposed two `isPrimary` type errors, now corrected in UI types. Re-run after client generation.
- `DATABASE_URL='mysql://user:pass@localhost:3306/app' npx prisma validate`: blocked before validation because the sandbox cannot reach `binaries.prisma.sh` to download Prisma's schema engine. As a fallback, Prisma's Prisma Schema WASM validator (`@prisma/prisma-schema-wasm` 7.10.0-5) validated the schema; it exposed invalid one-line enum syntax and a missing Store/ReceivingBatch relation, both corrected. This fallback is not a replacement for the pinned CLI's validation or migration testing.
- `DATABASE_URL='mysql://user:pass@localhost:3306/app' npx prisma generate`: same schema-engine download blocker; no generated client exists.
- `DATABASE_URL='mysql://user:pass@localhost:3306/app' npm run build`: stopped at `prisma generate` for the same blocker; Next.js compilation did not run.
- No database URL or disposable database was supplied. Migration has not been generated from the schema, validated, or applied. No database integration, concurrency, browser acceptance, or deployment checks have passed.
- Local Node is 22.22.3 while `package.json` targets Node >=24. `npm ci` succeeds with an engine warning; verify on Node 24 before deployment.

## Remaining work / blockers
- **Next:** restore Prisma schema-engine access (or run in an environment that can reach `binaries.prisma.sh`), validate/generate the client, then fix and re-run typecheck/build. Reconcile the schema and hand-authored migration against a disposable database before moving the frontend phase to complete.
- Resolve Prisma engine access and run schema validation/client generation. Fix all resulting Prisma/schema/type diagnostics, then run typecheck and a complete production build.
- Compare or regenerate the handwritten migration from the schema, validate it against the target MySQL/MariaDB version and apply it to a disposable database before trusting persistence. Review existing-data safety and transaction/locking behaviour.
- Complete the ordered requirements in `docs/master-prompt.md`: full user/role/store administration; login rate limits and session/CSRF hardening; activity/notifications; complete catalog attributes/media/edit/archive; order creation, reservations, dispatch/delivery and line-level lifecycle; courier integration/webhooks; returns/exchanges/refunds; courier payments; reports and remaining settings/admin.
- Add database integration and Playwright acceptance tests, especially multi-store authorization, idempotency/concurrency, receiving/weighted cost, orders/reservations, returns/exchanges/refunds and reconciliation.
- Verify Hostinger's Node runtime, database version/privileges, deployment mode and scheduled-task support before selecting production deployment steps.
