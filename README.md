# Shoes & Bags Business Management System

A single-business, multi-store operations system. The repository currently contains the project specifications and the initial Next.js 16 App Router foundation; feature workflows and persistence have not yet been implemented.

## Architecture

- `src/app/` — Next.js App Router pages and thin route adapters only.
- `src/frontend/` — browser-safe UI features, shared components and the centralized HTTP API client.
- `src/backend/modules/<capability>/` — future business capabilities, each separated into `domain/`, `application/`, `infrastructure/` and transport `contracts/` where those layers have a real role.
- `src/backend/shared/` — server-only configuration and technical utilities.
- `src/shared/contracts/` — safe transport-level types only; never database or domain entities.
- `tests/` — Vitest unit/integration tests and Playwright end-to-end tests.

Dependency direction: UI features call the HTTP API through `src/frontend/lib/api-client`; route handlers delegate to application services; application services depend on domain rules and infrastructure abstractions; domain code must not import React, Next.js, HTTP or Prisma. Prisma models are in `prisma/schema.prisma`; future persistence access belongs only in server-side infrastructure. Financial rules use exact Decimal arithmetic.

The initial schema draft covers 61 models across configuration/access control, catalog, inventory, purchasing, customers, orders, courier events, returns, exchanges, refunds, courier payments, audit and settings. Database migrations and live database operations are not yet verified against an available MySQL server.

## Local development

Requires Node.js `^20.19.0`, `^22.12.0`, or `>=24.0.0` and npm (Prisma 7 requirement). Run:

```sh
npm install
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

No credentials or environment-specific values belong in Git. `DATABASE_URL` is parsed server-side when configured; `.env.example` contains no secret values. Before deploying or applying migrations, verify Hostinger's actual Node.js/Next.js, MySQL version, collation and scheduled-task capabilities. Track that verification in `docs/progress.md` and `docs/additional-change.md`.
