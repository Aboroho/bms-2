# Sole & Carry Business Management

Internal multi-store operations app for shoes and bags. The repository follows the business rules and workflows in `docs/policy.md`, `docs/ui.md`, `docs/api.md` and `docs/database.md`.

## Requirements

- Node.js 24.x and npm
- The existing application MySQL/MariaDB database (InnoDB, utf8mb4); this app does not create a database

Hostinger's actual Node, database-server version, deployment mode, privileges and scheduled-task support still need verification by the deployment owner. Do not enable production migrations until the initial migration has been checked against the actual database version and a staging/disposable database.

## Local setup

1. `npm ci`
2. Copy `.env.example` to `.env` and set `DATABASE_URL` to the already-provisioned database and `APP_ORIGIN` to the browser origin.
3. `npm run db:generate`
4. `npm run db:migrate`
5. Set `BOOTSTRAP_ADMIN_USERNAME` and a strong `BOOTSTRAP_ADMIN_PASSWORD` (at least 12 characters) only for the initial seed, then run `npm run db:seed`. Remove those bootstrap values after the first administrator is created.
6. `npm run dev`

Use `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` for checks. Never commit `.env` or database credentials.

## Architecture

- `src/app` contains thin Next.js pages and API route handlers.
- `src/frontend` owns reusable browser API access and UI components. Browser code talks to `/api/v1` only.
- `src/backend/modules` contains capability/domain logic; `src/backend/infrastructure` owns Prisma and the MariaDB adapter.
- `prisma/schema.prisma`, `prisma/migrations` and `prisma/seed.ts` contain the database model, initial migration and non-production-fixture setup.

The initial release currently connects sign-in, overview, product list/create and inventory read/adjustment flows. Other modules and acceptance journeys are tracked in `docs/progress.md`; this is not yet a complete production system.
