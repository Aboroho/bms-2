# Shoes & Bags Business Management System

A single-business, multi-store operations system. The repository currently contains the project specifications and the initial Next.js 16 App Router foundation; feature workflows and persistence have not yet been implemented.

## Architecture

- `src/app/` — Next.js App Router pages and thin route adapters only.
- `src/frontend/` — browser-safe UI features, shared components and the centralized HTTP API client.
- `src/backend/modules/<capability>/` — future business capabilities, each separated into `domain/`, `application/`, `infrastructure/` and transport `contracts/` where those layers have a real role.
- `src/backend/shared/` — server-only configuration and technical utilities.
- `src/shared/contracts/` — safe transport-level types only; never database or domain entities.
- `tests/` — Vitest unit/integration tests and Playwright end-to-end tests.

Dependency direction: UI features call the HTTP API through `src/frontend/lib/api-client`; route handlers delegate to application services; application services depend on domain rules and infrastructure abstractions; domain code must not import React, Next.js, HTTP or Prisma. Prisma is not installed until the database phase.

## Local development

Requires Node.js and npm. Run:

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

No credentials or environment-specific values belong in Git. `DATABASE_URL` is parsed server-side when configured; database access is not implemented yet. Before database or deployment work, verify the actual Hostinger Node.js, Next.js, MySQL version and scheduled-task capabilities. That verification and the missing database design document are tracked in `docs/progress.md` and `docs/additional-change.md`.
