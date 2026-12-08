# Business Policy

**Shoes & Bags Business Management System**

**Purpose:** Defines the authoritative business rules, data integrity requirements, inventory and financial effects, statuses, permissions, and operational constraints for the application. The UI workflow specification is the primary user-experience definition; this policy formalises the business behaviour required by those workflows. The API contract implements both documents.

## 0. Document Guide

- This document defines what the business system must enforce.
- The UI flow defines what users see and do.
- The API contract defines how the application enforces and exposes these behaviours.
- If a technical implementation choice is not specified here or in the UI flow, the API may define a safe implementation detail but must not change a business rule.
- All monetary calculations use exact decimal arithmetic in BDT. All business timestamps use Asia/Dhaka.

## 1. Glossary

| Term | Meaning |
| --- | --- |
| Store | A store or warehouse. All stock and orders belong to a store. |
| On-hand | Physical sellable units in a store, including units reserved for orders. |
| Reserved | Units on-hand held for Confirmed or Ready to Dispatch orders. Tracked per store. |
| Available | On-hand minus Reserved. |
| Pending Inspection | Returned units not yet inspected. Not sellable. |
| Damaged | Units inspected as damaged. Not sellable, not valued. |
| In Transit | Units deducted from a source store by a confirmed transfer and not yet received. Not available anywhere. |
| Purchase Cost | Editable per-variant cost used as the default in new purchases. Updated to the latest actual receiving cost. |
| Average Cost | Business-wide weighted average cost per variant. System-calculated, read-only. This is the variant's current cost. |
| Product Cost snapshot | Average Cost copied onto an order line when stock leaves (dispatch, or creation for in-store). |
| Online order | Any order whose channel is not In-store. |
| Internal status | The order's workflow status. |
| Courier status | The courier's delivery status. |
| Settlement status | Whether courier money for the order has been received and reconciled. |
| Inventory state of an order | None (no stock held), Reserved, or Deducted. Used for override previews. |

## 2. Business Structure and Users

**BP-01 Multi-store.** The business has multiple stores. Inventory is kept per store per variant. Staff can view one store or a consolidated view (sum of stores). Transfers between stores are inventory transactions (see BP-17).

**BP-02 Store assignment.** Each user is assigned one or more stores through permissions. Staff operate (create orders, adjust, receive, transfer out) only in assigned stores. Administrators can operate in all stores. Staff may see other stores' stock read-only.

**BP-03 Users and activity.** Multiple staff work simultaneously. Role-based permissions control modules and actions. Important actions, every override and every reason are recorded in the activity history with user, time, record and reason.

**BP-04 Employees.** Employees are a simple directory (name, contact, employment status), optionally linked to a user account. Attendance and payroll are out of scope.

## 3. Catalog

**BP-05 Base products and variants.** Every base product has a unique SKU. Configurable attributes (Color, Size, Material and others) generate all combinations as variants. Staff can remove or deactivate invalid combinations. Each variant has a unique SKU generated from the base SKU and attribute values; generated SKUs can be edited. Duplicate combinations are never created.

**BP-06 Inheritance.** Variants inherit the base product's Purchase Cost, selling price, discount price and image. Each value can be overridden independently per variant. Image fallback: variant upload, variant URL, base upload, base URL.

**BP-07 Classification.** Products have a Category (nested parent/child, managed in Catalog Settings), an optional Brand (managed in Catalog Settings), description, gallery images and SEO metadata. Tags are not supported. Used categories, brands and attribute values are deactivated, never destructively deleted.

**BP-08 Historical integrity.** Product and variant details stay identifiable in all historical transactions. Records with transaction history cannot be hard-deleted; they are archived or deactivated. Archived items can be restored by authorised staff.

## 4. Inventory

**BP-09 Stock buckets.** Per variant per store the system keeps On-hand, Reserved, Pending Inspection and Damaged. Available = On-hand minus Reserved. Transfers add In Transit. Inventory is tracked at variant level.

**BP-10 Reservation.** Confirming an order reserves its quantities at the order's store. Dispatch deducts On-hand and releases the reservation. Cancel, On Hold and moving a Ready to Dispatch order back to Confirmed or Pending release reservations. Orders never reserve or dispatch from another store; a transfer is required instead.

**BP-11 Negative stock.** Not permitted by default. Administrators may override with a mandatory reason. The override is logged and the variant shows a persistent negative-stock warning.

**BP-12 Adjustments.** Staff can increase or decrease On-hand with a reason. A decrease cannot take Available below zero unless an administrator overrides. Damaged stock leaves only by a write-off adjustment with a reason. Adjustments never change Average Cost.

**BP-13 Movement ledger.** Every change creates a movement with variant, store, bucket, quantity (+/-), type, transaction reference, date and user. Types: Purchase Receipt, Order Dispatch, In-store Sale, Return Receipt, Exchange Receipt, Inspection Restock, Inspection Damaged, Adjustment, Damaged Write-off, Transfer Out, Transfer In, Reservation, Reservation Release, Override Reversal. Each variant has a movement history with running balance; reservation events are filterable separately because they do not change On-hand.

**BP-14 Returned stock.** Returned units enter Pending Inspection at the order's store. Inspection outcome: Restocked (moves to On-hand) or Damaged (moves to Damaged). Pending units are unavailable for sale.

**BP-15 Low stock.** A global threshold is configurable. Each variant may override it. A blank variant threshold inherits the global threshold. Low and out-of-stock indicators use Available stock.

**BP-16 Valuation.** Inventory value = (On-hand + Pending Inspection + In Transit) x Average Cost. Damaged stock is excluded. In Transit is shown as its own line.

**BP-17 Store transfers.** Statuses: Draft, In Transit, Received, Cancelled. Source and destination must differ. Draft changes no stock and can be cancelled with a reason; Cancelled is terminal. Confirming validates Available stock at the source, deducts it and sets In Transit; confirmed transfers are not editable or cancellable through the normal workflow. Receiving (by staff of the destination store) adds the full sent quantity to destination On-hand. Any loss found afterwards is handled by an adjustment. Transfers never change Average Cost.

**BP-18 Purchase Cost.** Editable per variant (default inherited from the base product). It is the default unit cost in new purchases and is updated to the actual unit cost of the latest receiving.

**BP-19 Average Cost.** Recalculated only at purchase receiving, business-wide per variant: new average = (existing quantity x current average + received quantity x actual unit cost) / (existing quantity + received quantity). Existing quantity = On-hand + Pending Inspection + In Transit across all stores, floored at zero. Damaged is excluded. The result is stored as the variant's current cost. Returns, transfers, adjustments and sales never change it.

**BP-20 Product Cost snapshot.** Each order line stores the Average Cost at dispatch (at creation for in-store orders). Later cost changes never alter past profit.

**BP-21 History.** Every receiving batch preserves its quantity, actual cost, date and location.

## 6. Purchasing

**BP-22 Creation.** A purchase needs a supplier, a default receiving store and a date. Staff select base products, then enter quantities per variant. Unit cost is optional here and defaults from the variant's Purchase Cost. Creating a purchase never changes stock.

**BP-23 Statuses.** Pending (nothing received), Partially Received, Received, Cancelled. Cancelling is allowed only before any receiving.

**BP-24 Receiving.** Supports partial and complete receiving in batches. Each batch has a store (default: the purchase's store), date, and per variant a quantity and an actual unit cost; both are mandatory. Quantity cannot exceed the remaining quantity unless an administrator with `purchases.receive_over` authorises the excess with a reason. The system records ordered, received, remaining (never below zero), and over-received quantities separately. Receiving increases On-hand at the chosen store, recalculates Average Cost (BP-19), updates Purchase Cost and records an immutable batch. A purchase becomes Received once all ordered quantities are fulfilled; any excess remains visible in the receipt history.

**BP-25 Editing.** Before receiving, supplier, lines and costs are editable. After receiving starts, received quantities and costs are locked; only remaining quantities and costs may change.

**BP-26 Suppliers.** Suppliers can be created, edited, archived (if they have history) or deleted (if none). Historical purchases are unaffected by later edits. Supplier payments are out of scope.

## 7. Customers

**BP-27 Automatic creation.** Customers are created automatically when an order is saved. A phone number is required for online orders and optional for in-store walk-in sales (no customer record is then created).

**BP-28 Matching.** On phone entry the system searches primary and alternative phone numbers. If matches exist, a dialog lists them with Use this customer or Enter new data. A phone number is not unique: several customers (for example family members with different names and addresses) may share it. A new record is created only when the order is saved.

**BP-29 Addresses and snapshots.** A customer can have multiple addresses. Each order stores a snapshot of the customer and chosen address; later edits never change past orders. Customers with history are archived, not deleted. The Customers module also allows manual creation, using the same match dialog.

## 8. Orders

**BP-30 Channels.** Facebook, In-store, Other. Every order records its channel.

**BP-31 Store.** Staff must choose the order's store; the default is their assigned store. The store is the stock source for reservation, dispatch and the default location for returns.

**BP-32 Lines and pricing.** Staff choose variants and quantities. The same variant cannot appear twice; clicking it again increases quantity. Default unit price is the variant discount price if present, otherwise the selling price. The list price is stored on the line. Line-level and order-level discounts (fixed or percentage) are supported and only these manual discounts count as discounts in reports.

**BP-33 Charges.** The only extra charge is the delivery charge. Customer collectable amount = net product amount + delivery charge.

**BP-34 Creation.** New online orders start as Pending, or Pre-order if any line exceeds Available stock at the order's store. Pending orders hold no reservation.

**BP-35 Pre-orders.** Pre-orders cannot be confirmed. Moving Pre-order to Pending is always manual and is allowed only when all lines are available or after unavailable variants are removed. A Pending order edited to include unavailable lines becomes Pre-order.

**BP-36 In-store orders.** Out-of-stock variants cannot be added. The order is Delivered immediately, stock is deducted immediately (cost snapshot taken), and no courier is involved. Full payment is mandatory. The Amount Paid field defaults to the calculated customer collectable amount and is not editable to a lower or higher value. The saved amount-paid snapshot equals the order total. Returns and exchanges follow the normal workflow.

**BP-37 Confirmation.** Stock is validated at the order's store. If sufficient, quantities are reserved and the order becomes Confirmed. Otherwise confirmation is blocked and unavailable variants and shortfalls are shown. Administrators may override with a reason.

**BP-38 Editing before dispatch.** Authorised staff can edit customer, address, store, lines, quantities, prices, discounts, delivery charge and notes in Pending, Pre-order, On Hold, Confirmed and Ready to Dispatch. For Confirmed and Ready to Dispatch orders the old reservation is released, the edit validated, and the new reservation applied; insufficient stock blocks the edit unless an administrator overrides. Editing a Ready to Dispatch order attempts to sync the courier. On failure the order is flagged Courier Sync Required with a persistent warning and must be resolved manually; success is never assumed.

**BP-39 Editing after dispatch.** Only administrators can edit or delete lines. A reason and confirmation are required, and the dialog previews inventory and courier consequences. A reduction or removal never automatically restores units to sellable On-hand merely because the order line changed. Added quantities may be deducted only through an explicit approved correction with a stock preview and current Average Cost snapshot. Goods physically returned by a customer or courier must use the return and inspection workflow. Delivered, returned, inspected, exchanged, or damaged physical events and their history must not be erased by editing an order.

**BP-40 On Hold.** Allowed from Pending and Confirmed, with a mandatory reason. It releases any reservation. Releasing returns the order to Pending; it must be re-confirmed with a fresh stock check.

## 9. Order Status Management

**BP-41 Independent dimensions.** Each order has Internal status, Courier status and Settlement status. Courier updates never overwrite internal status except as defined in BP-49.

**BP-42 Internal statuses.** Pending, On Hold, Pre-order, Confirmed, Ready to Dispatch, Dispatched, Delivered, Partially Delivered, Return Processing, Returned, Damaged, Exchange Processing, Partially Exchanged, Exchanged, Cancelled.

**BP-43 Transitions.** Allowed workflow transitions are in Appendix A. Normal users can change status only through workflow actions.

**BP-44 Cancellation.** Allowed from Pending, Pre-order, On Hold, Confirmed and Ready to Dispatch, with a reason and confirmation. It releases reservations. Cancelling a Ready to Dispatch order attempts to cancel at the courier; failure flags manual resolution. After dispatch, use the return flow.

**BP-45 Administrator override.** Administrators can set any order or line internal status regardless of the normal transition matrix. A reason and explicit confirmation are mandatory. Before confirmation, the server calculates and displays a line-by-line preview of the resulting status, reservation and On-hand movements, negative-stock consequences, and courier/financial warnings. The administrator may proceed after reviewing the warning. The preview is authoritative and must be recalculated if the record or stock changes. The override changes only internal status and the inventory state required by the selected target; it does not alter courier records, fabricate a delivery/return/inspection event, create a refund, or modify settlement. Pending Inspection and Damaged buckets are never automatically changed by a status override. Every override and its before/after state is logged. A status override cannot delete or rewrite historical physical movements.

**BP-46 Critical changes.** Placing On Hold, cancelling, and any change after dispatch require a reason and confirmation.

**BP-47 Line-item status.** Before dispatch, lines follow the order and have no independent status. After dispatch each line moves independently: Dispatched, Delivered, Return Processing, Returned, Exchange Processing, Exchanged. Inspection outcome (Pending, Restocked, Damaged) is a separate field on returned lines.

**BP-48 Derived order status.** After dispatch the order status is derived from its lines in this order of precedence:

1. Any line Exchange Processing or Exchanged: all Exchanged = Exchanged; at least one Exchanged and not all = Partially Exchanged; otherwise Exchange Processing.
2. All lines Returned: Damaged if every line was inspected Damaged, otherwise Returned.
3. Any line Return Processing or Returned: all lines in those two states = Return Processing; otherwise Partially Delivered.
4. All Delivered = Delivered; all Dispatched = Dispatched; any mix of Delivered and Dispatched = Partially Delivered.

## 10. Courier

**BP-49 Webhook sync.** Every webhook is logged, deduplicated by event ID, and updates courier status, collected amount, delivery charge, COD charge and consignment data. Internal status reacts only as follows:

- Delivered, order Dispatched: lines become Delivered.
- Delivered, order Ready to Dispatch (staff forgot Mark Dispatched): the system performs the dispatch (deduct stock, release reservation, cost snapshot), then marks Delivered. Both steps are logged as system actions.
- Partially Delivered, order Dispatched or Ready to Dispatch (auto-dispatch as above): the order becomes Partially Delivered and is flagged Line Resolution Needed because the courier does not say which items were delivered. Staff set each line to Delivered or Return Processing. Derivation (BP-48) resumes when no line is left unresolved.
- Any other internal status (Pending, On Hold, Cancelled, Returned and so on): courier data is stored, internal status is unchanged and a persistent conflict warning is shown.
- Other courier statuses never change internal status. Duplicate events never repeat inventory or financial effects.

**BP-50 Provider independence.** Courier integration is a separate component. Steadfast is the first provider; others can be added without changing order workflow.

**BP-51 Submission.** Confirmed online orders can be submitted individually or in bulk. Success stores the consignment ID and courier data and sets Ready to Dispatch. Failure keeps the order Confirmed and shows the reason.

**BP-52 Dispatch.** Staff click Mark Dispatched when the courier physically receives the parcel. All lines are dispatched together; partial dispatch is not supported. Stock is deducted, reservation released, cost snapshot stored.

**BP-53 Ready to Dispatch rollback.** An order may return to Confirmed (courier record withdrawn) with a reason; failure to withdraw flags manual resolution.

## 11. Returns

**BP-54 Return flow.** Returns are managed inside the original order at line and quantity level. Delivered lines move Delivered to Return Processing (reason and notes) to Returned when the parcel is physically received. Dispatched lines returned undelivered by the courier follow the same path. An order-level action applies to all eligible lines.

**BP-55 Partial quantity.** If only part of a line quantity is returned or exchanged, the line is split into two lines (price, discount share and cost snapshot allocated proportionally) so every line has one status.

**BP-56 Location.** Returned units enter Pending Inspection at the order's store. No location is chosen on returns.

**BP-57 Inspection.** Staff mark each returned quantity Restocked or Damaged. Restocked adds to On-hand; Damaged adds to Damaged stock. Until then it stays Pending Inspection and a persistent warning remains.

**BP-58 Cost effect.** Restocked units reverse their product cost in profit; Damaged units keep it as a loss (Appendix C).

## 12. Exchanges

**BP-59 Creation.** Staff open Exchange from the original order detail page. A dialog lists eligible Delivered line items and quantities. Staff select one or more lines/quantities and choose Next. The normal prefilled order-creation form opens, with channel, store and customer/address initially copied from the original order but editable under normal order rules. Staff create the new order using normal product selection, pricing, discounts, availability, stock, confirmation and courier rules. At successful creation, selected original quantities become Exchange Processing and the new order is linked to the original order and the exact selected original line quantities. The exchange relationship links the new order to the old order lines; it does not map old products to new products. An In-store exchange needs no courier.

**BP-60 Money.** The exchange order is a normal new order. Its COD/customer collectable amount is calculated solely from the newly selected products, their normal prices/discounts, and applicable delivery charge. No amount or value is deducted for the original items; no automatic credit, offset, refund, or additional-payment record is created. The exchange relationship is operational linkage only. Any separate refund, if applicable, is recorded through the normal refund workflow on the relevant order (BP-67).

**BP-61 Original goods.** A Receive Exchanged Goods action on Exchange Processing or Exchanged lines moves the quantity to Pending Inspection at the original order's store, then BP-57 applies. It does not block completion; if not done, a persistent warning remains.

**BP-62 Completion and cancellation.** When the exchange order becomes Delivered, only its linked original line quantities become Exchanged. If the exchange order is cancelled before delivery, those original quantities revert to Delivered. If original goods were already received, cancellation requires an administrator-only goods-receipt resolution with a reason and audit trail. Exchange orders can themselves be returned or exchanged. Both orders show the relationship and history. The exchange order COD is independent and is not reduced by original-item value.

## 13. Courier Payments and Reconciliation

**BP-63 Sync and manual entry.** Staff sync payments from the provider API (imported payments are never duplicated) or add one by payment ID. If retrieval fails the payment is saved Pending/Unverified and can be verified later. Sync results show new, updated, unmatched and failed records.

**BP-64 Relationships.** One payment can cover many orders from different dates and batches. An order has at most one active payment association. Association changes retain an immutable association history for reconciliation and audit.

**BP-65 Matching.** Orders are matched automatically by courier references; staff resolve unmatched ones. If an order already belongs to another payment, staff are asked to confirm replacement. The new association becomes active and the old association is retained as inactive history. Amount differences never block matching and are highlighted.

**BP-66 Propagation and settlement status.** Collected amount, delivery charge, COD charge, other courier deductions and payment status propagate to associated orders only when supplied at consignment/order level. If a provider supplies only aggregate deductions for a payment covering multiple orders, retain those amounts at payment level until staff manually allocate them. Do not duplicate the aggregate amount across orders or invent a distribution formula. Unallocated deductions remain visible in payment and finance reports. Order settlement status: Not Applicable (in-store), Unsettled (no payment), In Payment (payment not yet paid), Settled (payment paid). A Discrepancy flag is independent.

## 14. Refunds and Finance

**BP-67 Refunds.** A refund is stored on an order with amount, date, method, reason and an optional line link. Requires permission and is logged. The total refunded cannot exceed the collected amount (for in-store, the mandatory full amount paid) unless an administrator overrides with a reason. Refunds are deducted in profit. Editing or deleting a refund requires permission and is logged. Multiple refund records may be recorded independently, but the cumulative limit is enforced.

**BP-68 Order financials.** The system calculates gross product amount, line discounts, order discount, net product amount, delivery charge, customer collectable, collected amount, product cost, courier deductions, refunds and net profit/loss.

**BP-69 Profit.** Net profit/loss = realised net sales + delivery charge billed - product cost charged - courier deductions - refunds, using the line rules in Appendix C. Reports separate sales revenue from collected and settled amounts.

**BP-70 Order expenses.** No order-level or product-level expense features exist. Courier deductions come only from courier data and payments.

## 15. Dashboard and Reports

**BP-71 Dashboard.** Daily sales and orders; counts for Pending, Pre-order, On Hold, Confirmed, Ready to Dispatch, Dispatched, Delivered, Partially Delivered, Return Processing, Returned, Damaged, exchange statuses and Cancelled; low stock and Available stock; outstanding courier settlements; profitability; alerts (low stock, courier sync failures, line resolution needed, conflicts, unmatched payments, discrepancies, pending inspections, purchases awaiting receiving, transfers awaiting receipt).

**BP-72 Reports.** Sales and channel; product and variant performance; inventory and valuation; stock movement; purchases; courier performance; returns and exchanges; payment reconciliation; profit and loss. Filters and export where supported.

## 16. System Rules

**BP-73 Consistency.** Duplicate submissions and duplicate webhooks never create duplicate stock or financial effects. Webhook events are deduplicated by provider event ID and processed idempotently; out-of-order events are stored and must not regress a later valid state. Master-data edits never alter historical transactions. Concurrent stock-changing operations use database transactions and row-level or equivalent atomic stock validation to prevent overselling. Unique customer phone numbers are not required; concurrent customer matching/creation must not silently merge distinct people.

**BP-74 Localisation.** Currency BDT, timezone Asia/Dhaka, configurable date format. All timestamps use these.

**BP-75 Form recovery.** Order and purchase forms keep a temporary browser-local recovery copy only; it is not a business record and is cleared on successful save.

## 17. Additional Operational Rules

**BP-76 Exchange relationship.** An exchange order stores `originalOrderId` and one or more covered original line/quantity records. The relationship identifies which original quantities are being exchanged; it never pairs an original product with a replacement product. The new order is otherwise an ordinary order.

**BP-77 Exchange eligibility and concurrency.** Only quantities currently in Delivered state may be selected. A quantity already in Exchange Processing or Exchanged cannot be selected again. Partial quantities are split before the exchange relationship is created. The selection and new-order creation are protected against concurrent selection by another staff member. If creation fails, the original lines must remain in their prior state or be safely restored; they must not be left orphaned in Exchange Processing.

**BP-78 In-store amount paid.** In-store order creation is a fully paid sale. `amountPaid` is stored as an immutable financial snapshot equal to the final customer collectable amount. The UI displays the field for clarity, defaults it to the total, and does not permit partial payment or an outstanding balance.

**BP-79 Courier deduction allocation.** Consignment-level amounts take precedence over aggregate payment amounts. Aggregate payment-level deductions are not copied to each associated order. Manual allocation records the allocated amount, target order, allocation date, user and reason. The sum allocated cannot exceed the payment-level amount; the remainder is unallocated.

**BP-80 Report date basis.** Each report states which event date it uses. Sales use delivery/realisation date; order-volume reports use order creation date; purchases use receiving date for received stock and purchase creation date for purchase commitments; refunds use refund date; courier settlements use payment paid date; stock movements use movement date. Date filters are inclusive in Asia/Dhaka.

**BP-81 Transfer cancellation.** Only Draft transfers can be cancelled. Cancellation is audited and has no stock effect. In Transit transfers require receipt or an administrator-led documented correction; they cannot be cancelled as though stock had never left the source.

**BP-82 Purchase over-receipt.** An administrator may authorise receipt above ordered quantity with a reason. Remaining quantity is clamped at zero; over-received quantity is separately displayed and retained in the receiving batch.

**BP-83 Archived customer restoration.** Archived customers can be restored only by a user with `customers.restore`. Restoration does not change historical order snapshots.

**BP-84 Exchange goods receipt reversal.** Reversing an exchange-goods receipt is administrator-only and uses `exchanges.goods_receipt_override`. It is allowed only when the units remain in Pending Inspection. If units have been inspected or otherwise moved, use a separately audited inventory correction; do not erase the receipt or inspection history.

**BP-85 Return quantity and rounding.** Partial return/exchange splits preserve the original line's total price, discounts and cost exactly. Allocate proportional amounts to two decimal places and assign any rounding remainder to the retained quantity so the split totals equal the original.

**BP-86 Courier association history.** Payment/order association changes retain active and inactive association records with actor, timestamp and reason. Only one association may be active for an order at a time.

**BP-87 Transfer discrepancy.** Transfer receiving records the full sent quantity under the normal workflow. Any shortage or loss discovered after receipt is documented and corrected by an inventory adjustment; the system must retain the original transfer and receipt history.

## Appendix A: Status Transitions

| From | Allowed to |
| --- | --- |
| Pending | Confirmed, On Hold, Cancelled |
| Pre-order | Pending (manual), Cancelled |
| Confirmed | Ready to Dispatch, On Hold, Cancelled |
| On Hold | Pending, Cancelled |
| Ready to Dispatch | Dispatched, Confirmed, Cancelled (plus courier auto-dispatch per BP-49) |
| Dispatched | Delivered, Partially Delivered, Return Processing |
| Delivered | Return Processing, Exchange Processing |
| Return Processing | Returned |
| Returned | Damaged (derived from inspection) |
| Exchange Processing | Exchanged, Delivered (exchange order cancelled) |

Post-dispatch order statuses are derived (BP-48). Line lifecycle: Dispatched, then Delivered or Return Processing; Delivered, then Return Processing or Exchange Processing; Return Processing, then Returned; Exchange Processing, then Exchanged (or back to Delivered). Administrator override can set any status after a server-generated stock/operational preview and explicit confirmation; physical history and returned-stock buckets are not rewritten.

## Appendix B: Inventory Effect per Event

| Event | Effect |
| --- | --- |
| Purchase receiving | On-hand +, Average Cost recalculated |
| Confirm order | Reserved + (order's store) |
| Cancel / On Hold / Ready to Dispatch to Confirmed or Pending | Reserved released |
| Mark Dispatched (or courier auto-dispatch) | On-hand -, Reserved released, cost snapshot |
| In-store order created | On-hand -, cost snapshot |
| Return parcel received / exchanged goods received | Pending Inspection + |
| Inspection Restocked | Pending Inspection -, On-hand + |
| Inspection Damaged | Pending Inspection -, Damaged + |
| Adjustment | On-hand +/-, or Damaged - for write-off |
| Transfer confirmed | Source On-hand -, In Transit + |
| Transfer received | In Transit -, destination On-hand + |
| Admin override | Applies the target status' required None/Reserved/Deducted state using a server-generated preview; does not alter Pending Inspection or Damaged buckets or courier/settlement records |

## Appendix C: Profit Rules per Line

A line is realised once it has been Delivered (delivery timestamp set).

| Line condition | Sales counted | Cost counted |
| --- | --- | --- |
| Dispatched, not yet delivered | No | No (shown as in transit) |
| Delivered, Exchange Processing, Exchanged | Yes | Yes |
| Returned after delivery, Restocked | Yes (offset by refund if money returned) | No |
| Returned after delivery, Damaged | Yes (offset by refund) | Yes (loss) |
| Returned after delivery, Pending inspection | Yes (offset by refund) | Yes (provisional) |
| Returned undelivered, Restocked | No | No |
| Returned undelivered, Damaged | No | Yes (loss) |
| Returned undelivered, Pending inspection | No | Yes (provisional) |

Delivery charge billed counts when at least one line is realised. Courier deductions are those reported by the courier (delivery, COD and other charges, including return charges).

## Appendix D: Permission Areas

Module access; view, create, edit, delete/archive per module; assigned stores; confirm/cancel/hold orders; manual status override; stock and negative-stock override; receiving over-quantity; record or edit refunds; refund above collected amount; edit after dispatch; mark dispatched; courier submission and sync; inspect returns; inventory adjustment and write-off; transfer confirm and receive; payment sync and replacement; user and role management.

## Appendix E: Out of Scope

Expense templates; order-level expenses; other customer charges; tags; supplier payments; attendance and payroll; server-side drafts; partial dispatch; automatic exchange price offsets or automatic exchange refunds.

## Appendix F: Fixed Workflow Assumptions

1. Original goods from an exchange may be received into Pending Inspection at the original order store. This receipt is separate from the new exchange order and does not change its COD.
2. A Partially Delivered courier event may auto-dispatch a Ready to Dispatch order and requires line resolution.
3. Cancellation requires a reason.
4. A transfer is received only for the quantity physically received; any shortage is recorded as a discrepancy and corrected by adjustment.
5. Lines count as sales once delivered; refunds are recorded separately and reduce profit.
6. Settlement statuses are Not Applicable, Unsettled, In Payment and Settled; Discrepancy is an independent flag.
7. Purchase statuses are Pending, Partially Received, Received and Cancelled.
