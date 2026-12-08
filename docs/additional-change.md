# Approved technical decisions and blockers

## 2026-12-08 — Initial architecture and runtime setup
- **Area:** Application/deployment foundation.
- **Decision:** Use a modular Next.js App Router monolith, Prisma 7 with its MariaDB driver adapter, one existing MySQL-compatible database, server-side cookie sessions, and a shared browser HTTP client. Keep generated Prisma code and secrets out of Git.
- **Reason/impact:** The checkout contained specification documents only. The local environment exposes Node 22.22.3 (the project target is Node 24) and no Hostinger/database credentials or database service. Hostinger runtime, MariaDB version, privileges, scheduled-task support and deployment mode could not be independently verified from this sandbox; no unsupported service is assumed.
- **Approval:** Technical choice; owner approval not required. Revisit hosting-specific deployment settings after verification.

## 2026-12-08 — Dependency, migration and verification limits
- **Area:** Package installation and database delivery.
- **Decision:** Keep npm and pin the tested Prisma 7 and Vitest versions. Set npm's `legacy-peer-deps` option because this sandbox's npm 10 resolver crashed on the current Vitest peer graph; lint, unit tests and dependency audit were checked with the resulting install.
- **Reason/impact:** The environment permits registry access but blocks Prisma's engine-download host. Prisma CLI validation/client generation and a database-backed migration test therefore could not run. The initial SQL migration is included alongside the Prisma schema, but must be validated against the Prisma-generated diff and a disposable MariaDB/MySQL instance before production deployment.
- **Approval:** Technical workaround; owner approval not required. This is an explicit deployment verification blocker, not a claim of migration validation.

## 2026-12-08 — Offline Prisma schema validation fallback
- **Area:** Database verification.
- **Decision:** Use the Prisma Schema WASM package from npm as a temporary syntax/relation validator when the official CLI's engine download is unreachable; correct issues it finds, but keep CLI generation and migration validation blocked until the engine is available.
- **Reason/impact:** It found invalid enum formatting and a missing opposite relation, which were fixed. This does not generate a client or prove migration compatibility.
- **Approval:** Technical verification workaround; no owner approval required.

## 2026-12-08 — Default return reason catalogue
- **Area:** Return workflows/settings.
- **Decision:** Seed `wrong_size`, `wrong_item`, `quality_issue`, `courier_return` and `other` as editable return reasons; store the code on return history and require a note for `other`.
- **Reason/impact:** The specifications require editable default reason catalogues and use `wrong_size`/`courier_return` as examples but do not enumerate the complete initial list. This starter list is configurable; owner review is pending before production.
- **Approval:** Defaults are an implementation assumption; owner review pending.

## 2026-12-08 — Default refund catalogues
- **Area:** Refund methods and reasons.
- **Decision:** Seed editable refund methods (`cash`, `bkash`, `nagad`, `bank_transfer`, `other`) and reasons (`returned_item`, `price_adjustment`, `exchange_settlement`, `other`).
- **Reason/impact:** These match the initial UI examples in the specification; codes remain in refund history while labels can be managed from settings. Owner approval of the initial catalogue is pending.
- **Approval:** Defaults are an implementation assumption; owner review pending.

## 2026-12-08 — Order discount allocation
- **Area:** Order financial snapshots.
- **Decision:** Allocate an order-level discount proportionally across line net amounts using integer cents and largest-remainder rounding, with stable line order breaking ties, so saved line totals sum exactly to the order total.
- **Reason/impact:** The specifications require persisted after-discount line amounts and exact totals but do not define the allocation algorithm. This deterministic method avoids floating-point drift; owner review is required before production financial reporting.
- **Approval:** Implementation interpretation; owner review pending.

## 2026-12-08 — Purchase receiving cost visibility
- **Area:** Purchase receiving authorization.
- **Decision:** Require both `purchases.receive` and `costs.view` to post a receipt because actual unit cost is mandatory, mutable cost data and the UI must display it for review. Responses continue to redact all cost values for users without `costs.view`.
- **Reason/impact:** The permission matrix separates stock receiving from cost visibility but the receiving workflow requires a staff-entered actual cost. This avoids silently using a planned cost as a false actual cost. Assign both permissions to trusted receivers.
- **Approval:** Permission-composition assumption, not a change to cost calculation. Owner approval required before production role rollout.
