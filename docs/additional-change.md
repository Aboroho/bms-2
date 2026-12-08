# Additional Decisions and Blockers

## 2026-12-08 — Project foundation

- **Affected area:** Project structure, frontend/backend boundaries, development tooling.
- **Missing or changed:** The repository contains no application code and no `docs/database.md`, despite the master prompt and API/UI documents referring to it. The API/UI documents refer to the UI specification as `uiflow.md`; the checked-in file is `docs/ui.md`. Hostinger deployment capabilities have not been verified from this environment.
- **Decision:** Start with a modular Next.js App Router monolith, strict TypeScript, Tailwind CSS, Zod, React Hook Form, a same-origin `/api/v1` browser API client, Vitest and Playwright. Keep Prisma and database models out of the foundation until the database phase. Track database and hosting verification as phase-two prerequisites. Use `docs/ui.md` as the existing UI specification without renaming or editing source requirements.
- **Reason:** This follows the master prompt's preferred stack and dependency boundaries while avoiding invented database schema or unsupported hosting assumptions.
- **Owner approval:** Not required for technical structure; no business behaviour changed. Hosting/database choices remain unverified and must be confirmed before relying on them.
