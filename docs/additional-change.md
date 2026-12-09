# Additional Decisions and Blockers

## 2026-12-08 — Project foundation

- **Affected area:** Project structure, frontend/backend boundaries, development tooling.
- **Missing or changed:** The repository initially had no application code or `docs/database.md`; the API/UI documents used an inconsistent UI spec filename. Hostinger deployment capabilities were unverified.
- **Decision:** Start with a modular Next.js App Router monolith, strict TypeScript, Tailwind CSS, Zod, React Hook Form, a same-origin `/api/v1` browser API client, Vitest and Playwright. Keep Prisma and database models out of the foundation until the database phase. Use the checked-in `docs/ui.md` without renaming or editing source specifications.
- **Reason:** Follow the master prompt's preferred stack and dependency boundaries while avoiding invented database schema or unsupported hosting assumptions.
- **Owner approval:** Not required for technical structure; no business behaviour changed.

## 2026-12-08 — Database phase started

- **Affected area:** Database specification, Prisma schema, money domain utility.
- **Missing or changed:** The database guide was published on `main` at `aff585d` and copied into this branch. Owner later clarified Hostinger uses MariaDB; its provisioned release remains unconfirmed. This environment has no MariaDB server, and Prisma's native schema engine download host is unreachable here.
- **Decision:** Use Prisma ORM 7.10.1 with `@prisma/adapter-mariadb` and Prisma's MySQL connector. Model the specified relational schema using unsigned internal IDs, opaque 26-character public IDs, `DECIMAL` money, UTC `DATETIME(3)`, and InnoDB-compatible relations. The 61-model schema draft passed Prisma WASM structural validation. No migration has been generated/deployed or accepted pending native migration engine availability and disposable MariaDB validation.
- **Reason:** Prisma 7 uses the selected adapter for MariaDB/MySQL. Weighted-average cost uses `decimal.js`; `effect` is pinned at `^3.22.6` to address the Prisma CLI's transitive security advisory.
- **Owner approval:** No business rule changed. Hostinger runtime/MariaDB version, privileges, collation and scheduled-task capabilities remain unverified. Prisma 7's `prisma-client` output is under `src/generated/prisma`.

## 2026-12-08 — Hosting platform clarification

- **Affected area:** Database platform and supported Node.js target.
- **Missing or changed:** Owner confirmed Hostinger provisions MariaDB and authorized current stable compatible choices. The previous implementation edited `docs/database.md` and selected Node.js 26.14.0.
- **Decision:** Owner confirmation still governs the implementation's MariaDB adapter. On refresh of the project master prompt from `origin/main` commit `2072181`, the prompt explicitly requires Node.js 24 and forbids modifying `docs/master-prompt.md`, `docs/database.md`, `docs/ui.md`, and `docs/api.md`; those source documents are preserved. Set `.nvmrc` to Node.js 24.23.0, support Node 24 only, and use Node 24 type definitions. MariaDB 13.1.2 remains an untested development compatibility target, not a claim about Hostinger's provisioned release.
- **Reason:** Follow the refreshed source-of-truth constraints and the owner's explicit MariaDB clarification without rewriting protected specifications.
- **Owner approval:** MariaDB and current stable technical choices were explicitly approved; Node 24 follows the refreshed master prompt. No business rule changed.

## 2026-12-08 — Continue after environment-blocked validation

- **Affected area:** Phase sequencing and verification workflow.
- **Missing or changed:** The refreshed master prompt says environment-blocked tests should be recorded and work should continue, rather than stopping at the blocker.
- **Decision:** Keep Phase 2's native Prisma migration and MariaDB verification outstanding in `docs/progress.md`, and proceed with independent Phase 3 backend foundation tasks. Do not claim those blocked checks passed.
- **Reason:** Apply the updated instruction while preserving honest verification status and the existing module/API order.
- **Owner approval:** The latest master prompt is the source of the instruction; no business behaviour changed.

## 2026-12-08 — Authentication foundation

- **Affected area:** Login, sessions, API error handling and database access boundary.
- **Missing or changed:** The API contract requires secure same-origin session cookies and server-side session revocation; no backend routes or infrastructure existed.
- **Decision:** Add server-only Prisma/MariaDB client construction, standardized request-ID/error envelopes, login/me/logout routes, scrypt password verification, random 256-bit session tokens stored only as SHA-256 digests, an eight-hour session lifetime, HttpOnly/SameSite=Lax cookies, same-origin checks for auth writes, server-side permission/store-scope guards, and protected role/permission/user listing endpoints. Add an idempotent initial seed with an Administrator account only when deployment supplies explicit environment credentials; no defaults are used. Keep rate limiting, invitation email delivery, detailed security audit records, password-reset recovery, role duplicate/delete and user edit/status flows, and MariaDB-backed integration validation outstanding. Role create/update and user create now use idempotency records; update uses optimistic version checking. User creation uses the API's temporary-password option and forces a password change through the `mustChangePassword` schema field.
- **Reason:** Establish a real database-backed authentication boundary without exposing credentials, trusting client-supplied identities, or adding an unsupported service. Session duration and cookie attributes are technical defaults pending deployment verification.
- **Owner approval:** Not required for the technical foundation; no business rules changed. Integration cannot be claimed until a disposable MariaDB target is available.

## 2026-12-08 — Localisation settings and store lifecycle

- **Affected area:** `GET/PATCH /settings/localisation`, store detail/update/activation/deactivation APIs.
- **Missing or changed:** Source specifications require selectable date/number formats and fixed BDT/Asia-Dhaka values, but do not enumerate format choices. Store lifecycle routes require preventing a zero-active-store state.
- **Decision:** Provide a bounded date-format set (including the source default) and Intl locale choices `en-BD`, `en-IN`, and `de-DE`; persist the selected number locale in the existing `BusinessSettings.settingsJson` without changing the Prisma schema. Keep currency and timezone non-editable. Store mutations use version checks, idempotency, audit records, and row locking around the last-active-store check.
- **Reason:** Implement the stated configuration workflows without accepting arbitrary formatter input or modifying protected specifications. The choices are an implementation detail and can be revised if the product owner specifies a different supported set.
- **Owner approval:** No business rule changed; format option selection remains an implementation default pending product-specific preference.

## 2026-12-08 — Phase 4 administration/settings vertical slice

- **Affected area:** Sign-in, authenticated workspace shell, general settings, user administration and role administration screens.
- **Missing or changed:** Backend foundation APIs exist for auth, settings, users, roles, and stores, but there was no functional frontend and the root route was only a foundation placeholder.
- **Decision:** Replace the placeholder with an authenticated overview and responsive permission-filtered workspace navigation; add sign-in and forced-password-change pages and screens for business/localisation/store settings, users, and roles. Screens use the same-origin API client and do not fabricate unavailable business metrics. Do not advertise public self-service password recovery until a delivery provider is configured.
- **Reason:** Complete a coherent UI vertical slice using only existing backend contracts while maintaining the front-end/backend boundary and avoiding sample data.
- **Owner approval:** No business rules changed; remaining frontend domains are still pending their backend APIs.

## 2026-12-08 — Catalog product read/create API foundation

- **Affected area:** `GET/POST /catalog/products`, `GET /catalog/products/{productId}`, and `GET /catalog/variants/{variantId}`.
- **Missing or changed:** The catalog API contract specifies product/variant workflows, but no product API service or routes existed.
- **Decision:** Add protected list, create, and detail endpoints for products, plus variant detail reads. Product creation validates active classification references, creates the configured Cartesian variant combinations (up to 500), validates SKUs and money/discount rules, checks media references, records audit activity, and supports idempotent replay. Product and variant responses omit Purchase Cost and Average Cost unless the caller has `costs.view`. Add versioned, audited, idempotent product field PATCH for identity, pricing, category/brand, SEO, and image references. Added authenticated local-media upload, metadata/content reads, and unreferenced-media deletion with JPG/PNG/WebP magic-byte checks, a 5 MB cap, and a configurable persistent `MEDIA_STORAGE_DIR` (defaults to ignored `.data/media`). External URL validation rejects non-HTTP(S), credentials, localhost and reserved/private IP literals; it does not fetch URLs or guarantee image content. Attribute/value combinations now support read-only preview plus final PATCH application with the same proposed combinations and version revalidated transactionally; removed variants with history are deactivated and unused variants are deleted. External URL preview remains pending; stock hints are implemented. Versioned, audited, idempotent product activate/deactivate/archive/restore actions and guarded deletion are implemented. Versioned, audited, idempotent `PATCH /catalog/variants/{variantId}` supports SKU, price overrides, status, threshold, and an existing media association; cost writes require `costs.view`.
- **Reason:** Start product implementation after its brand/category/attribute dependencies are available while avoiding unauthorized cost exposure and fabricated inventory data.
- **Owner approval:** No business rules changed. Product mutation and media scope remains incomplete; database-backed verification is still pending.

## 2026-12-08 — Catalog classification API foundation

- **Affected area:** Attribute, attribute-value, brand, and category list/create/update/delete APIs.
- **Missing or changed:** Catalog settings routes were specified but no server-side implementation existed.
- **Decision:** Add protected, audited, idempotent CRUD for attributes/values, brands, and category trees. Enforce optimistic versions, unique generated codes/slugs and per-attribute SKU/value constraints, parent-cycle prevention, color-only swatches, and deletion guards when catalog records are referenced. Preserve product-used records by requiring deactivation rather than deletion.
- **Reason:** Establish classification data required by products and downstream inventory workflows without allowing historical references to be invalidated.
- **Owner approval:** No business rules changed; product/variant/media workflows remain pending.

## 2026-12-08 — Inventory adjustment and ledger foundation

- **Affected area:** `POST /inventory/adjustments`, `GET /inventory/variants/{variantId}`, and `GET /inventory/variants/{variantId}/movements`.
- **Missing or changed:** Inventory APIs were specified, but no balance, movement, or adjustment services existed.
- **Decision:** Add authenticated inventory list/summary/valuation, per-variant bucket reads, paginated movement history, adjustment list/detail, and single-variant adjustment posting. The adjustment transaction version-checks a balance, creates/advances a document sequence, writes the adjustment/line/movement/activity/idempotency records atomically, never touches Average Cost, and rejects negative Available unless an Administrator with `inventory.override` supplies a reason. Damaged stock is decrease-only with `write_off_damaged`. Cross-store reads use the explicit inventory read permission; writes enforce assigned-store access.
- **Reason:** Establish ledger-first inventory primitives without allowing direct balance edits or silently changing cost valuation.
- **Owner approval:** No business rules changed; MariaDB concurrency behavior still requires database-backed verification. Transfers, purchasing, receiving, and order integrations remain pending.

## 2026-12-08 — Inter-store transfer lifecycle

- **Affected area:** `GET/POST /transfers`, `GET/PATCH /transfers/{transferId}`, and confirm/receive/cancel actions.
- **Missing or changed:** Transfer APIs were specified but absent. The data model stores a transfer's planned/sent line quantity in `TransferLine.quantitySent` and has no separate draft quantity field.
- **Decision:** Use `quantitySent` for the Draft line's planned quantity until confirmation; on confirmation revalidate every source Available balance before mutating any row, snapshot Average Cost, deduct On-hand, and place the same units in source-store In Transit. Full receipt clears that In Transit amount and increments destination On-hand. Draft edits replace draft lines; cancel is Draft-only and stock-neutral. All writes are versioned/idempotent, audited, and update append-only movements in the same database transaction. Transfer APIs do not return unit cost snapshots.
- **Reason:** Implement transfer lifecycle against the existing schema while preserving atomic stock accounting and cost confidentiality.
- **Owner approval:** No business rule changed. MariaDB locking/concurrency and movement consistency need database-backed integration tests; suppliers, purchases, receiving, and order domains remain pending.

## 2026-12-08 — Supplier management API foundation

- **Affected area:** `GET/POST /suppliers`, `GET/PATCH/DELETE /suppliers/{supplierId}`, and `POST /suppliers/{supplierId}/archive`.
- **Missing or changed:** Supplier routes were specified but absent. The Prisma `Supplier` model has no `contactPerson` column and does not declare a unique constraint on `name`.
- **Decision:** Add protected, audited, idempotent supplier search/create/detail/edit/archive/delete operations with optimistic versions, name conflict checks, and purchase-history deletion protection. Recent purchase totals are omitted unless `costs.view` is granted. Do not accept or pretend to persist `contactPerson` until the schema is amended; name uniqueness is checked in the service but still needs a database uniqueness constraint/migration.
- **Reason:** Implement supplier workflows without changing the authoritative schema draft or silently dropping an accepted field.
- **Owner approval:** No business rule changed. Database-backed race testing and schema migration review remain pending.

## 2026-12-08 — Purchase order API foundation

- **Affected area:** `GET/POST /purchases` and `GET /purchases/{purchaseId}`.
- **Missing or changed:** Purchase-order APIs were specified but absent; no purchase or receiving service existed.
- **Decision:** Add initial paginated list, detail, and idempotent create operations. Creation snapshots product/variant labels, validates active supplier/store/variants, checks store access, computes line and ordered totals, records activity, and persists the idempotency response. List/detail cost fields follow the purchase permission contract; editing, cancellation, and receiving are not implemented yet.
- **Reason:** Implement the first purchasing dependency while preserving purchase history and using the existing schema without claiming receipt behavior.
- **Owner approval:** No business rules changed. Receipt transaction/cost recalculation and MariaDB-backed verification remain pending.

## 2026-12-08 — Purchase receiving lifecycle foundation

- **Affected area:** `POST /purchases/{purchaseId}/receipts`.
- **Missing or changed:** The receipt route was specified but no receiving service existed. The schema has receipt batches/lines and stock movement rows, but no dedicated over-receive reason column.
- **Decision:** Add an optimistic-versioned and idempotent receipt transaction that validates date/quantities/store, records batch lines and over-received amounts, updates On-hand/movement rows, Average Cost (using total non-damaged global stock), variant Purchase Cost, purchase status, activity, and replay record atomically. Over-receiving requires `purchases.receive_over` and a reason; record that reason in activity because the receipt schema has no reason field. Redact actual and average cost values from the API response unless `costs.view` is granted.
- **Reason:** Implement the specified receiving flow against the existing schema while maintaining atomic ledger writes and cost confidentiality.
- **Owner approval:** No business rules changed. SQL transaction isolation, concurrent receipts, sequence uniqueness, and average-cost results require MariaDB-backed tests, which are unavailable in this environment.

## 2026-12-08 — Catalog variant-change preview

- **Affected area:** `POST /catalog/products/{productId}/variant-changes/preview`.
- **Missing or changed:** The specified preview flow was absent; create-product accepts explicitly supplied variant SKUs, so there was no existing server SKU generation rule to reuse.
- **Decision:** Add a read-only preview that validates product version and active attribute/value references, calculates the proposed Cartesian combinations, keeps existing combinations, suggests SKUs for new combinations, reports conflicts/length errors, and classifies removed variants with ledger/transaction references as deactivated rather than removable. The proposal is not yet applied by product PATCH; that operation must repeat version and history checks before implementation is complete.
- **Reason:** Make destructive and SKU consequences visible without mutating catalog state or inventing an undocumented persistence rule.
- **Owner approval:** No business rules changed. SKU suggestion policy is provisional and the final reconciliation/apply transaction remains outstanding.

## 2026-12-08 — Purchase API schema alignment note

- **Affected area:** Purchase creation request fields and cancellation route.
- **Missing or changed:** The API spec uses `receivingStoreId`, `quantityOrdered`, and optional `plannedUnitCost`, and mentions `supplierInvoiceNumber`. The current Prisma draft instead has `defaultStoreId`, `orderedQuantity`, required `unitCost`, and no supplier-invoice field.
- **Decision:** Keep the protected schema draft unchanged and use `defaultStoreId`, `orderedQuantity`, and required `unitCost` in the current create API; do not silently accept an invoice number that cannot be persisted. Add versioned/idempotent cancellation only while no stock has been received. Schema/API harmonization and purchase editing remain pending.
- **Reason:** Avoid persisting phantom fields or changing protected database contracts without approval.
- **Owner approval:** No business rules changed. The API/schema discrepancy requires review before final completion.

## 2026-12-08 — Variant stock-hint endpoint

- **Affected area:** `GET /inventory/variants/{variantId}/stock`.
- **Missing or changed:** The API contract names a `/stock` route, while the earlier implementation exposed the same underlying balances at the variant path directly.
- **Decision:** Add the documented `/stock` alias, enforce the existing inventory store-read scope, and return a zero-valued store result when no balance row exists yet.
- **Reason:** Make the contract path available to catalog/product screens without duplicating inventory data or permitting writes.
- **Owner approval:** No business rules changed. Consolidated stock hints on product list/detail are still caller-specific and remain a frontend integration task.

## 2026-12-08 — Customer lookup and creation API foundation

- **Affected area:** `GET/POST /customers`, `POST /customers/match-phone`, and `GET /customers/{customerId}`.
- **Missing or changed:** Customer APIs were specified but absent. The schema stores primary/alternative contacts as `CustomerPhone` rows and has no unique phone constraint.
- **Decision:** Add customer list/detail, active phone matching, and idempotent create with nested contact/address rows, one optional default address, order count, and last order date. Normalize Bangladesh local `01...`, `8801...`, and `+8801...` numbers; phones remain non-unique and matching returns all active customers. Do not compute customer purchase-value summaries until the excluded-order-state rules referenced by the spec are available.
- **Reason:** Build the data-entry and customer-matching foundation without merging records or claiming a cash/purchase metric from incomplete order-state rules.
- **Owner approval:** No business rules changed. Address CRUD and order integration remain pending; purchase-value summary stays omitted until order-state exclusion rules can be verified.

## 2026-12-08 — Customer address maintenance

- **Affected area:** `POST /customers/{customerId}/addresses`, `PATCH`/`DELETE /customers/{customerId}/addresses/{addressId}`, and `POST /customers/{customerId}/addresses/{addressId}/set-default`.
- **Missing or changed:** Address management routes were specified but absent; order rows may hold a restrictive FK to a customer address.
- **Decision:** Add idempotent address create/edit/default/delete operations with optimistic address versions. Preserve one default where possible, transfer the default to another address when deleting the current default, and reject deletion if any order references the address.
- **Reason:** Support address corrections without rewriting stored order snapshots or violating the address-history foreign key.
- **Owner approval:** No business rules changed. MariaDB race behavior and customer order linkage still require integration tests.

## 2026-12-08 — Customer directory UI vertical slice

- **Affected area:** Workspace navigation and `/customers`.
- **Missing or changed:** Customer APIs had no frontend entry point.
- **Decision:** Add a `customers.view`-filtered navigation item and responsive customer directory with server search/pagination, create/detail/edit/archive/restore controls, and saved-address review/add. All browser requests use the same-origin API client; cost/summary metrics not returned by the APIs are not fabricated.
- **Reason:** Connect the new customer APIs to an initial operational screen while avoiding mock customer data.
- **Owner approval:** No business rules changed. Address edit/delete/set-default controls, customer-value summaries, and order-entry integration are pending.

## 2026-12-08 — Initial order creation API

- **Affected area:** return initiation and order line splits, purchase-value calculation, unreceived Pending purchase draft PATCH editing, `/orders` workspace UI, `GET/POST /orders`, `GET /orders/{orderId}`, `POST /orders/{orderId}/confirm`, `POST /orders/{orderId}/move-to-pending`, `POST /orders/{orderId}/hold`, `POST /orders/{orderId}/release-hold`, and `POST /orders/{orderId}/cancel`.
- **Missing or changed:** The central order create route was specified but absent; the schema stores order/line snapshots, inventory state, and status history.
- **Decision:** Add store-scoped order search/list and detail reads plus an idempotent create transaction for online and in-store orders. Creation validates assigned store/active variants, accepts existing or newly created customer snapshots, calculates prices/discounts with Decimal arithmetic, marks online orders `pre_order` when Available stock is short, and creates in-store orders directly as Delivered while deducting On-hand, recording cost snapshots and movements. Detail responses omit cost snapshots without `costs.view`. Confirmation is restricted to Pending orders, checks the current version, atomically reserves each line against current On-hand/Reserved values, and records history/activity/idempotency; insufficient stock reports shortage details with no partial reservation unless the caller has `orders.stock_override` and supplies a reason; the override deliberately permits Reserved to exceed On-hand only where a shortage exists; such overrides record a persistent order warning, audit data, and status-history reason. Pre-orders move to Pending only through a separate versioned action after checking full availability; it does not reserve stock. Hold is available only from Pending or Confirmed and releases each active reservation transactionally before marking the order On Hold; a mandatory reason is written to status history and activity. Releasing a hold returns the order to Pending, preserves the released reservation state, and requires confirmation to reserve again. Cancellation requires explicit confirmation and reason, releases active reservations, and is limited to pre-dispatch states. Ready-to-dispatch cancellation records a manual courier-sync warning because provider withdrawal is not configured. Manual price changes require `orders.edit_price`. Reject exchange payloads for now rather than silently omitting exchange state.
- **Reason:** Establish a first vertical order-creation path with server-authoritative financials and no client-side stock mutations.
- **Owner approval:** No business rules changed. Order list/detail/edit, confirmation/reservation, dispatch and status actions, return/exchange, courier and settlement workflows, and MariaDB concurrency tests remain pending.

## 2026-12-08 — Return initiation slice

- **Affected area:** `POST /orders/{orderId}/returns` and `OrderLine` history.
- **Missing or changed:** The API contract references configured return reasons, but there is no settings surface or persisted reason catalog yet.
- **Decision:** Start return accepts the bounded reasons `wrong_size`, `wrong_item`, `defective`, `customer_changed_mind`, and `other` (`other` requires a note). It validates current order version, eligible dispatched/delivered line status, unique positive quantities, and splits partial returns proportionally while preserving totals and cost-snapshot quantity; historical line records remain linked through parent-line metadata. Return case/line, line/order status history, activity, and idempotency are written transactionally. Parcel receipt now uses the parent order version, moves returned quantity into Pending Inspection at the original store, records movements/history/activity/idempotency, and raises a persistent warning. Inspection applies explicit full pending quantities to Restocked and/or Damaged, splits mixed outcomes with proportional price/cost snapshots, records immutable inspection lines and inventory movements, derives order status, and clears the pending-inspection warning when no quantities remain. A store-scoped GET returns return cases, original/split line snapshots, expected/received/inspection quantities, actor IDs, timestamps, immutable inspection outcomes, and linked inventory movement references.
- **Reason:** Deliver the first return lifecycle transaction without allowing callers to select an inventory location or changing stock before goods are physically received.
- **Owner approval:** Reason options are implementation defaults pending a configurable reason-settings API; no stock is altered during initiation.

## 2026-12-08 — Purchase workspace UI

- **Affected area:** authenticated `/purchases` workspace and permission-filtered navigation.
- **Decision:** Added purchase directory search/status filters, purchase detail drawer, create form using active suppliers/stores/product variants, receipt posting, and pre-receipt cancellation. Purchase creation UI requires `purchases.create` and `costs.view` because line unit cost is required by the contract; received cost details remain server-redacted for users without cost access.
- **Reason:** Close the specified purchase-workspace gap while keeping all mutations on existing same-origin versioned/idempotent APIs.

## 2026-12-08 — Manual line delivery resolution

- **Affected area:** `POST /orders/{orderId}/lines/{lineId}/mark-delivered` and order detail items.
- **Decision:** Added a versioned/idempotent command for a dispatched line only, storing the supplied offset-aware delivery timestamp, actor/note history, activity, and a BP-48-derived order status. The Orders workspace exposes the action only to users with `orders.line_status` on dispatched lines.
- **Reason:** Complete the staff manual-delivery contract without pretending courier integrations or webhook-driven partial-delivery resolution exist.

## 2026-12-08 — External catalog image URL preview

- **Affected area:** authenticated `/catalog` page and external primary-image URL updates.
- **Decision:** Added a catalog directory and image editor. A URL must pass the existing same-origin validation API before the browser renders its direct image preview; the UI explicitly notes that the server does not fetch or inspect remote image content. Save uses product version and idempotency through the existing PATCH route.
- **Reason:** Complete the requested preview interaction without introducing server-side remote fetching or expanding SSRF exposure. Remote requests are made by the user's browser only after a deliberate preview action.

## 2026-12-08 — Exchange selection slice

- **Affected area:** `GET /orders/{orderId}/exchange-eligible-lines` and `POST /orders/{orderId}/exchanges/selection`.
- **Decision:** Eligible reads subtract unexpired active selections and active/completed exchange links. Selection commands revalidate Delivered status and quantity inside a versioned/idempotent transaction, split partial quantities with proportional discount/net/cost snapshot allocation, and create 30-minute selection records without changing the original line status.
- **Reason:** Establish a race-safe selection step before implementing atomic exchange-order creation and subsequent goods receipt/completion workflows.

## 2026-12-08 — Exchange order creation integration

- **Affected area:** `POST /orders` exchange object and `ExchangeOrderLink` lifecycle.
- **Decision:** Normal order creation now accepts an exchange selection only when the actor also has `exchanges.manage`; the original order store is checked. Within the same transaction as normal new-order creation, the selection is revalidated, linked original line quantities move from Delivered to Exchange Processing, `ExchangeOrderLink` records are written, original order version/history/activity are updated, and the selection is consumed. No original-item value is applied as a discount or COD offset.
- **Reason:** Connect the short-lived selection transaction to the ordinary order pipeline while preserving atomicity and the exchange operational-link model.

## 2026-12-08 — Exchange original-goods receipt

- **Affected area:** `POST /orders/{orderId}/exchanges/{exchangeOrderId}/receive-goods`.
- **Decision:** Added an idempotent/versioned command to receive selected original exchange quantities at the original order's store. It revalidates active exchange links and remaining quantities, updates Pending Inspection balances, writes immutable exchange goods receipts and inventory movements, and keeps the exchange's financial/order workflow independent. A persistent `exchange_goods_not_received` warning is maintained until the follow-up inspection workflow is completed.
- **Reason:** Record physical return receipt without selecting an arbitrary inventory location or changing COD on the exchange order.

## 2026-12-08 — Exchange-goods inspection

- **Affected area:** `POST /orders/{orderId}/exchanges/{exchangeOrderId}/inspection`.
- **Decision:** Added explicit per-receipt Restocked/Damaged outcomes, full pending-quantity validation, original-store balance movements from Pending Inspection to On-hand/Damaged, immutable inspection lines, actor/activity/idempotency, version checks, and conditional resolution of `exchange_goods_not_received` only when every linked original quantity has been received and inspected.
- **Reason:** Preserve the original exchange order's COD/fulfilment path while accounting for returned original goods independently.

## 2026-12-08 — Exchange completion and safe cancellation

- **Affected area:** delivered exchange orders and existing `POST /orders/{orderId}/cancel` workflow.
- **Decision:** When all replacement order lines become Delivered, pending exchange links complete and the original covered lines become Exchanged under BP-48 with version/history/activity. Cancelling an undelivered exchange order reverts covered original lines to Delivered, but is blocked if any original-goods receipt exists; the specified Administrator goods-receipt reversal endpoint is not yet implemented.
- **Reason:** Keep exchange completion/cancellation coupled to the normal delivery/cancel transitions instead of introducing separate status mutations.

## 2026-12-08 — Related exchange order reads

- **Affected area:** `GET /orders/{orderId}/related-orders`.
- **Decision:** Added store-scoped read output from original/exchange relationships, including related order number/status/date, covered original line snapshots/quantities, link state and timestamps.
- **Reason:** Expose the operational exchange links without merging exchange prices or financials into the original order.

## 2026-12-08 — Administrator exchange-goods receipt reversal

- **Affected area:** `POST /orders/{orderId}/exchanges/{exchangeOrderId}/reverse-goods-receipt`.
- **Decision:** Restricted the versioned/idempotent reversal to the Administrator role with `exchanges.goods_receipt_override`. The transaction refuses any inspected receipt or insufficient Pending Inspection balance, marks receipt rows reversed rather than deleting them, decrements Pending Inspection, appends compensating inventory movements, and records the reason/activity.
- **Reason:** Support the documented correction path while preserving physical receipt and inspection history.

## 2026-12-08 — Mark Dispatched workflow

- **Affected area:** `POST /orders/{orderId}/dispatch` and Orders detail action.
- **Decision:** Added a confirmation- and version-gated transaction for Ready to Dispatch orders. It validates one active reservation per line, atomically deducts On-hand/releases Reserved, captures current Average Cost, records both bucket movements, dispatches every line, and updates order status/history/activity/idempotency. The UI shows the action only for `orders.dispatch` users and requires an explicit physical-handoff confirmation.
- **Reason:** Implement BP-52 without conflating provider submission (still outstanding) with physical handoff.

## 2026-12-08 — Versioned order editing

- **Affected area:** `PATCH /orders/{orderId}` and Orders detail editor.
- **Decision:** Added complete-state line and pricing edits for Pending, Pre-order, On Hold, and Confirmed orders. Confirmed edits release old reservations, validate all replacement quantities at the selected store, then atomically reserve the complete new state. Line-level before/after revisions, status history, activity and idempotency are stored. Pending orders become Pre-order when newly edited quantities are unavailable; Pre-orders remain explicit until staff move them to Pending. Ready-to-Dispatch is blocked pending courier synchronization; dispatched edits remain blocked pending a consequence preview flow. UI edits existing line quantities/prices, can add active variants and remove existing lines (when `products.view` is present), and edits delivery charge/notes while preserving discounts and allowing order-only customer/address snapshot changes without modifying the customer master.
- **Reason:** Implement safe state-dependent edits without falsely claiming courier-side changes have synchronized or allowing post-dispatch stock changes without preview.


## 2026-12-08 — Partially delivered line resolution

- **Affected area:** `POST /orders/{orderId}/lines/resolve-partial-delivery`, manual Orders detail actions, and return reason validation.
- **Decision:** Added independent per-line delivery/return decisions. Delivered lines reuse the manual delivery service; Return Processing decisions invoke the existing return flow with the full unresolved line quantity and its configured audit trail. The orchestrator advances optimistic versions after each success, reports blocked lines without suppressing other outcomes, and derives retry keys per decision. Return decisions additionally require `returns.manage`. Added the documented `courier_return` return reason. Return history reads are available to order viewers for inspection workflows; mutation endpoints retain their specialized permissions.
- **Reason:** Allow staff to resolve courier partial-delivery ambiguity through existing inventory/status workflows rather than a second status mutation implementation.


## 2026-12-08 — Returns controls in Orders detail

- **Affected area:** Orders detail line actions and return history panel.
- **Decision:** Added permission-gated start-return actions for eligible Dispatched/Delivered lines, physical receipt actions for started cases, and explicit per-line Restocked/Damaged inspection prompts. Return history GET is order-view-scoped so inspectors can load the required immutable case data while receive/inspect mutations retain their narrower permissions.
- **Reason:** Complete the operational UI for the already implemented returns lifecycle without changing customer master records or inferring inspection outcomes.


## 2026-12-08 — Consistent catalog product pagination envelope

- **Affected area:** `GET /catalog/products` and its Catalog, Purchase, and Orders consumers.
- **Decision:** Return the product array in the standard `data` envelope and pagination metadata in top-level `meta`, matching other list APIs. Updated the route test and the Orders product picker to use this shape.
- **Reason:** Correct the nested response shape that prevented existing Catalog/Purchase product selectors and the Orders editor from consuming product pages consistently.


## 2026-12-08 — Normal order creation UI

- **Affected area:** `/orders/new` and Orders workspace navigation.
- **Decision:** Added a permission-gated order creation form for all supported sales channels, stores, new or saved customers/addresses, active variants, quantities, discounts, delivery charge and notes. It posts the full order to the existing server-calculated, idempotent API; in-store orders omit delivery/customer fields and use the server's immediate-sale behavior. Product search loads only when `products.view` is granted.
- **Reason:** Close the missing frontend entry point for the implemented order creation domain.

## 2026-12-08 — Courier provider settings API foundation

- **Affected area:** `GET/POST /settings/couriers`, `PATCH /settings/couriers/{providerId}`, test-connection and webhook-info endpoints.
- **Decision:** Added permission-gated provider configuration CRUD with idempotent create/update, optimistic version checks, audit entries, masked credential presence, AES-256-GCM credential encryption, and recent webhook event metadata. Credentials are separate from readable provider settings and require a 32-byte hex `COURIER_CREDENTIALS_KEY`; generate one with `openssl rand -hex 32` and configure it in the server environment. The connection-test endpoint explicitly reports that no adapter is configured rather than falsely claiming success.
- **Reason:** Establish the operational-settings contract and safe credential storage before provider-specific courier integration. Provider adapters, webhook ingestion, order submission/withdrawal, and actual network connection testing remain outstanding.

## 2026-12-08 — Activity history read workflow

- **Affected area:** `GET /api/v1/activity`, `GET /api/v1/activity/{activityId}`, and `/activity`.
- **Decision:** Added permission-gated, read-only activity search with user/module/action/record/date filters, Dhaka-inclusive date boundaries, pagination, and before/after detail display. Audit payloads remain read-only and the screen shows system actions distinctly.
- **Reason:** Implement the specified audit trail browsing workflow using existing append-only activity records.

## 2026-12-08 — Refund accounting workflow

- **Affected area:** Order refund list/create/edit/void APIs and order detail UI.
- **Decision:** Added refundable-balance summaries, active configured methods/reasons, Dhaka-local refund dates, line eligibility, collected-amount caps, permission-gated override reasons, optimistic order/refund version changes, idempotent mutations, immutable void records, activity entries, and create/void controls in order details. Seed now idempotently adds initial refund methods and reasons.
- **Reason:** Complete the refund accounting workflow before implementing profit reporting; exchange creation itself remains financially neutral.

## 2026-12-08 — Employee administration

- **Affected area:** `/admin/employees` and `/api/v1/admin/employees`.
- **Decision:** Added a permission-gated employee directory with search, status filtering, create/edit, optional existing-user linking, and delete controls. The API supports paginated list/detail/create/versioned edit/delete; writes are same-origin, idempotent, and audited. A linked employee record must be unlinked before deletion, and a user cannot be linked to multiple employee records. The UI does not create user accounts; use Users administration for access credentials and permissions.
- **Reason:** Fill the remaining employee-directory administration workflow while keeping account provisioning separate and secure.

## 2026-12-08 — Inventory reports slice

- **Affected area:** `/reports` and inventory report APIs.
- **Decision:** Added current stock, stock-by-store, low-stock and cost-permission-gated inventory valuation reports, with store scoping, pagination/search, Decimal valuation that excludes Damaged stock, and a report workspace UI. The reports catalogue exposes only these implemented types; unsupported report kinds return 404 rather than fabricated figures.
- **Reason:** Begin reports using existing stock/cost ledgers while preserving the project rule not to claim unimplemented sales, courier or profit totals.

## 2026-12-08 — Operational inventory and finance settings

- **Affected area:** `/settings/operations` and `/api/v1/settings/inventory`, `/api/v1/settings/orders-finance`.
- **Decision:** Added versioned, idempotent settings APIs and a settings interface for low-stock threshold, stock-adjustment reasons, order attention hours, refund methods and refund reasons. Option list replacement deactivates omitted codes rather than deleting history. Seed now includes default adjustment reasons alongside refund choices.
- **Reason:** Make operational option catalogs and thresholds manageable using the existing settings and `setting_options` models.
