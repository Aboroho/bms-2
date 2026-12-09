# Project Progress

## Current phase

**Phase 3 — Backend: started (foundation); Phase 4 — Frontend: started.** The refreshed master prompt was fetched from `origin/main` commit `2072181`. Its new instruction says to record environment-blocked tests and continue; migration tooling/database verification remains recorded as incomplete, and work is proceeding rather than treating that blocker as a stop. Phases 2 and 3 remain incomplete; Phase 4 now has the authenticated shell, sign-in/password-change and core administration/settings screens, with the remaining specified workflows still outstanding.

## Completed work

### Phase 1 — Project structure

- Established strict TypeScript / Next.js App Router foundation, modular frontend/backend/shared-contract structure and same-origin API client.
- Added Tailwind CSS, Zod, React Hook Form, Vitest, Playwright and server-side environment validation.
- Added a starter foundation screen with no fabricated business data.
- Phase 1 checks passed; deployment capability verification remains open.

### Phase 2 — Database (partial; outstanding validation logged)

- Added the authoritative database guide from `main` commit `aff585d`; source specifications are now left unchanged per the refreshed master prompt.
- Added Prisma 7.10.1 schema draft with 61 models and 15 enums, Prisma config/database scripts, an idempotent `prisma/seed.ts` initial setup for business settings, the Administrator role, permission catalogue, and an environment-supplied first admin, plus Decimal money/weighted-average-cost utility. Added `User.mustChangePassword` to support the specified forced reset after a temporary password. `db:seed` and `db:setup` scripts are present; the seed has not been run against a database, and the latest schema/client change was generated through the in-process generator only; native migration generation remains unavailable.
- Prisma WASM structural validation passed (61 models, 15 enums); the Prisma Client was generated with the in-process generator.
- No migration SQL has been produced or reviewed, and no MariaDB connection/integration test has run. `binaries.prisma.sh` is unreachable from this environment; `npm run db:validate`, `npm run db:generate`, and migration generation through the Prisma CLI fail while fetching its native engine. Direct WASM diff attempts crashed. Record this as outstanding and continue the next independent backend step as required by the refreshed master prompt.
- Hostinger's exact MariaDB release/collation/privileges and deployment capabilities are unconfirmed.

### Phase 3 — Backend (foundation in progress)

- Added a server-only Prisma Client factory using `@prisma/adapter-mariadb`, with no embedded/fallback credentials.
- Added shared API transport helpers for success/error envelopes, request IDs, status mapping, and sanitized unexpected-error responses.
- Added scrypt password hashing/verification, opaque random session tokens stored only as SHA-256 digests, persistent session lookup/revocation, and `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`, and `POST /auth/change-password` routes. Login requires same-origin requests and uses an HttpOnly, SameSite=Lax cookie; temporary-password users must change it before protected operations.
- Added server-side permission/store-scope guards and a protected-route wrapper that injects the authenticated user and request ID. Cross-store reads are allowed only through the explicit inventory-read guard; writes and ordinary reads require assignment, while the fixed Administrator role has all-store scope.
- Added a permission catalogue based on UI Appendix A, role/permission query services, and protected `GET /admin/permissions`, paginated/detail `GET /admin/roles`, filtered/paginated `GET /admin/users`, and authenticated `GET /stores` endpoints. Added idempotent `POST /admin/roles`, versioned/idempotent `PATCH /admin/roles/{roleId}`, duplicate/delete role actions, `POST /admin/users`, and `POST /stores`; role/user/store mutations are audited and idempotent. User creation uses temporary passwords, role/store/employee validation, and forced-password-change state; responses omit password hashes and temporary passwords.
- Added protected user detail and versioned edit/status routes plus sign-out-everywhere. User updates validate role/store assignments and unique identifiers, revoke sessions on deactivation, prevent self role changes, and block deactivation/removal of the final active Administrator. Sign-out-everywhere is idempotent and audited.
- Added protected `GET`/`PATCH /settings/business`. Profile changes are versioned, idempotent, and audited; logo media IDs are validated, while the fixed BDT currency and Asia/Dhaka timezone are read-only.
- Added store detail, update, activation, and deactivation routes. Updates are versioned, idempotent, and audited; store codes are normalized, duplicate codes are rejected, and transaction locking prevents deactivating the final active store. Non-administrators can only read active stores assigned to them.
- Added protected localisation read/update routes. Date and number formats are restricted to explicit supported choices, versioned, idempotent, and audited; currency and timezone remain fixed.
- Added versioned, audited, idempotent admin-assisted password reset using a temporary password; it forces password change and revokes existing sessions without returning or logging the credential. Public self-service recovery remains disabled until a secure email delivery provider is configured.
- Added catalog settings APIs for brand, category, attribute, and attribute-value operations. Mutations are audited, idempotent, and version-aware; category cycles are rejected; in-use records are protected from deletion; color swatches and SKU codes are validated.
- Added protected product list, create, and detail APIs, plus variant detail reads. Product creation validates active category/brand/attribute references, Cartesian variant combinations (maximum 500), unique SKUs, prices/discounts, media references, and returns audited/idempotent responses. Product reads filter Purchase Cost/Average Cost unless `costs.view` is granted. Versioned, audited, idempotent product activate/deactivate/archive/restore actions and guarded deletion (blocked by stock or transaction references) are implemented. Variant edits (SKU/prices/status/threshold/image association) are versioned, audited, and idempotent. Versioned product field PATCH now covers catalog identity, classification, pricing/SEO, and primary/gallery image references to already uploaded media. Added authenticated multipart upload/metadata/content/delete endpoints for JPG/PNG/WebP in a configurable persistent local directory, with content-signature checks, 5 MB cap, audited/idempotent mutations, in-use deletion protection, and syntactic/public-host URL validation (external images are not fetched server-side). Added a read-only product variant-change preview that classifies kept/new/removable/deactivatable variants, generates SKU suggestions, reports SKU conflicts/length validation, and preserves referenced variants. Added `GET /inventory/variants/{variantId}/stock` as a stock-hint endpoint with permission-scoped per-store buckets, low-stock status, and zero-balance behavior. Applying/revalidating proposals in product PATCH and external URL preview remain outstanding.
- Added inventory variant stock-bucket reads, filtered/paginated inventory and summary/valuation APIs, paginated variant movement history, adjustment history/detail, and idempotent inventory adjustments. Adjustments update the balance, append a movement, write activity, and preserve average cost atomically; negative available stock requires an Administrator with `inventory.override` and a reason, and Damaged stock is write-off-only. Added draft transfer create/edit/list/detail/cancel plus confirm-send and full receive transitions. Confirmation validates all Available quantities before writes, updates source On-hand/In Transit, snapshots Average Cost, and appends movements; receiving clears source In Transit and adds destination On-hand atomically. Added supplier list/detail/create/update/archive/delete APIs with versioning, audit/idempotency, duplicate-name checks, cost-safe recent-purchase history, and deletion protection. Added purchase-order list/detail/create and batch receiving APIs. Create validates supplier/store/active variants, snapshots line labels, computes exact Decimal totals, enforces store scope, and records idempotent audited writes. Receipt posting is versioned/idempotent, checks receive-over permission/reason and assigned receiving store, updates On-hand and append-only movement rows, tracks over-receipts, recalculates Average Cost from non-damaged global stock, updates variant Purchase Cost, purchase status and receipt history in one transaction. Cost values in purchase and receipt responses are redacted without `costs.view`. Purchase order cancellation before any receipt is versioned/idempotent and audited. Added customer list/detail/search, phone-match, create/edit/archive/restore/delete APIs with idempotent audited mutations, Bangladesh phone normalization, version checks, and order-history deletion protection. Create accepts nested address/default-address snapshots; address create/edit/set-default/delete routes enforce versions and protect addresses referenced by order history. Added an initial idempotent `POST /orders` implementation for online channels, in-store sales, and new/existing customers. It validates store access, active variants, discounts and manual price permission; computes BDT totals, creates snapshots, marks online shortages as `pre_order`, and atomically deducts On-hand plus movements/cost snapshots for in-store delivered sales. Order list/detail/edit, confirmation/dispatch/status workflows, exchanges, returns, and courier/settlement integrations remain outstanding. Purchase-value summaries also remain outstanding. MariaDB transaction behavior is unverified.
- Added unit coverage for password/session and bootstrap primitives, origin checks, authorization guards, protected-route enforcement, list-query validation, bounded request bodies, standard envelopes, business/localisation settings, catalog and media APIs, inventory adjustment/stock routes, user/role/store/reset routes, and unexpected-error redaction. Database-backed route/service integration has not run because no test MariaDB is available.

### Phase 4 — Frontend (first vertical slice)

- Replaced the foundation landing screen with a responsive authenticated workspace shell, permission-filtered navigation, session checks and sign-out.
- Added sign-in and forced-password-change screens using the same-origin API client. The sign-in return path is restricted to local paths; public self-service recovery is not advertised while mail delivery is unavailable.
- Added operational overview, General Settings tabs for business profile/localisation/store management, users list/create/detail/edit/status/password-reset/sign-out actions, and role list/create/duplicate/edit/delete workflows. Forms call the implemented versioned/idempotent APIs; no fabricated business metrics are rendered.
- Added a permission-filtered Customer directory with server search/pagination, customer create/detail/edit/archive/restore flows, and address listing/addition wired to the same-origin APIs. Remaining Phase 4 screens still depend on implementation of the corresponding backend domains and API contracts.

## Architecture and decisions

- Frontend-to-backend traffic remains HTTP-only through `src/frontend/lib/api-client`; Prisma is server-only.
- Prisma 7 uses its MySQL connector with `@prisma/adapter-mariadb`, following the owner's MariaDB clarification.
- Node.js 24.23.0 is pinned in `.nvmrc`, matching the refreshed master prompt; `package.json` supports Node 24 and `@types/node` is on the Node 24 line.
- `decimal.js` is used for weighted-average-cost and exact money calculations.
- Do not modify `docs/master-prompt.md`, `docs/database.md`, `docs/ui.md`, or `docs/api.md`; record implementation decisions/deviations in `docs/additional-change.md`.

## Checks

- On Node 24.23.0: `npm run typecheck` passed; `npm run lint` passed; `npm test` passed (100 tests across 31 files).
- `npm run build` passed, including the auth/administration/catalog/settings/store API routes, including catalog products and variant reads. Purchase list/detail/create/receipt/cancel, customer lookup/create/edit/archive/restore/delete/address maintenance, the documented stock-hint route, the `/customers` directory page, and initial order creation compile in the production build.
- `npm audit` passed with 0 vulnerabilities; final `git diff --check` passed.
- Prisma WASM schema validation passed earlier; native CLI validation/migration generation could not run because the schema engine download failed at TLS connection setup.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 npm run test:e2e` — attempted against the existing dev server; the test could not launch because Playwright's Chromium executable is not installed. No E2E pass is claimed; recorded and continuing per the refreshed prompt.

## Remaining work and blockers

- Phase 2: generate/review migration when Prisma's native engine is available, test against disposable MariaDB, complete schema-to-guide review and database integration coverage; confirm Hostinger's actual database/runtime privileges and collation.
- Phase 3: verify auth/admin/catalog/settings/store routes and seed against MariaDB when available; configure secure delivery for public self-service account recovery; complete product variant-change apply/revalidation, external image preview, purchase editing, orders and remaining domains in API dependency order, preserving idempotency/version/activity requirements.
- Phase 4: implement the specified frontend workflows only after the backend services and API contracts exist.

## Next task

Continue the remaining backend domains and expand Phase 4 screens in the API contract's dependency order. The authenticated shell, sign-in/password change, general settings, and user/role administration screens now consume the implemented same-origin APIs. Public self-service password recovery awaits an email delivery provider; MariaDB integration remains pending.
