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
