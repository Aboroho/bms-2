# Shoes & Bags Business Management System

A single-business, multi-store operations system. The repository contains the project specifications, a Next.js 16 App Router foundation, and initial persisted authentication endpoints; broader business workflows and database migration verification are still in progress.

## Architecture

- `src/app/` — Next.js App Router pages and thin route adapters only.
- `src/frontend/` — browser-safe UI features, shared components and the centralized HTTP API client.
- `src/backend/modules/<capability>/` — future business capabilities, each separated into `domain/`, `application/`, `infrastructure/` and transport `contracts/` where those layers have a real role.
- `src/backend/shared/` — server-only configuration and technical utilities.
- `src/shared/contracts/` — safe transport-level types only; never database or domain entities.
- `tests/` — Vitest unit/integration tests and Playwright end-to-end tests.

Dependency direction: UI features call the HTTP API through `src/frontend/lib/api-client`; route handlers delegate to application services; application services depend on domain rules and infrastructure abstractions; domain code must not import React, Next.js, HTTP or Prisma. Prisma models are in `prisma/schema.prisma`; future persistence access belongs only in server-side infrastructure. Financial rules use exact Decimal arithmetic.

The initial schema draft covers 61 models across configuration/access control, catalog, inventory, purchasing, customers, orders, courier events, returns, exchanges, refunds, courier payments, audit and settings. Database migrations and live database operations are not yet verified against an available MariaDB server.

## Local development

The configured runtime is Node.js 24.23.0, matching the project master prompt. Run:

```sh
npm install
npm run db:generate
npm run dev
```

Useful checks:

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

The `dev` and `start` commands bind to `0.0.0.0` for preview/deployment environments. Browser API requests must use same-origin `/api/v1/...` paths, not localhost URLs.

## Configuration and deployment status

No credentials or environment-specific values belong in Git. `DATABASE_URL` is parsed server-side when configured; `.env.example` contains only commented setup-variable names. After a migration has been generated, reviewed and validated against a disposable MariaDB database, `npm run db:setup` applies migrations and runs the idempotent initial seed. First setup requires explicit `BUSINESS_NAME` and `BOOTSTRAP_ADMIN_*` environment values; there are no fallback credentials. Before deployment, verify Hostinger's actual Node.js/Next.js, MariaDB version, collation and scheduled-task capabilities.
