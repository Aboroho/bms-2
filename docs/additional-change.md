# Additional Decisions and Blockers

## 2026-12-08 — Project foundation

- **Affected area:** Project structure, frontend/backend boundaries, development tooling.
- **Missing or changed:** The repository contains no application code and no `docs/database.md`, despite the master prompt and API/UI documents referring to it. The API/UI documents refer to the UI specification as `uiflow.md`; the checked-in file is `docs/ui.md`. Hostinger deployment capabilities have not been verified from this environment.
- **Decision:** Start with a modular Next.js App Router monolith, strict TypeScript, Tailwind CSS, Zod, React Hook Form, a same-origin `/api/v1` browser API client, Vitest and Playwright. Keep Prisma and database models out of the foundation until the database phase. Track database and hosting verification as phase-two prerequisites. Use `docs/ui.md` as the existing UI specification without renaming or editing source requirements.
- **Reason:** This follows the master prompt's preferred stack and dependency boundaries while avoiding invented database schema or unsupported hosting assumptions.
- **Owner approval:** Not required for technical structure; no business behaviour changed. Hosting/database choices remain unverified and must be confirmed before relying on them.

## 2026-12-08 — Database phase started

- **Affected area:** Database specification, Prisma schema, money domain utility.
- **Missing or changed:** The database guide was published on `main` at `aff585d` and copied into this branch. The guide prefers MySQL 8.0 but requires confirming Hostinger's actual MySQL version. This environment has no local MySQL/MariaDB server, and Prisma's native schema engine download host is not reachable here.
- **Decision:** Use Prisma ORM 7.10.1 with the MariaDB driver adapter for MySQL, and model the specified relational schema using unsigned internal IDs, opaque 26-character public IDs, `DECIMAL` money, UTC `DATETIME(3)`, and InnoDB-compatible relations. A 61-model schema draft now covers the guide's business entities. Validate the schema with Prisma's WASM validator available from npm, but do not generate/deploy migrations or claim database acceptance until the native migration engine and a disposable MySQL 8-compatible test database are available.
- **Reason:** Prisma 7 requires Node.js `^20.19`, `^22.12`, or `>=24` (current local Node is 22.22.3) and a driver adapter for MySQL. This avoids introducing a legacy Prisma setup while keeping the database target explicit. Financial weighted-average cost uses `decimal.js`. `package.json` also pins the compatible Effect 3 dependency at `^3.22.6` to remediate the Prisma CLI's transitive security advisory; `npm audit` reports zero vulnerabilities.
- **Owner approval:** Not required for the technical schema mapping; no business rule was intentionally changed. Hostinger runtime/MySQL version, database privileges, collation and scheduled-task capabilities are still unverified. One technical difference from the source guide is the use of the Prisma 7 `prisma-client` generator output under `src/generated/prisma`.
