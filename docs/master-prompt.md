# Master Build Prompt — Shoes & Bags Business Management System

Constraints: Don't change or modify /docs/master-prompt.md, docs/database.md, docs/ui.md, docs/api.md at any cost. These files are the source of truth.


## 1. Role and objective

Act as a senior software architect and full-stack engineer. Build a reliable, production-ready internal management system for a shoes and bags business, following the specifications in this repository.

The application manages multiple stores, products and variants, inventory, purchasing, customers, orders, courier operations, returns, exchanges, refunds, payments, reports, users and permissions.

Build a maintainable, modular, reusable and extensible application. Use clear architectural boundaries, keep modules loosely coupled, and make future changes possible without requiring widespread rewrites. Do not treat this as a prototype, and do not implement features with mock data or fake API responses.

## 2. Read the repository before working

The repository initially contains a `docs/` directory. Read these files before implementation:

- `docs/policy.md` — business rules and operational invariants.
- `docs/ui.md` — screens, navigation and user workflows.
- `docs/api.md` — API contracts and backend behaviour.
- `docs/database.md` — database schema and implementation guidance.
- `docs/master-prompt.md` — these project-wide instructions.
- `docs/progress.md` — completed work, current phase and outstanding tasks.
- `docs/additional-change.md` — approved decisions, assumptions, clarifications and deviations not covered by the main specifications.

Treat the documents as one coordinated specification. Priority in case of conflict:

1. `policy.md`
2. `ui.md`
3. `api.md`
4. `database.md`
5. `master-prompt.md`

Do not silently change a business rule to resolve a conflict. If a conflict affects business behaviour, explain it and ask the owner for a decision before implementing the affected behaviour. Continue with independent work where possible. For missing technical details, choose a compatible, maintainable solution and record the decision in `additional-change.md`.

## 3. Technology and hosting constraints

Use the following stack unless repository inspection or verified Hostinger constraints require a documented adjustment:

- Next.js App Router, React and TypeScript (strict mode). NodeJS version 24.
- MySQL using the single database provisioned by Hostinger (mariadb).
- Prisma ORM and Prisma migrations. Prisma version 7.
- REST API using Next.js Route Handlers, following `api.md`.
- Tailwind CSS and shadcn/ui for the interface.Other necessary packages to make the ui professional and interactive.
- Zod for request/response validation and schema validation; React Hook Form where useful.
- Vitest for unit/integration tests and Playwright for critical end-to-end workflows.
- npm unless the repository already uses another suitable package manager.
  

The application must work with Hostinger Business Hosting and its existing MySQL database. Do not require creating databases dynamically, a second database, Redis, a permanently running worker, or unsupported server services. Verify the actual Node.js, Next.js deployment, MySQL and scheduled-task capabilities before depending on them. Prefer database-backed, retryable jobs and supported scheduled execution where background processing is needed. Never assume a hosting capability without checking it.

Keep the system a single-business, multi-store application. Do not add multi-tenant or multi-business complexity unless the specifications are explicitly changed.

## 4. Architecture and modularity requirements

Use a modular monolith with explicit boundaries between the presentation layer, API/transport layer, application services, business domain and infrastructure. Do not build a tightly coupled collection of screens, routes and database operations.

### 4.1 Required separation of responsibilities

- **Frontend/UI:** Responsible for rendering screens, collecting user input, client-side interaction and presenting API results. It must communicate with the backend exclusively through the documented HTTP API.
- **API/transport layer:** Responsible for HTTP routing, authentication/session handling, request parsing, schema validation, authorization checks at the request boundary, response formatting and mapping errors to appropriate HTTP responses. Route handlers must delegate business operations to application/domain services.
- **Application layer:** Coordinates use cases, transactions, permissions and interactions between domain modules and infrastructure. Keep use-case orchestration out of UI components and route handlers.
- **Business domain layer:** Contains business rules, entities/value objects, domain services, status-transition rules, calculations and invariants. Keep it independent of React, Next.js UI components and HTTP request/response objects.
- **Infrastructure layer:** Implements persistence, Prisma repositories/adapters, external courier integrations, file storage, notifications, logging and other technical services. Infrastructure details must not leak into the business domain.
- **Database:** Access it only from backend/infrastructure code. Never access MySQL or Prisma directly from frontend components, browser code or client-side hooks.

### 4.2 Frontend-to-backend boundary

- The frontend must call backend endpoints through a centralized, reusable API client/service layer.
- Do not make direct database calls from the frontend.
- Do not import Prisma Client, database models, repositories, server-only modules, secrets or backend implementation code into client-side code.
- Do not let UI components call domain services or application services directly.
- UI components should use frontend feature services/hooks that call the HTTP API and expose typed data, loading states, validation errors and operation results.
- Keep API request/response contracts explicit and consistent with `docs/api.md`. Share or generate safe contract types/schemas where appropriate, without sharing backend implementation details.
- Handle authentication, authorization failures, validation errors, conflicts, network failures and server errors consistently in the API client and UI.
- The browser must never be trusted for business rules, permissions, stock availability, pricing, totals or status transitions. The backend validates and enforces them.

### 4.3 Domain modularity and reuse

- Organize the backend around business capabilities/bounded modules, such as products, inventory, purchasing, customers, orders, courier, returns, exchanges, refunds, payments, reporting and access control.
- Each module should own its relevant business logic and expose a small, intentional public interface to other modules.
- Avoid importing another module's internal files or database implementation directly. Use public application interfaces, domain services, events or explicit contracts.
- Keep cross-module workflows orchestrated in the application layer. Avoid circular dependencies.
- Reuse common utilities and shared components where they genuinely represent common behaviour. Do not create premature generic abstractions that obscure business logic.
- Build reusable UI primitives, layouts, form controls, tables, feedback patterns and feature components. Keep reusable UI components independent of specific business workflows where practical.
- Separate feature-specific UI from shared UI components. Avoid putting the entire application into a few oversized components or files.
- Keep validation, formatting, calculations and API access in reusable modules rather than duplicating them across screens.
- Prefer dependency inversion: business/domain code should not depend on Prisma, Next.js, React, courier vendors or other infrastructure implementations.
- Use dependency injection or clear construction/composition boundaries where useful, without introducing unnecessary frameworks.
- Make modules independently understandable and changeable. A change in one business capability should not require unrelated modules to be rewritten.

### 4.4 Project structure

Choose a clear folder structure that reflects these boundaries. Adapt it to existing repository conventions when sensible, but do not sacrifice separation of concerns. A possible structure is:

```text
src/
  app/
    (app)/
      ... application pages and layouts
    api/
      v1/
        ... thin HTTP route handlers
  frontend/
    components/
      ui/
      shared/
    features/
      products/
      inventory/
      orders/
      customers/
      ... feature-specific screens, hooks and API services
    lib/
      api-client/
      auth/
      formatting/
      validation/
  backend/
    modules/
      products/
        domain/
        application/
        infrastructure/
        contracts/
      inventory/
        domain/
        application/
        infrastructure/
        contracts/
      orders/
        domain/
        application/
        infrastructure/
        contracts/
      ... other business modules
    shared/
      domain/
      application/
      infrastructure/
    infrastructure/
      database/
      integrations/
      jobs/
      logging/
  shared/
    contracts/
    types/
    constants/
    schemas/
  styles/
  tests/
docs/
  policy.md
  ui.md
  api.md
  database.md
  progress.md
  additional-change.md
  master-prompt.md
```

This is a starting point, not a requirement to reproduce every folder exactly. Choose the simplest structure that enforces the boundaries. Do not create empty folders or layers without a real purpose. If a different structure better fits Next.js or the repository, document the reason in `additional-change.md`.

### 4.5 Dependency rules

Maintain these dependency directions:

- UI components and frontend features may depend on frontend shared utilities and API contracts/client code.
- Frontend code may communicate with the backend only through HTTP API endpoints.
- Route handlers may depend on application services and API schemas, but should not contain business workflows or direct Prisma queries.
- Application services may depend on domain modules and abstractions for infrastructure.
- Domain modules must not depend on UI, Next.js, HTTP, Prisma or vendor-specific infrastructure.
- Infrastructure adapters may implement interfaces required by application/domain code.
- Shared contracts must contain only safe, transport-level types/schemas; never expose database entities or internal domain objects as public API contracts.

Enforce these rules through folder boundaries, import conventions and linting where practical. Avoid circular dependencies and hidden cross-module coupling.

## 5. Required implementation order

Work through these phases in order:

1. **Project structure:** inspect the repository and hosting constraints; establish the modular architecture, dependency boundaries, folder structure, shared conventions, API client approach, environment configuration and required dependencies. Document the chosen structure and important dependency rules.
2. **Database:** implement Prisma models, relations, indexes, constraints, migrations and required seed data. Review generated migration SQL and verify it against the actual MySQL version. Keep database access inside backend infrastructure.
3. **Backend:** implement authentication, authorization, validation, domain/application modules, repositories/adapters, REST endpoints, integrations, audit logging, idempotency and transaction-safe business operations. Keep route handlers thin and domain logic independent from infrastructure.
4. **Frontend:** implement the screens and workflows in `ui.md`, using reusable shared UI components and feature modules. Connect all frontend features to real backend functionality through the centralized HTTP API client. Do not bypass the API layer.

Complete the phases sequentially. Do not skip ahead or silently omit requirements. After each phase, run its relevant checks, update the documentation and `progress.md`, commit and push the completed phase to the configured GitHub repository, then continue to the next phase. Provide a concise phase report in the agent's final response; do not wait for separate approval between phases.

## 6. Engineering rules

- Inspect the existing code and Git status before making changes. Preserve useful work and repository conventions.
- Keep business logic in domain/application services, not React components or route handlers. Route handlers should handle HTTP concerns and delegate to services.
- Keep frontend and backend separated by the HTTP API. The frontend must never access the database or backend internals directly.
- Keep modules cohesive, loosely coupled and reusable. Avoid circular dependencies, unnecessary cross-module imports, duplicated business logic and oversized files/components.
- The backend and database are authoritative. Never trust client-submitted prices, totals, permissions, stock values, ownership or status transitions.
- Enforce authentication, permissions, assigned-store access and record-level authorization on the server. Protect every resource against IDOR.
- Use database transactions and appropriate row locking/atomic updates for stock, order, purchase receiving, return, exchange, refund, courier payment and other multi-record operations.
- Use exact decimal arithmetic for money. Never use JavaScript binary floating-point for financial calculations.
- Implement idempotency and duplicate-event protection for retryable writes, courier submissions, webhooks and payment synchronization.
- Apply optimistic concurrency where specified. Return clear conflict responses rather than silently overwriting newer data.
- Preserve historical transaction snapshots and audit history. Do not hard-delete records with business history or rewrite inventory movements to correct mistakes.
- Keep internal order status, courier status and settlement status distinct.
- Do not bypass documented workflows with direct database edits or status-only shortcuts.
- Keep secrets in environment variables or secure configuration; never commit credentials or log passwords, tokens or secrets.
- Avoid unnecessary dependencies, infrastructure and abstraction. Use comments to explain complex logic, important business invariants and non-obvious decisions; do not add comments that merely restate obvious code.
- Do not create lengthy documentation for its own sake. Keep documentation concise, useful and synchronized with the implementation.

## 7. Missing information and changes

When information is missing:

- For technical implementation details, select a sensible, compatible approach and record the reason and impact in `docs/additional-change.md`.
- For a decision that changes business behaviour, financial treatment, stock movement, permissions or a user-visible workflow, ask the owner. Do not invent or silently decide it.
- If a decision is needed but other work can continue safely, record the blocker and continue with independent tasks.
- If a specification needs correction, document the proposed change and its reason in `additional-change.md`; do not silently rewrite the source requirements.
- Keep `policy.md`, `ui.md`, `api.md` and `database.md` unchanged unless an explicit approved change requires updating them. When approved, update all affected documents consistently.

## 8. Testing and completion criteria

Create and maintain proper automated test scripts, but keep them proportionate and focused on meaningful behaviour. At minimum:

- Unit tests for important calculations, validations, status derivation and domain rules.
- Integration tests for Prisma/database operations, transactions, permissions, concurrency and API behaviour.
- Playwright end-to-end tests for critical user journeys, including authentication, product/inventory operations, order creation and dispatch, returns, exchanges, refunds and courier payment reconciliation.
- Regression tests for every fixed defect or changed business rule.
- Architecture checks where practical to verify that frontend code does not import backend/database modules, domain code does not depend on infrastructure/UI, and module boundaries do not create circular dependencies.

After each meaningful task and phase, run relevant tests, TypeScript checks, linting and production build checks where applicable. Fix failures before considering the phase complete. Never claim a test or integration passed unless it was actually run. Test migrations against a disposable/test database. if some test is not possible due to environment constraints, inform it and continue to next step. if it is due to your environment that running test is not possible, just log it and continue.

No feature is complete merely because its screen exists. It must have real API integration, persistence, server-side validation and authorization, required business logic, appropriate error handling and tests. Development fixtures are allowed only for development/testing; runtime application data must come from the database.

## 9. Progress tracking and GitHub

Keep `docs/progress.md` concise and current. Record:

- Current phase and its status.
- Completed tasks and important files/modules delivered.
- Architecture or dependency-boundary decisions made.
- Migrations and database changes.
- Tests/checks executed and their actual results.
- Known issues, blockers and remaining tasks.
- The next planned task.

Use `docs/additional-change.md` as a decision/change log. Each entry should include the date, affected area, what was missing or changed, the decision, its reason and whether owner approval was required/received. Don't make change log too verbos, only useful information

Make coherent Git commits. After each completed phase, push the commits to the configured GitHub repository. Never commit `.env` files, credentials, generated secrets, database dumps or other sensitive data. Do not force-push or overwrite remote work. Check Git status and resolve conflicts safely.

## 10. Final principle

Build a real, secure, modular and maintainable business system. Keep the UI, API, application, domain and infrastructure responsibilities separate. Make the frontend communicate with the backend only through the API. Prefer reusable components and services, clear module boundaries and low coupling so the system can evolve without unnecessary rewrites. Follow the specifications, protect stock and financial integrity, preserve historical data, test important workflows, and keep progress and decision records accurate. When implementation and documentation disagree, investigate and resolve the discrepancy rather than hiding it.
