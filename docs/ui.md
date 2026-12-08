# UI Flow & User Journey Specification

**Shoes & Bags Business Management System**

**Purpose:** Defines the complete application navigation, screens, user journeys, fields, validations, actions, feedback, permissions and responsive behaviour. This is the primary user-experience specification. Business rules are formalised in `policy.md`; API behaviour is defined in `api.md`. All three documents are intended to be implemented together.

## 0. Document Guide

- Build the user experience described here as the default workflow.
- Business rules and inventory/financial effects must match `policy.md`.
- API requests, responses and server enforcement must match `api.md`.
- Where a screen action has a high-impact stock, financial, courier or status consequence, show the consequence before confirmation.
- Required means mandatory; Should means expected unless technically infeasible; May means optional.

## 1. Global Conventions

### 1.1 Application shell

| Breakpoint | Layout |
| --- | --- |
| Desktop (1200px and wider) | Fixed left sidebar, 260px wide, collapsible to a 72px icon-only rail. The collapsed or expanded choice is remembered per user. Top bar above the main content. Breadcrumbs on inner pages. |
| Tablet (768 to 1199px) | Sidebar collapsed to icons by default; expands as an overlay when tapped. |
| Mobile (under 768px) | Slide-out drawer opened by a hamburger button, with a dimmed backdrop; closes on item tap, backdrop tap or swipe. |

Top bar, left to right: sidebar toggle, breadcrumbs, active-store selector (1.3), notification bell, user menu (profile, change password, sign out).

Notification bell: shows a count badge and a list of the latest 20 items relevant to the user's stores. Items are the alert conditions in 2.3 and event notices such as 'Transfer TR-0012 is on its way to Dhaka Store'. Each item has read/unread state and navigates to the relevant record or filtered list.

### 1.2 Navigation map

| Group | Item | Route | Needed permission |
| --- | --- | --- | --- |
| (top) | Overview | /overview | any signed-in user |
| Orders | Create Order | /orders/new | orders.create |
| Orders | Order List | /orders | orders.view |
| Catalog | Products | /products | products.view |
| Catalog | Inventory | /inventory | inventory.view |
| Catalog | Store Transfer | /transfers | transfers.view |
| Catalog | Inventory Adjustment | /inventory/adjustments | inventory.view |
| Purchasing | Purchase List | /purchases | purchases.view |
| Purchasing | Add Purchase | /purchases/new | purchases.create |
| Purchasing | Suppliers | /suppliers | suppliers.view |
| People | Customers | /customers | customers.view |
| Payments | Payment List | /payments | payments.view |
| Payments | Add Payment | opens modal on /payments | payments.create |
| Insight | Reports | /reports | reports.view |
| Administration | Users | /admin/users | users.manage |
| Administration | Roles | /admin/roles | roles.manage |
| Administration | Employees | /admin/employees | employees.manage |
| Administration | Catalog Settings | /settings/catalog | catalog\_settings.manage |
| Administration | General Settings | /settings/general | settings.manage |
| Administration | Activity History | /activity | activity.view |

Rules:

1. A menu item is hidden when the user lacks its view permission. A group with no visible items is hidden.
2. Action buttons the user can never use are hidden. Buttons unavailable only because of the record's state are shown disabled with a tooltip giving the reason (for example 'Order must be Confirmed').
3. Courier functions have no separate menu. They appear as actions on orders (section 8), in Payments (section 12) and in General Settings, Courier tab (14.5).
4. Deep links to a screen the user may not open show the permission error page (1.8).

### 1.3 Store context and permissions \[BP-02, BP-31\]

- Each user is assigned one or more stores (set on the user form, 14.1). One is the primary store.
- The **active-store selector** in the top bar lists the user's assigned stores (administrators see all). It defaults to the primary store and is remembered per session. It supplies the default store for Create Order, Adjust Inventory, Create Transfer (source), Create Purchase (receiving store) and Receive Stock.
- List pages (Orders, Inventory, Transfers, Purchases) have their own Store filter. Defaults: Inventory shows All stores (consolidated); Orders shows all of the user's assigned stores.
- Staff may view stock of other stores read-only (Inventory page, order-form stock hints). They cannot create orders, adjust, receive or transfer out in stores they are not assigned to; those store options are not offered in dropdowns.
- Administrators have all stores and all permissions that are marked 'admin' in Appendix A.
- Cost fields (Purchase Cost, Average Cost, valuation, profit) are visible only with costs.view or reports.profit.

### 1.4 Standard list page

Every management list uses these regions in this order:

1. Page title and breadcrumb.
2. Primary action button (right aligned), for example Add Product.
3. Summary indicators (cards) where listed for the screen.
4. Quick filters (tabs or chips) for the most common status filters.
5. Search box and Filters button; active filters are shown as removable chips with a Clear all link.
6. Data table.
7. Pagination bar with page-size selector.

### 1.5 Table behaviour

1. **Search** is debounced 300 ms and runs on the server. Each screen lists its searchable fields.
2. **Filters** open a right-side panel on desktop and a full-screen sheet on mobile. The panel has Apply and Reset buttons. Common filters are also directly visible as quick filters.
3. **State in the URL:** search, filters, sort and page are stored in the query string so refresh, back button and shared links restore the same view. Pagination keeps search and filters.
4. **Pagination:** default page size 25; options 10, 25, 50, 100.
5. **Sorting:** clicking a sortable header toggles ascending and descending; the default sort is newest first unless stated.
6. **Row click** opens the record's detail page (or drawer where stated). Clicks on checkboxes, links and action buttons do not trigger row click.
7. **Row actions:** the one or two most-used actions are visible as buttons; the rest are in a three-dot menu. Destructive items are last and red.
8. **Selection and bulk actions:** a checkbox column plus a header checkbox that selects the current page. After selecting a full page, a banner offers 'Select all N matching records'. Selected rows show a sticky bulk-action bar with the selected count and the permitted actions.
9. **Empty states:** two variants. (a) No records exist: an illustration, one sentence on what the list is for, and the primary action button. (b) No results for the current search or filters: 'No results match your filters' with a Clear filters button.
10. **Loading:** skeleton rows. **Error:** an inline error panel with Retry; never a blank table.
11. **Mobile:** tables switch to compact cards (first line: identifier and status; second line: two key facts; right: actions menu). Wide tables may scroll horizontally inside their own container, never the page. Bulk selection stays available (long-press or a Select toggle in the header).

### 1.6 Forms and CRUD pattern

| Record type | Create and edit UI | View UI |
| --- | --- | --- |
| Complex (product, purchase, order, transfer, receiving) | Full page | Dedicated detail page |
| Simple (supplier, customer address, attribute, brand, category, adjustment, refund, payment entry) | Modal (full-screen on mobile) | Drawer or detail page by complexity |

Rules:

1. After a successful save the user returns to the list (or to the parent record for child records), a toast confirms, and the new or changed row is highlighted for 3 seconds.
2. Buttons where creating: **Save**, **Save & Create Another** (resets to a fresh form and keeps the user on the page), **Cancel**. Edit forms show Save and Cancel.
3. Button bar: bottom of the form on desktop; sticky to the bottom of the screen on mobile.
4. Required fields are marked with an asterisk. Validation runs on blur and on submit. Errors appear directly under the field in red; the page scrolls to and focuses the first error; a banner at the top reads 'Please fix N fields'.
5. If the user leaves a dirty form (Cancel, back, menu click, tab close), show 'Discard unsaved changes?' with Keep editing and Discard.
6. On server errors, all entered data stays in the form and a page-level banner explains the failure.
7. Destructive actions always use a confirmation dialog (1.7).

### 1.7 Dialogs and confirmations

**Confirmation dialog anatomy** (used for every high-impact action):

- Title naming the action and the record, for example 'Cancel order ORD-000123?'.
- Body: a consequences list in plain language (stock effects, courier effects, money effects).
- Reason field (multi-line, minimum 5 characters, maximum 500) when the policy requires a reason. The Confirm button stays disabled until the reason is valid.
- Buttons: Cancel (secondary, left) and the action button (primary or red for destructive, right). The action button shows a spinner and is disabled while the request runs.

Actions that need a confirmation: cancel order, place On Hold, manual status change, send to courier (bulk), mark dispatched, confirm transfer, receive transfer, delete or archive any record, replace payment association, stock override, refund above the collected amount, inspection decisions, admin edits after dispatch.

**Bulk operation dialog** (section 7.3) follows the same anatomy and adds an eligibility preview.

### 1.8 Feedback patterns

| Pattern | When | Behaviour |
| --- | --- | --- |
| Field error | Invalid input | Below the field, red text, with the field border red. |
| Banner | Problem affecting the whole page or operation | Full-width alert at the top of the content. Red for errors, amber for warnings, blue for information. Dismissible only if informational. Data entered is preserved. |
| Toast | Success and minor feedback | Bottom-right (top-centre on mobile), 4 seconds, includes the record number. Error toasts stay until dismissed. |
| Persistent warning | A condition that needs later action | An amber strip pinned at the top of the record page listing each open warning with a link to resolve it. A warning chip also shows on the record's list row. It disappears only when the condition is resolved. |
| Permission error | Action not permitted | The action is not executed and the record is unchanged. A dialog states 'You do not have permission to \<action>'. Security-relevant attempts are logged. |
| Not found and 403 pages | Deep link problems | Full-page message with a button back to the list. |

Persistent warnings used in the system: Courier Sync Required, Line Resolution Needed, Courier status conflict, Payment amount discrepancy, Unmatched courier payment, Unverified payment, Pending inspection, Exchanged goods not received, Pre-order cannot be confirmed, Negative stock.

### 1.9 Status badges and indicators

Badges always show a text label; colour is never the only signal.

| Internal order status | Colour |
| --- | --- |
| Pending | Amber |
| Pre-order | Purple |
| On Hold | Orange |
| Confirmed | Blue |
| Ready to Dispatch | Indigo |
| Dispatched | Cyan |
| Delivered | Green |
| Partially Delivered | Teal |
| Return Processing | Orange-red |
| Returned | Red |
| Damaged | Dark red |
| Exchange Processing | Violet (outline) |
| Partially Exchanged | Violet (half-filled) |
| Exchanged | Violet (solid) |
| Cancelled | Grey |

Other badge sets: **Courier status** (shows the courier's own wording, grey with a courier icon), **Settlement status** (Not Applicable grey, Unsettled amber, In Payment blue, Settled green; a red Discrepancy chip may be added), **Purchase status** (Pending amber, Partially Received blue, Received green, Cancelled grey), **Transfer status** (Draft grey, In Transit blue, Received green, Cancelled grey), **Payment status** (Pending/Unverified amber, Unpaid blue, Paid green).

**Stock indicators** (use Available stock): Normal (green), Low (amber, Available above 0 and at or below the threshold), Out of stock (red, Available equals 0), Negative (red with a warning icon, tooltip 'Negative stock created by administrator override').

### 1.10 Formats \[BP-74\]

- Currency: BDT, shown as the symbol followed by the amount with two decimals and thousands separators, for example ৳12,500.00. Negative amounts show a minus sign and red text.
- Quantities: whole numbers.
- Dates and times: Asia/Dhaka timezone, in the format selected in General Settings (default 'DD MMM YYYY, hh:mm AM/PM'). Tables show date only with the time in a tooltip.
- Phone numbers: stored in a normalised national format; input accepts spaces and a +880 prefix. Invalid numbers show 'Invalid phone number'.
- Document numbers: orders ORD-000001, purchases PUR-000001, transfers TR-000001, adjustments ADJ-000001, payments use the courier's payment ID. Numbers are system-generated and never reused.

### 1.11 Responsive rules

- Complex forms stack their sections vertically; section navigation becomes a horizontal scroll strip at the top.
- Product pickers (order, purchase, transfer) are full-screen on mobile and modals on desktop. Receiving and picking screens must not rely on hover, drag-only or right-click interactions; every drag has a button alternative.
- Touch targets are at least 44 by 44 px.
- Confirmation dialogs stay compact and centred on mobile.

### 1.12 Local draft recovery \[BP-75\]

Applies only to **Create Order** and **Create Purchase**.

1. After every change (debounced 3 seconds) the form state is written to browser local storage under a key containing the form type and user ID, with a timestamp.
2. On opening the form, if a stored draft exists, show a banner: 'We found an unfinished order from \<time>.' with **Continue** and **Discard**. Continue restores all fields; Discard deletes the draft.
3. A successful save, or a confirmed Discard changes on Cancel, deletes the draft.
4. Nothing is sent to the server. There is no draft list and no cross-device sync. Product availability and prices are re-validated after a draft is restored.
5. If local storage is unavailable the form works normally without recovery.

### 1.13 Concurrency and duplicate submission \[BP-73\]

- Every write sends the record's version. If it changed since the page loaded, the server rejects it and the UI shows a banner: 'This record was changed by \<user> at \<time>. Reload to see the latest version.' with a Reload button; entered data is kept in the form.
- Submit buttons disable after the first click. Each write carries an idempotency key so retries and double taps never create duplicates.

### 1.14 Accessibility

Keyboard operable; modals trap focus and close with Escape; every input has a label; status is announced to screen readers; colour contrast meets WCAG AA.

## 2. Overview

**Route:** /overview. **Permission:** any signed-in user; cards the user may not see are hidden (cost and profit cards need reports.profit).

### 2.1 Layout

Top row: title, store scope selector (All my stores or one store) and a period selector (Today, Last 7 days, Last 30 days, This month, Custom). Below: summary cards, charts, alerts panel. Cards and alerts are clickable and open the related list with filters applied. Mobile: one column.

### 2.2 Summary cards

Cards with 'Today' in the name always show today. Backlog counts (statuses) are always current. Other cards follow the period selector (default Last 30 days).

| Card | Definition | Click opens |
| --- | --- | --- |
| Today's Sales | Sum of customer collectable amount of orders created today, excluding Cancelled | /orders?date=today |
| Today's Orders | Count of orders created today | /orders?date=today |
| Pending | Orders in Pending | /orders?status=pending |
| Pre-order | Orders in Pre-order | /orders?status=pre\_order |
| On Hold | Orders On Hold | /orders?status=on\_hold |
| Confirmed | Orders Confirmed | /orders?status=confirmed |
| Ready to Dispatch | Orders Ready to Dispatch | /orders?status=ready\_to\_dispatch |
| Dispatched | Orders Dispatched | /orders?status=dispatched |
| Delivered | Orders that became Delivered in the period | /orders?status=delivered |
| Partially Delivered | Orders Partially Delivered | /orders?status=partially\_delivered |
| Returns | Return Processing + Returned + Damaged orders in the period | /orders?status=return\_processing,returned,damaged |
| Exchanges | Exchange Processing + Partially Exchanged + Exchanged orders in the period | /orders?status=exchange\_processing,partially\_exchanged,exchanged |
| Low or Out of Stock | Variants with Available at or below threshold | /inventory?stock=low,out |
| Outstanding Courier Settlements | Sum of courier-collected amount (customer collectable if not yet known) of Delivered or Partially Delivered orders whose settlement status is Unsettled or In Payment | /orders?settlement=unsettled,in\_payment |
| Profitability | Net profit and margin for the period using Policy BP-69; marked 'Provisional' while unsettled orders are included | /reports/profit-loss |

### 2.3 Charts

| Chart | Type | Data |
| --- | --- | --- |
| Sales over time | Line | Daily customer collectable of non-cancelled orders for the period |
| Orders by status | Horizontal bar | Count per internal status |
| Sales by channel | Donut | Share of Facebook, In-store, Other |
| Best-selling products | Horizontal bar | Top 10 base products by units in the period; tooltip shows variants |
| Inventory distribution | Stacked bar | On-hand per store; segments for Available and Reserved |
| Courier performance | Bar | Delivered, Returned and Partially Delivered percentages by courier |

Each chart has a title, tooltips and a 'View report' link. Empty data shows 'No data for this period'.

### 2.4 Alerts panel

Condition-driven (nobody dismisses an alert; it clears when the condition clears). Alerts are grouped by severity (Critical, Warning, Information) and show a count and a View link.

| Alert | Condition | Severity | Opens |
| --- | --- | --- | --- |
| Negative stock | Any variant with Available below 0 | Critical | /inventory?stock=negative |
| Courier sync required | Orders flagged Courier Sync Required, or failed courier submissions | Critical | /orders?flag=courier\_sync |
| Low stock | Available at or below threshold | Warning | /inventory?stock=low |
| Pending orders need attention | Pending or Pre-order orders older than the 'Order attention threshold' (General Settings, default 24 hours) | Warning | /orders?attention=1 |
| Line resolution needed | Partially Delivered orders with unresolved lines | Warning | /orders?flag=line\_resolution |
| Courier status conflict | Courier event received that could not change internal status | Warning | /orders?flag=courier\_conflict |
| Unmatched courier payments | Payments with unmatched orders | Warning | /payments?match=unmatched |
| Unverified payments | Payments Pending/Unverified | Warning | /payments?status=unverified |
| Payment discrepancies | Matched orders whose collected amount differs | Warning | /payments?discrepancy=1 |
| Pending inspection | Units in Pending Inspection | Warning | /inventory?stock=pending\_inspection |
| Exchanged goods not received | Exchange lines without a goods receipt | Warning | /orders?flag=exchange\_goods |
| Purchases awaiting receiving | Purchases Pending or Partially Received | Information | /purchases?receiving=open |
| Transfers awaiting receipt | Transfers In Transit; the destination store's users see them first | Information | /transfers?status=in\_transit |

## 3. Catalog

### 3.1 Product List

**Route:** /products. **Permission:** products.view. **Implements:** BP-05 to BP-08.

**Purpose.** Browse and manage base products and their variants.

**Layout.** Title 'Products'; primary button **Add Product** (products.create); quick-filter tabs All, Active, Inactive, Archived; search; Filters; table; pagination.

**Search** matches product title, base SKU and variant SKU. A match on a variant SKU shows the parent product with that variant row expanded and highlighted.

**Filters:** Category (tree picker, includes children), Brand, Status, Selling price range, Has discount price (yes/no).

| Column | Content |
| --- | --- |
| Image | Thumbnail using the fallback chain (3.2 D); grey placeholder if none |
| Product | Title, with Brand as small grey text |
| Base SKU | Text |
| Category | Full path, for example Shoes > Sandals |
| Base price | Selling price. A small 'Variant prices differ' chip appears when any variant overrides it |
| Discount price | Base discount price or a dash |
| Variants | 'active / total', for example 8 / 12 |
| Status | Active, Inactive or Archived badge |
| Actions | Edit button plus three-dot menu |

**Expanding a row** (chevron at the row start) reveals a variant sub-table: image, SKU, attribute chips, selling price, discount price, Purchase Cost and Average Cost (the two cost columns need costs.view), status.

**Row menu:** View, Activate or Deactivate, Archive, Restore (Archived tab only, products.restore), Delete permanently (products.delete; disabled with the tooltip 'Has transaction history. Archive instead.' when history exists).

**Bulk actions** (products.edit or products.archive): Activate, Deactivate, Archive.

**Empty state:** 'No products yet. Add your first product.' with the Add Product button.

### 3.2 Create Product

**Route:** /products/new. **Permission:** products.create. **Layout:** one full page with five stacked sections (A to E) and a sticky section index on the right (a horizontal strip on mobile). Buttons: Save, Save & Create Another, Cancel.

#### A. Basic information

| Field | Type and rules |
| --- | --- |
| Product title\* | Text, max 150. |
| Slug\* | Text, lowercase letters, digits and hyphens. Auto-filled from the title until the user edits it manually; after a manual edit it stops following the title. Must be unique. |
| Base SKU\* | Text, uppercase letters, digits and hyphens, max 30. Must be unique across all products and variants. \[BP-05\] |
| Category\* | Tree picker over active categories. Any node may be chosen. |
| Brand | Optional dropdown of active brands. Users with catalog\_settings.manage see an 'Add brand' link that opens the brand modal (3.7) without leaving the page. |
| Description | Basic rich text (bold, italic, bullet list, link), max 5000 characters. |
| Status\* | Active or Inactive. Default Active. Archived is not selectable here. |

Uniqueness of slug and SKU is checked asynchronously on blur and again on save. Messages: 'Slug already exists', 'SKU already exists'.

#### B. Pricing

| Field | Rules |
| --- | --- |
| Purchase Cost | Optional, 0 or more. Default for each variant's Purchase Cost and for new purchase lines. Visible only with costs.view. Helper text: 'Average Cost is calculated automatically when stock is first received.' |
| Selling price\* | Greater than 0. |
| Discount price | Optional, 0 or more and lower than Selling price. When present it becomes the default unit price on orders. \[BP-32\] |

#### C. Attributes and variants

1. **Attribute picker.** An 'Add attribute' dropdown lists active attributes (Color, Size, Material and others from Catalog Settings). Choosing one adds a row with a multi-select chip list of that attribute's active values and a remove icon.
2. **Generation.** A live line shows 'N variants will be generated'. Variants are regenerated automatically whenever a value is added or removed; rows the user already edited keep their edits and duplicate combinations are never created. A product is limited to 500 variants; above that the picker shows an error and blocks adding values.
3. **No attributes selected.** The system creates one default variant with SKU equal to the base SKU, labelled 'Default'. This keeps inventory at variant level for one-size products. \[BP-09\]
4. **Variant table.** Editable table with these columns:

| Column | Behaviour |
| --- | --- |
| Select | Checkbox for bulk editing |
| Image | Thumbnail; click opens the variant image modal (D) |
| Combination | Attribute chips, read-only, for example Black / 40 |
| Variant SKU\* | Auto-generated as BASE-VALUE1-VALUE2 using each value's SKU code (3.6; default is the value text in capitals without spaces). Editable. Must be unique across all SKUs; duplicate shows 'SKU already exists'. |
| Purchase Cost | Shows the base value in grey with an 'Inherited' label. Typing overrides it; a reset icon returns to inherited. Needs costs.view. |
| Selling price | Same inherit and override behaviour. Required at the end (inherited counts as set). |
| Discount price | Same inherit and override behaviour. Must stay lower than the effective selling price. |
| Status | Active or Inactive toggle |
| Remove | Trash icon on create; removes the row (the combination is excluded). Not available once the product has history (3.3). |

Each inherited field overrides independently of the others. \[BP-06\] 5. **Bulk editing.** Selecting rows reveals a toolbar: Set selling price, Set discount price, Set Purchase Cost, Set status, Reset to inherited, Remove. Each opens a small modal with the new value and an Apply button that shows how many rows will change. 6. At least one active variant is required.

#### D. Images

- **Primary image:** upload (JPG, PNG or WebP, max 5 MB) with a crop preview, or an external image URL.
- **Gallery:** up to 12 images; multi-file upload and 'Add image URL'. Reordering is by drag handle or by Move left and Move right buttons.
- External URLs must be http or https and must load a preview; otherwise the field shows 'Invalid image URL'.
- Uploaded images take priority over external URLs when both exist.
- Variant images: set from the variant table cell, which opens a modal with Upload, Use URL and Remove.
- **Fallback chain for display everywhere** (lists, pickers, order lines): variant upload, variant URL, base upload, base URL, placeholder. The variant image cell shows a small label of the active source, for example 'Using base image'. \[BP-06\]

#### E. Metadata

SEO title (max 70 characters) and SEO description (max 160). Both show a live character counter and are optional.

#### Save behaviour

- **Save:** validates everything, creates the product and its variants, shows the toast 'Product created', and returns to the list with the new row highlighted.
- **Save & Create Another:** same, then reopens a blank form (the toast stays visible).
- **Cancel:** the discard prompt (1.6) appears if the form is dirty.

### 3.3 Product Detail and Edit

**Route:** /products/:id. **Permission:** products.view to open; products.edit to save changes.

**Header:** image, title, status badge, base SKU, and the actions Deactivate or Activate, Archive and Delete permanently (conditions in 3.4). Fields are always editable for users with products.edit.

**Tabs:** Details (sections A, B, E from 3.2), Variants (C), Images (D), Stock (read-only table of On-hand, Reserved, Available, Pending Inspection and Damaged per variant per store, with a link to each variant's movement history), History (activity entries for this product).

A sticky bar with Save and Discard appears when any field on the page is changed. Saving checks the version (1.13).

**Variant drawer.** Clicking a variant row (or its Edit icon) opens a right-side drawer to edit that variant independently with its own Save button, which saves immediately and does not require saving the rest of the page. Fields: SKU, Purchase Cost, Selling price, Discount price, Image, Active status. Read-only panel: **Average Cost** (with the note 'Recalculated when stock is received'), stock by store, and a 'View movement history' link (4.2).

**Changing attributes after creation** \[BP-05, BP-08\]:

1. Values may always be added. Values may be removed only according to rule 3.
2. Adding or removing a whole attribute is allowed only if none of the product's variants has transaction history. Otherwise the control is disabled with 'This product has transaction history; attributes cannot be added or removed.'
3. When values change, a **Review variant changes** dialog opens before saving with three lists: Kept (existing valid variants), New (combinations to be created, with generated SKUs), and Removed or deactivated. A variant with transaction history cannot be removed; it appears under 'Will be deactivated' with the explanation 'This variant has transaction history and cannot be removed. It will be deactivated instead.' Variants without history are removed. Confirm applies all changes.
4. Duplicate combinations are prevented.

### 3.4 Archive, Deactivate and Delete Product \[BP-08\]

| Action | Availability | Result |
| --- | --- | --- |
| Deactivate | Any active product | Hidden from order, purchase and transfer pickers; history unchanged. |
| Archive | Any product with or without history; products.archive | Hidden from pickers and the default list; remains visible in historical transactions. Confirmation names the product. |
| Restore | Archived products; products.restore | Product returns as Inactive; staff then activate it. |
| Delete permanently | Only products with no transaction history (no orders, purchases, transfers, adjustments or stock movements); products.delete | Confirmation dialog names the product and warns that it cannot be undone. If history exists the button is disabled with the tooltip 'Has transaction history. Archive instead.' |

A product with stock on hand can still be archived; the dialog warns 'N units are in stock and will remain visible in Inventory.'

### 3.5 Catalog Settings

**Route:** /settings/catalog. **Permission:** catalog\_settings.manage. Three tabs: Attributes, Categories, Brands. All edits use modals or drawers.

### 3.6 Attributes tab

Table: Attribute name, Values (count), Status, Actions. Button **Add Attribute**.

**Attribute modal:** Name\* (unique, max 40), Status. After saving, the attribute opens in a values drawer.

**Values drawer:** sortable list (drag or arrows) with columns Value\*, SKU code (optional, uppercase letters and digits, max 6, unique within the attribute), Colour swatch (hex; shown only for the Color attribute), Status. Buttons: Add value, Save.

Rules \[BP-07\]:

- A value used by any variant cannot be deleted; it can only be deactivated. Deactivated values are not offered for new products and stay on existing variants.
- An unused value can be deleted after confirmation.
- Renaming a value updates the master record. Orders, purchases and transfers keep the snapshot of the name or label they were created with.

### 3.7 Categories and Brands tabs

**Categories:** a tree. Each node shows name, product count and status. Actions per node: Add child, Edit, Move (drag to a new parent, or a Parent dropdown in the modal), Deactivate or Activate, Delete. Modal fields: Name\*, Parent (none for top level), Status. Rules: a category cannot be deleted while it has products or child categories (the Delete button is disabled with the reason); deactivate instead. A category cannot be moved under its own descendant.

**Brands:** table with Brand name, Products (count), Status, Actions; **Add Brand** button. Modal fields: Name\* (unique), Status. A brand with products cannot be deleted; deactivate instead. Deactivated brands stay on existing products but are not offered for new ones.

## 4. Inventory

### 4.1 Inventory List

**Route:** /inventory. **Permission:** inventory.view. **Implements:** BP-09, BP-10, BP-15, BP-16.

**Layout.** Title 'Inventory'; buttons **Adjust Inventory** (inventory.adjust) and **Create Transfer** (transfers.create); summary cards; quick-filter tabs; search; Filters; table.

**Store scope.** A Store filter at the top: **All stores** (consolidated, the default) or one store. Consolidated figures are sums across stores; a single store shows only that store's figures. \[BP-01\]

**Summary cards:** On-hand units; Reserved units; Available units; Low-stock variants; Out-of-stock variants; Pending Inspection units; Damaged units; Inventory value (costs.view; Average Cost multiplied by On-hand plus Pending Inspection plus In Transit, with In Transit shown as its own line in the card tooltip; Damaged excluded). \[BP-16\]

**Quick filters:** All, Low stock, Out of stock, Pending inspection, Negative stock.

**Filters:** Store, Category, Brand, Stock status (Normal, Low, Out of stock, Negative), product or SKU search.

| Column | Content |
| --- | --- |
| Product | Image, title, base SKU |
| On-hand | Sum over the product's variants |
| Reserved | Sum |
| Available | On-hand minus Reserved, coloured by the stock indicator (1.9) |
| Pending Inspection | Sum |
| Damaged | Sum |
| In Transit | Shown only in All stores scope; units deducted by confirmed transfers and not yet received |
| Stock status | Indicator of the worst variant: Negative, Out of stock, Low or Normal; tooltip lists the count of variants in each state |
| Actions | Adjust, Transfer, three-dot menu (View product) |

**Expanding a product** shows its variants with SKU, attribute chips, On-hand, Reserved, Available, Pending Inspection, Damaged, stock indicator, and a **Stock by store** mini-table (store, On-hand, Reserved, Available). Variant row actions: Adjust, Transfer, Movement history.

**Low stock** means Available above 0 and at or below the variant's threshold (or the global threshold from General Settings). **Out of stock** means Available equals 0. **Negative** means Available below 0, which can exist only after an administrator override and shows the warning icon. \[BP-11, BP-15\]

### 4.2 Variant Movement History

**Route:** /inventory/variants/:variantId/movements (also opens from the Stock tab and the variant drawer). **Permission:** inventory.view. **Implements:** BP-13.

**Header:** product title, variant SKU, attribute chips, Purchase Cost and Average Cost (costs.view), and bucket cards: On-hand, Reserved, Available, Pending Inspection, Damaged, In Transit (consolidated).

**Filters:** Store, Bucket, Movement type, Date range, User. A toggle **Show reservation events** is off by default; when on, Reservation and Reservation Release rows appear (they do not change On-hand).

| Column | Content |
| --- | --- |
| Date and time | Asia/Dhaka |
| Store | Store name; In Transit rows show 'In transit' |
| Type | Purchase Receipt, Order Dispatch, In-store Sale, Return Receipt, Exchange Receipt, Inspection Restock, Inspection Damaged, Adjustment, Damaged Write-off, Transfer Out, Transfer In, Reservation, Reservation Release, Override Reversal |
| Bucket | On-hand, Reserved, Pending Inspection, Damaged or In Transit |
| Quantity | Signed, green for plus and red for minus |
| Balance after | The balance of that row's store and bucket after the movement |
| Reference | Link to the order, purchase, transfer or adjustment |
| User | Name, or 'System' for webhook and automatic actions |
| Reason or note | Text where one was given |

Rows are read-only and cannot be edited or deleted. A CSV export button respects the current filters (reports.export).

### 4.3 Adjust Inventory

**Entry points:** button on the Inventory list, row actions, and the Adjustments list. **Permission:** inventory.adjust. Opens as a modal (full-screen on mobile). **Implements:** BP-11, BP-12.

| Field | Rules |
| --- | --- |
| Store\* | Defaults to the active store; limited to the user's assigned stores |
| Product\* | Searchable select |
| Variant\* | Enabled after a product is chosen; shows SKU and attributes |
| Stock to adjust\* | Radio: Sellable stock (On-hand), default; or Damaged stock (write-off). Damaged stock allows Decrease only |
| Type\* | Increase or Decrease |
| Quantity\* | Whole number, 1 or more |
| Reason\* | Select: Stock count correction, Lost, Found, Sample or gift, Write-off damaged, Other (list managed in General Settings) |
| Note | Optional; required when Reason is Other |

**Live information panel:** current On-hand, Reserved, Available, and the projected On-hand and Available after the adjustment.

**Validation:** a decrease that would make Available negative (that is, below the reserved quantity) is blocked with 'Reserved stock exceeds the resulting On-hand quantity.' Users with inventory.override additionally see an **Override** checkbox that reveals a mandatory override reason and requires an explicit confirmation; without that permission the block cannot be bypassed.

**Confirmation:** before saving, a dialog summarises 'Decrease On-hand of \<SKU> at \<Store> from A to B' and the note 'Average Cost is not changed by adjustments.'

**On success:** inventory is updated, the adjustment is recorded with a number (ADJ-000001) and a movement entry, an activity-history entry is written, and the toast 'Inventory adjustment completed' shows.

### 4.4 Inventory Adjustments list

**Route:** /inventory/adjustments. **Permission:** inventory.view. Columns: Number, Date, Store, Product and variant, Stock adjusted (Sellable or Damaged), Type, Quantity, Reason, Override (yes or no), User. Filters: Store, Date range, Reason, Type, User. Rows are read-only; a mistake is corrected with a new adjustment.

### 4.5 Store Transfers

**Route:** /transfers. **Permission:** transfers.view. **Implements:** BP-17.

**List.** Quick tabs All, Draft, In Transit, Received, Cancelled. Filters: Store (matches source or destination), Date range, Status. Columns: Transfer number, Source, Destination, Created date, Status, Items (variant lines), Units, Actions. Transfers In Transit to one of the user's stores show an 'Awaiting your receipt' chip and the **Receive** button in the row.

**Create or edit a draft.** **Route:** /transfers/new and /transfers/:id/edit (drafts only). **Permission:** transfers.create.

| Field | Rules |
| --- | --- |
| Source store\* | Defaults to the active store; assigned stores only |
| Destination store\* | Any store other than the source; error 'Source and destination must be different' |
| Note | Optional |
| Items | Added with **Add Items** (below) |

**Add Items picker.** Modal (full-screen on mobile) listing paginated base products with search and category filter. Expanding a product lists its variants with SKU, attributes and Available stock at the source store. The user enters a quantity per variant; variants with Available 0 are shown disabled. Selected variants appear in a panel at the top with editable quantities. Done returns to the form.

**Items table:** product, SKU, attributes, Available at source, Quantity\* (1 or more and not above Available), remove icon. Reserved stock cannot be transferred.

Buttons: **Save Draft**, **Confirm & Send**, Cancel. Saving a draft changes no stock. **Cancel Draft** requires a reason and confirmation; it changes status to Cancelled and has no stock effect. Confirm & Send opens a confirmation dialog: 'Stock will be deducted from \<Source> now and held In Transit until \<Destination> receives it.' On confirmation the system re-validates Available stock; if any line fails, the dialog lists each shortage and nothing changes. On success the status is In Transit, source On-hand is reduced and In Transit increases.

**Detail page.** Route /transfers/:id. Shows source, destination, items with quantities, status timeline (Created by and at, Sent by and at, Received by and at), note and activity. Buttons by status: Draft shows Edit, Confirm & Send, Cancel Draft (mandatory reason and confirmation); In Transit shows **Receive Transfer** (transfers.receive and assigned to the destination store); Received is read-only. Confirmed transfers cannot be edited. \[BP-17\]

**Receive Transfer dialog.** Lists the items with the sent quantities (not editable). Text: 'Stock will be added to \<Destination> On-hand.' Confirm adds the full quantities, sets Received and records movements. Shortages found later are fixed by an adjustment.

**Empty state:** 'No transfers yet' with Create Transfer.

## 5. Purchasing

### 5.1 Purchase List

**Route:** /purchases. **Permission:** purchases.view. **Implements:** BP-22 to BP-25.

**Layout.** Title 'Purchases'; button **Add Purchase** (purchases.create); quick tabs All, Pending, Partially Received, Received, Cancelled; search (purchase number, supplier name, supplier invoice number); Filters; table.

**Filters:** Supplier, Purchase date range, Purchase status, Receiving status (Not received, Partially received, Fully received), Receiving store.

| Column | Content |
| --- | --- |
| Purchase number | PUR-000001, link |
| Supplier | Name |
| Purchase date | Date |
| Receiving store | Default store of the purchase |
| Total quantity | Ordered units |
| Received quantity | Units received so far |
| Remaining quantity | Ordered minus received |
| Purchase value | Needs costs.view. Received units at actual cost plus remaining units at planned cost; lines without any cost count as zero and the cell shows an 'incomplete' tooltip |
| Status | Purchase status badge |
| Actions | View; **Receive Stock** button when the status is Pending or Partially Received (purchases.receive); three-dot menu with Edit and Cancel |

Clicking a row opens the purchase detail page.

### 5.2 Create Purchase

**Route:** /purchases/new. **Permission:** purchases.create. Full-page form. Local draft recovery applies (1.12). Buttons: Save, Save & Create Another, Cancel.

#### A. Purchase details

| Field | Rules |
| --- | --- |
| Supplier\* | Searchable select of active suppliers. A **New supplier** link opens the supplier modal (5.6); on save the new supplier is selected and nothing entered in the purchase form is lost. |
| Receiving store\* | Defaults to the active store; assigned stores only. This is the default store for receiving; each receiving batch may use another store. \[BP-22\] |
| Purchase date\* | Defaults to today. |
| Supplier invoice number | Optional text, max 50. |
| Note | Optional. |

#### B. Add products

The **Add Products** button opens the **purchase product picker**, which is different from the order picker: it selects base products, never single variants.

1. Modal on desktop, full-screen on mobile. Paginated list of active base products with image, title, base SKU and category.
2. Search (title, SKU) and filters (Category, Brand).
3. Each row has a checkbox. Products already on the purchase are checked and cannot be added twice.
4. A footer shows 'N products selected' and the **Done** button, which returns to the form.

#### C. Purchase product list

Each selected base product is an expandable row.

**Base product row:** title, base SKU, a **Base purchase cost** input (optional), total quantity, estimated value, and a remove-product icon. The base cost applies as the default to its variants on this purchase only. It does not change the product's master Purchase Cost.

Expanding a row lists **all active variants** of the product:

| Column | Rules |
| --- | --- |
| Variant | SKU and attribute chips |
| Quantity | Whole number, 0 or more. Variants with quantity 0 are not saved. |
| Unit cost | Optional. Shows the base purchase cost in grey (or the variant's Purchase Cost if it has one) as the default; typing overrides for this variant. Helper under the table: 'Cost is optional now and required when receiving.' \[BP-22\] |
| Line total | Quantity times unit cost; blank when no cost |
| Remove | Removes the variant from this purchase |

Helpers: **Set quantity for all variants** (bulk fill) and Expand all or Collapse all. At least one variant with quantity above 0 is required, otherwise the error 'Add at least one quantity' shows.

Footer totals: total quantity and estimated value (only lines with a cost; labelled 'Excludes lines without cost').

No expense templates or additional expenses exist on the purchase. The product cost is the actual unit cost entered at receiving. \[BP-70\]

#### Save behaviour

On success the purchase is created with status Pending, the purchase detail page is available and the toast 'Purchase PUR-000001 created' shows. **Inventory is not changed by creating a purchase.** Save returns to the list; Save & Create Another opens a fresh form.

### 5.3 Purchase Details

**Route:** /purchases/:id. **Permission:** purchases.view.

**Header:** purchase number, status badge, supplier (snapshot of name and contact at creation), receiving store, purchase date, supplier invoice number. Summary cards: Ordered, Received, Remaining units; Purchase value (costs.view).

**Tabs:**

1. **Items:** expandable base products; variant rows show SKU and attributes, Ordered, Received, Remaining, Planned unit cost, Last actual unit cost (costs.view).
2. **Receiving history:** one row per batch: date, store, received by, units, batch value; expanding a batch lists its variants with quantity and actual unit cost. Batches are read-only. \[BP-21\]
3. **Activity:** history of edits, receivings and cancellation.

**Actions by status:**

| Status | Available actions |
| --- | --- |
| Pending | Edit, Receive Stock, Cancel Purchase |
| Partially Received | Receive Stock, Edit (limited, see 5.4) |
| Received | None (read-only) |
| Cancelled | None (read-only) |

**Cancel Purchase** (purchases.cancel; Pending only) opens a confirmation dialog with an optional reason. Once any stock has been received the Cancel button is disabled with 'Stock has already been received.' \[BP-23\]

### 5.4 Edit Purchase

**Route:** /purchases/:id/edit. **Permission:** purchases.edit. Uses the create form with these rules:

- **Nothing received:** every field is editable, including supplier, store, date, products and quantities.
- **After receiving started:** a banner explains 'Received quantities and costs are locked.' Supplier and date remain editable. For each variant, Quantity cannot go below the received quantity; the received part of the line is shown read-only; unit cost can change only for the remaining quantity and only affects future batches. Variants with received stock cannot be removed. New products and variants may still be added.
- Historical receiving batches and costs are never changed. \[BP-25\]

### 5.5 Receive Stock

**Route:** /purchases/:id/receive. **Permission:** purchases.receive. **Implements:** BP-19, BP-24.

**Layout.** A full page (reached from the list, detail page or notification). Header with the purchase number and supplier.

**Batch details**

| Field | Rules |
| --- | --- |
| Receiving store\* | Defaults to the purchase's store; assigned stores only |
| Received date\* | Defaults to today; cannot be in the future |
| Note | Optional |

**Items.** Base products appear as expandable rows (Expand all toggle). Each variant row:

| Column | Rules |
| --- | --- |
| Variant | SKU and attributes |
| Ordered | Read-only |
| Previously received | Read-only |
| Remaining | Ordered minus previously received |
| Quantity received now\* | Whole number, 0 or more. Above Remaining only when authorised over-receiving is enabled |
| Actual unit cost\* | Required whenever Quantity received now is above 0. Prefilled with the planned unit cost if one exists, otherwise the last actual cost, otherwise empty. 0 or more. Error: 'Actual unit cost is required.' |
| Line total | Quantity times actual cost |
| Average Cost after | Needs costs.view. Live preview of the new Average Cost using the Policy BP-19 formula |

Buttons above the table: **Receive all remaining** (fills each quantity with Remaining) and **Clear quantities**.

**Validation:** quantities above Remaining are blocked by default and show 'Exceeds remaining quantity (N)'. Users with `purchases.receive_over` may enable **Allow over-receiving**, enter a reason and confirm. The form shows Ordered, Previously received, Remaining (minimum zero) and Over-received quantities. At least one row must have a quantity above 0.

**Confirm.** The **Confirm Receiving** button opens a dialog: 'N units will be added to \<Store> On-hand. Average Cost will be recalculated for M variants and Purchase Cost will be updated to the actual cost. This cannot be undone.' Mistakes are corrected afterwards with an inventory adjustment.

**On success:** On-hand increases at the chosen store; Average Cost is recalculated per variant; the variant's Purchase Cost becomes the actual unit cost; the batch is saved with its date, store, user and costs; the purchase becomes Partially Received or Received (Received when every variant has Remaining 0); movements and activity entries are written; the toast 'Stock received' shows and the user returns to the purchase detail page. Remaining quantities stay available for later batches.

**Mobile:** each variant is a card with large numeric inputs; no hover or drag is needed.

### 5.6 Supplier Management

**Route:** /suppliers. **Permission:** suppliers.view (create, edit and archive need suppliers.manage).

**List:** search (name, contact person, phone); filter Status; columns Supplier name, Contact person, Phone, Address, Purchases (count), Status, Actions. Button **Add Supplier**.

**Supplier modal (create and edit):** Name\* (unique), Contact person, Phone, Email, Address, Note, Status. Save and Save & Create Another on create.

**View:** a right drawer with the supplier details and the five most recent purchases (links) and a 'View all purchases' link that opens /purchases filtered by supplier.

**Archive and delete:** a supplier with purchase history can only be archived (confirmation names the supplier). A supplier without history can be deleted after confirmation. Archived suppliers are not offered on new purchases but remain on existing ones. Purchases keep a snapshot of the supplier details, so later supplier edits never change historical purchases. \[BP-26\]

## 6. Customers

### 6.1 Customer List

**Route:** /customers. **Permission:** customers.view. **Implements:** BP-27 to BP-29.

**Layout.** Title 'Customers'; button **Add Customer** (customers.create); search (name, primary phone, alternative phone); Filters; table.

**Filters:** Name, Phone (matches primary or alternative), Order date range, Activity (Active in last 30 days, Active in last 90 days, No orders in 90 days, Never ordered), Status (Active, Archived).

| Column | Content |
| --- | --- |
| Customer name | Name; a chip 'Shares phone with N others' appears when the phone number is used by other customers |
| Primary phone | Text |
| Alternative phone | Text or dash |
| Orders | Count of orders |
| Total purchase value | Sum of customer collectable amount of orders that are not Cancelled, Returned or Damaged |
| Last order date | Date |
| Actions | View, Edit, three-dot menu (Archive, Delete) |

### 6.2 Customer creation paths

1. **Automatic (main path):** from the Create Order form (7.4 B). The record is created when the order is saved.
2. **Manual:** **Add Customer** in the list opens a modal with Name\*, Primary phone\*, Alternative phone, Address\*, District\*, Additional address information. The same phone match dialog (6.3) runs when the phone is entered.

Several customers may have the same phone number. The system never blocks a duplicate phone; it only offers the match dialog. \[BP-28\]

### 6.3 Phone match dialog (shared component)

**Trigger.** When a phone number is complete (valid and on blur or after the last digit) in the order form or the customer modal. It searches the primary and alternative phone of active customers.

**If there are no matches:** nothing is shown; the user continues entering new customer data.

**If there are matches:** a dialog 'Customers found with this phone number' lists every match as a card with name, both phones, number of saved addresses (with the default address text), number of orders and last order date. Each card has **Use this customer**. Below the list is the button **Enter new data**.

- **Use this customer:** fills the customer fields and the address selector with the saved addresses.
- **Enter new data:** closes the dialog and leaves the fields empty for a new customer, even though the phone is the same.
- Closing the dialog with the X behaves like Enter new data. A link under the phone field, 'N customers found, review', reopens the dialog.

### 6.4 Customer Details

**Route:** /customers/:id. **Permission:** customers.view.

**Layout.** Header with name, phones and status; tabs: Overview, Addresses, Orders.

- **Overview:** contact information and purchase summary (orders count, total purchase value, average order value, last order date).
- **Addresses:** list of saved addresses (address, district, additional information, default flag). Actions: Add address, Edit, Set as default, Remove.
- **Orders:** table of the customer's orders (number, date, channel, status, total) linking to each order.

### 6.5 Edit Customer

**Permission:** customers.edit. A modal with name, phones and notes; addresses are managed in the Addresses tab. A note reads 'Changes do not affect past orders; each order keeps its own copy of the customer and address.' \[BP-29\]

### 6.6 Archive and Delete Customer

- A customer with order history can only be **archived** (hidden from the default list and from the match dialog; restorable by an administrator).
- A customer without order history can be **deleted** after a confirmation dialog.
- The Delete button is disabled with 'Has transaction history. Archive instead.' when history exists.

## 7. Orders

### 7.1 Order List

**Route:** /orders. **Permission:** orders.view. **Implements:** BP-30 to BP-48. This is the main operational screen.

**Layout.** Title 'Orders'; button **Create Order** (orders.create); summary indicators; quick status filters; flag chips; search; Filters; table with bulk bar; pagination.

**Summary indicators** (clickable, apply the status filter): Total orders, Pending, Pre-order, On Hold, Confirmed, Ready to Dispatch, Dispatched, Delivered, Partially Delivered, Return Processing, Returned, Damaged, Exchange Processing, Partially Exchanged, Exchanged, Cancelled. They show counts for the current search and filters except the status filter.

**Quick status filters:** a horizontally scrollable chip row: All plus one chip per internal status, each with a count.

**Flag chips** (toggle filters): Courier Sync Required, Line Resolution Needed, Courier conflict, Exchanged goods not received, Pending inspection.

**Search** matches order number, customer name, phone (primary or alternative), consignment ID and courier tracking code.

**Filters panel:** Date range; Internal status (multi-select); Courier status; Settlement status; Sales channel; Customer name; Phone; Courier; Store; Courier payment status (Pending/Unverified, Unpaid, Paid); Product or variant (name or SKU); Is exchange order (yes or no); Delivery district.

| Column | Content |
| --- | --- |
| Checkbox | Row selection |
| Order number | ORD-000123 as a link; an 'Exchange' chip links to the original order when the order is an exchange |
| Date | Order date |
| Customer | Name from the order snapshot |
| Phone | Primary phone from the snapshot |
| Channel | Facebook, In-store or Other |
| Store | Order store |
| Total amount | Customer collectable amount |
| Internal status | Badge (1.9) |
| Courier status | Courier badge or a dash |
| Settlement status | Settlement badge |
| Warnings | Small icons for open persistent warnings, with tooltips |
| Actions | See below |

**Row actions.** One contextual primary button by status: Pending shows Confirm; Confirmed shows Send to Courier; Ready to Dispatch shows Mark Dispatched; other statuses show View. The three-dot menu holds View, Edit, Place On Hold, Cancel, Change Status (administrators). Items appear only when the user has the permission and the order's status allows them; otherwise they are hidden or disabled with a reason (1.2).

### 7.2 Bulk Order Actions

Selecting rows shows a bar: 'N selected' with **Send to Courier** (orders.courier) and **Change Status** (opens the dialog below). Both validate every selected order first.

**Change Status dialog**

1. **Selected orders:** count.
2. **Target status:** a dropdown of statuses reachable by the workflow from the selected orders' current statuses (Appendix A of the policy). Administrators also see 'Any status (administrator override)', which switches the dialog to override mode and makes the reason mandatory.
3. **Reason:** shown and required when the target is On Hold, Cancelled or an override.
4. **Eligibility preview** (computed when the target is chosen): two counts, 'Eligible N' and 'Blocked N'. An expandable table lists blocked orders with the rule that blocks each (for example 'ORD-000118 is Dispatched; cancellation is not allowed' or 'ORD-000121 has insufficient stock for 2 variants'). Below it, a consequences summary: units to be reserved or released, courier calls to be made.
5. **Confirm button:** 'Apply to N eligible orders' (disabled if N is 0 or the reason is missing).

**Partial success.** Eligible orders are updated; blocked orders are left unchanged. A result dialog shows 'N updated, M failed' with an expandable list of failed orders and their reasons (and a Copy list button). Reasons entered are stored on every updated order and in activity history. \[BP-45\]

### 7.3 Order number and snapshots

Order lines store a snapshot of product title, variant label, SKU, list price and image reference at creation, so later catalog edits never change the order. The customer name, phones and address are also snapshots. \[BP-29\]

### 7.4 Create Order

**Route:** /orders/new. **Permission:** orders.create. A single page with sections A to F and a live summary panel (right side on desktop, a collapsible bar at the bottom on mobile). Local draft recovery applies (1.12). Buttons: Save, Save & Create Another, Cancel.

#### A. Order information

| Field | Rules |
| --- | --- |
| Sales channel\* | Facebook, In-store, Other. Default Facebook. |
| Order date\* | Defaults to now; cannot be in the future. |
| Store\* | Defaults to the active store; assigned stores only. Changing it re-checks availability of every line and lists lines that become short. \[BP-31\] |
| Internal note | Optional, max 500. |
| Courier note | Optional, max 250; hidden for In-store. |

Choosing **In-store** shows an information banner: 'In-store orders are marked Delivered, fully paid, and stock is deducted immediately. No courier is used.' It hides the courier note and delivery charge.

#### B. Customer

1. **Phone** is required for online orders and optional for In-store. When the number is complete the match dialog (6.3) opens if matches exist.
2. **Using an existing customer:** name and phones fill in (read-only here; an 'Edit customer' link opens the customer modal); an **Address** radio list shows the saved addresses, plus 'Use a new address'.
3. **New customer:** fields Name\*, Phone\*, Alternative phone, and address fields Address\*, District\*, Additional information. An information line reads 'A customer record will be created when you save this order.' There is no separate Create Customer step. \[BP-27\]
4. **In-store without a phone:** the section shows an optional Name and no address; the order is saved as a walk-in sale with no customer record.
5. The order saves a snapshot of the name, phones and address (7.3).

#### C. Product selection

The **Add Products** button opens the **order product picker**: a modal on desktop and a full-screen page on mobile.

**Layout of the picker, top to bottom**

1. **Selected-items panel** (always at the top, collapsible): each selected variant with image, product, attribute chips, a quantity stepper and a remove icon; total units. If the picker is closed and reopened, the previous selections and quantities are shown again.
2. **Search** (product name or SKU) and **Filters** (Category, Brand, Availability).
3. **Product list:** paginated (20 per page) base products with image, title, base SKU and a price range.
4. **Footer:** 'N items selected' and the **Done** button.

**Choosing a variant**

1. Expanding a product shows an ecommerce-style selector: for every attribute a row of value chips (for example Color: Black, White; Size: 38, 39, 40).
2. When a value is chosen for every attribute, the system resolves the one variant for that combination and shows its SKU, the unit price (the discount price, with the list price struck through when different), Available stock at the order's store, and an **Add** button. Combinations that do not exist or are inactive are disabled.
3. **Add** puts the variant in the selected-items panel with quantity 1. Adding an already selected variant increases its quantity instead of creating a second line.
4. A product with no attributes is added directly.
5. Stock hints under the variant: 'In stock (N)', 'Low (N)', 'Out of stock', and for staff a read-only line 'Other stores: Dhaka 5, Chattogram 2'.

**Availability rules** \[BP-34, BP-36\]

| Channel | Variant has stock | Variant out of stock or quantity above Available |
| --- | --- | --- |
| Online (Facebook, Other) | Selectable | Selectable, shown with a purple 'Pre-order' label; the order will become Pre-order |
| In-store | Selectable up to Available | Not selectable; the control is disabled with 'Out of stock' and the stepper stops at Available |

#### D. Order line items

Clicking Done fills an editable table:

| Column | Behaviour |
| --- | --- |
| Product | Image and title |
| Variant | Attribute chips |
| SKU | Read-only |
| Available | Available stock at the order's store (small grey text) |
| Quantity | Stepper, whole number 1 or more. Online lines above Available show a purple 'Pre-order, short by N' chip. |
| Unit price | Defaults to the variant's discount price when one exists, otherwise its selling price. Editable only with orders.edit\_price; cannot be negative. The list price is shown struck through when the unit price differs. \[BP-32\] |
| Line discount | Amount or percent toggle plus value |
| Line total | (Unit price times quantity) minus line discount |
| Remove | Trash icon |

The same variant never appears twice; the picker merges quantities.

#### E. Pricing and charges

| Field | Rules |
| --- | --- |
| Order discount | Toggle Fixed amount or Percentage, plus a value. Percentage is 0 to 100 and applies to the product amount after line discounts. A fixed amount cannot exceed that amount: 'Discount cannot exceed the product amount'. |
| Delivery charge | 0 or more. Hidden for In-store. |

There are no other customer charges. \[BP-33\]

**Live summary:** Gross product amount (units at the price charged), Line discounts, Order discount, Net product amount, Delivery charge, **Customer collectable amount**. Amounts are rounded to two decimals per line.

#### F. Review and create

For In-store orders, show **Amount Paid** in the review summary. It is automatically populated with the final customer collectable amount, is read-only, and full payment is mandatory. No partial-payment or outstanding-balance state exists. The saved `amountPaid` snapshot equals the order total.

On Save the system validates: customer and address (online), at least one line, quantities, prices and discounts, channel restrictions, and availability. Errors appear beside the fields and in a summary banner.

- **Online order with short lines:** a banner before saving says 'N lines exceed available stock. The order will be created as Pre-order and cannot be confirmed until stock is available.'
- **In-store order:** a confirmation dialog says 'This order will be marked Delivered and stock will be deducted from \<Store> now.' with the list of units.
- **Result status:** online orders start as Pending (all lines available) or Pre-order; In-store orders are Delivered and fully paid with stock deducted and cost snapshots stored; no courier workflow follows. \[BP-34, BP-36\]
- Toast: 'Order ORD-000123 created'. Save returns to the order list; Save & Create Another opens a blank form with the same channel and store.

### 7.5 Order Details

**Route:** /orders/:id. **Permission:** orders.view.

**Header.** Order number, order date, store, channel, customer name (link), and three badges labelled **Internal**, **Courier** and **Settlement** so they are never confused. Exchange orders show 'Exchange of ORD-000100' (link). Beneath the header, the persistent warning strip lists open warnings (1.8).

**Main content tabs**

| Tab | Content |
| --- | --- |
| Items | Line table with per-line delivery status (below) |
| Customer & Delivery | Snapshot of customer and address, internal and courier notes, delivery charge |
| Financial Summary | Gross product amount, line discounts, order discount, net product amount, delivery charge, customer collectable, Amount Paid (In-store orders), collected amount, courier deductions (delivery, COD, other), refunds (section 11), product cost (costs.view), profit or loss (reports.profit) |
| Returns & Exchanges | Return and exchange history for this order (sections 9 and 10) |
| Related Orders | Original order and exchange orders with their statuses and links |
| Activity History | Chronological actions with user, time, reason and before and after values |

**Side panel (right on desktop, stacked on mobile)**

1. **Workflow actions:** the buttons in 7.6 for the current status.
2. **Financial summary:** Customer collectable, Collected, Refunded.
3. **Courier information:** provider, consignment ID, tracking link, courier status, last update time, collected amount, courier delivery charge, COD charge, payment link.
4. **Important warnings** (repeats the strip with action links).
5. **Status history:** a timeline of internal status changes with user, time and reason.

**Items tab, per-line delivery status.** Before dispatch the Status column shows a dash because lines follow the order. After dispatch each line shows its own badge (Dispatched, Delivered, Return Processing, Returned, Exchange Processing, Exchanged) and, for returned lines, an inspection badge (Pending, Restocked, Damaged). Each line has an actions menu; every line is updated independently and the order status is re-derived by Policy BP-48 after each change. \[BP-47, BP-48\]

| Line status | Line actions (permission orders.line\_status unless noted) |
| --- | --- |
| Dispatched | Mark Delivered, Start Return |
| Delivered | Start Return, Start Exchange (exchanges.manage), Record Refund (refunds.record) |
| Return Processing | Mark Returned (parcel received) |
| Returned | Inspect (returns.inspect), shown while inspection is Pending |
| Exchange Processing | Receive Exchanged Goods, View exchange order |
| Exchanged | Receive Exchanged Goods (if not yet received), View exchange order |
| Any | Change line status (administrators, override dialog 7.6) |

Partial quantities split the line first (9.2).

**Line Resolution Needed.** After a courier Partially Delivered event a banner reads 'The courier reported a partial delivery but not which items. Set the outcome for each line.' Each unresolved line shows two inline buttons, **Delivered** and **Return Processing**. The flag clears when no line remains Dispatched.

### 7.6 Workflow actions and dialogs

| Current status | Buttons shown |
| --- | --- |
| Pending | Confirm Order, Place On Hold, Cancel Order, Edit |
| Pre-order | Move to Pending, Cancel Order, Edit |
| Confirmed | Send to Courier, Place On Hold, Cancel Order, Edit |
| On Hold | Release Hold, Cancel Order, Edit |
| Ready to Dispatch | Mark Dispatched, Move Back to Confirmed, Cancel Order, Edit |
| Dispatched and later | Line actions (7.5); Edit (administrators only) |
| Any status | Change Status (administrators) |

**Confirm Order** (orders.confirm). Validates Available stock at the order's store for every line. Success: stock is reserved, Available decreases and the status becomes Confirmed (toast 'Order confirmed, stock reserved'). Failure: a dialog titled 'Cannot confirm order' lists each unavailable variant with Required, Available and Short by, and the confirmation is blocked. Users with orders.stock\_override see an extra **Override and confirm** button that asks for a reason and a confirmation, records the override and shows the negative-stock warning. Pre-order orders never show Confirm Order. \[BP-37\]

**Move to Pending** (Pre-order only). Always a manual click. Validates that every line is now available; otherwise the dialog lists shortages and suggests 'Remove unavailable variants or wait for stock.' \[BP-35\]

**Place On Hold** (orders.hold). Confirmation dialog with a mandatory reason and the consequence text 'Any stock reserved for this order will be released.' Result: On Hold. \[BP-40\]

**Release Hold.** Confirmation dialog: 'The order returns to Pending and must be confirmed again with a fresh stock check.'

**Cancel Order** (orders.cancel). Confirmation with a mandatory reason. Consequences listed: reservations released; for Ready to Dispatch, 'We will try to cancel the consignment at the courier'; if that fails the order is cancelled and flagged Courier Sync Required. \[BP-44\]

**Move Back to Confirmed** (Ready to Dispatch). Mandatory reason; attempts to withdraw the courier record; failure flags Courier Sync Required. \[BP-53\]

**Send to Courier** and **Mark Dispatched:** see section 8.

**Change Status (administrator override)** (`orders.status_override`). The dialog shows Current status (read-only), Target status (any internal status), and Reason (required). Before confirmation, the server generates a line-by-line **Stock and operational effects preview** showing current and target status, current and target inventory state (None, Reserved, Deducted), exact On-hand and Reserved movements, negative-stock consequences, and any courier/financial warnings. The preview explicitly warns: 'This bypasses the normal workflow and may not represent a physical event. Courier status, settlement, refunds, delivery, return and inspection records will not be changed automatically.' Administrators may still proceed to any target status after acknowledging the warning. The red **Apply override** button applies only the previewed status and inventory effects. If the order version or stock changes before confirmation, the preview expires and must be regenerated. Pending Inspection and Damaged buckets are never automatically changed. The action is logged with the reason and before/after values. The same dialog is used for a line (Change line status). [BP-45]

### 7.7 Edit Order

**Route:** /orders/:id/edit. **Permission:** orders.edit (and orders.edit\_after\_dispatch after dispatch). The create form is reused with the order's saved values. Editable fields depend on status.

| Order status | Rules |
| --- | --- |
| Pending, Pre-order, On Hold | Customer, address, store, lines, quantities, prices, discounts, delivery charge and notes are editable. No reservation exists, so nothing is recalculated. A Pending order edited to include unavailable lines becomes Pre-order; a Pre-order stays Pre-order until staff use Move to Pending. |
| Confirmed | Same fields. On Save the system releases the old reservation, validates the new quantities and reserves them. A banner above the buttons previews 'Release 2, reserve 3 at Dhaka Store'. Insufficient stock blocks the save and lists shortages; users with orders.stock\_override may override with a reason. \[BP-38\] |
| Ready to Dispatch | Same as Confirmed, followed by an automatic courier update. A progress message shows 'Updating courier...'. If it succeeds, the toast says so. If it fails: a persistent warning 'Courier Sync Required' is added, the user is notified, and the order is flagged. The warning offers **Retry courier sync** and **Mark as resolved manually** (requires a note). The system never assumes the courier was updated. |
| Dispatched and later | Only administrators. A banner reads 'This order has been dispatched. Changes need a reason and may affect stock and courier records.' On Save a confirmation dialog requires a reason and previews consequences. Added quantities may be deducted through an explicit correction and use current Average Cost for the added quantity snapshot. Reducing/removing a line never automatically restores stock to sellable On-hand. If goods physically return, staff must use Start Return, Mark Returned and Inspection. Delivered, returned, inspected, exchanged and damaged history is preserved. Courier updates are attempted where supported, but failure creates Courier Sync Required and is never treated as success. \[BP-39\] |

The customer and address of an existing order can be changed by selecting another saved address or entering a new one; the order's snapshot updates, the customer master does not.

All edits are written to the order's activity history with before and after values.

## 8. Courier Operations

There is no separate courier area. Courier actions live on orders and payments. Provider settings are in General Settings, Courier tab (14.5). **Implements:** BP-49 to BP-53.

### 8.1 Send to Courier

**Where:** order details (single) and the order list bulk bar. **Permission:** orders.courier. **Eligible orders:** online orders in Confirmed status. In-store orders never show this action.

**Single order dialog**

- Shows the provider (a dropdown only if more than one provider is active), recipient name, phone, address and district, COD amount (the customer collectable amount) and the courier note.
- Pre-checks run before sending: valid phone, address present, COD amount 0 or more. Failures appear as a list in the dialog and the **Send** button stays disabled.
- **Send:** shows a spinner, calls the provider, and on success stores the consignment ID, tracking code and returned data, sets the status to **Ready to Dispatch**, and shows the toast 'Sent to courier. Consignment 12345'.
- **On failure:** the dialog stays open with the courier's specific reason (for example 'Invalid phone number'). The order remains Confirmed. The user can fix the order and retry. Nothing is stored for a failed submission except the activity entry.

**Bulk:** choosing Send to Courier opens the bulk dialog (7.2 pattern): selected count, provider, an eligibility preview (eligible and blocked orders with reasons such as 'Not Confirmed' or 'In-store order'), and the button 'Send N orders'. Each order is submitted independently; the result dialog lists successes and failures with the courier's reason for each failure.

### 8.2 Mark Dispatched

**Where:** order details and the row button for Ready to Dispatch orders; also possible through bulk Change Status. **Permission:** orders.dispatch.

Confirmation dialog: 'Confirm only when the courier has physically received the parcel. Stock will be deducted from \<Store> On-hand and the reservation released. Partial dispatch is not possible.' On confirmation: On-hand is reduced, the reservation released, the cost snapshot stored on every line, all lines become Dispatched and the order becomes Dispatched. \[BP-52\]

### 8.3 Courier updates (webhooks)

Webhooks are processed automatically. Staff see their results in these places: the **Courier information** side panel, a **Courier events** drawer (list of received events with time, courier status, and the result Processed, Duplicate or Conflict), and the order's activity history (entries are attributed to 'System').

| Event received | Order state at that moment | What the UI shows |
| --- | --- | --- |
| Any event | Any | Courier status badge, collected amount, delivery charge, COD charge and consignment data are updated. |
| Delivered | Dispatched | Order and all lines become Delivered. Activity: 'Marked Delivered by courier update'. |
| Delivered | Ready to Dispatch | The system performs the dispatch first (stock deducted, reservation released, cost snapshot) and then marks Delivered. A blue banner on the order says 'Dispatched automatically because the courier reported Delivered.' Both steps appear in activity history. |
| Partially Delivered | Dispatched or Ready to Dispatch (auto-dispatched first if needed) | Order becomes Partially Delivered and the **Line Resolution Needed** warning appears (7.5). |
| Delivered or Partially Delivered | Any other status (Pending, On Hold, Cancelled, Returned and so on) | Internal status is unchanged. Warning **Courier status conflict**: 'Courier reported \<status> but the order is \<internal status>. Review and update the order.' with the action **Mark as reviewed** (requires a note). Administrators can use Change Status. |
| Any other courier status | Any | Courier badge only. Internal status never changes. |
| Duplicate event | Any | Ignored; listed as Duplicate in the events drawer; no stock or money effect. \[BP-73\] |

### 8.4 Courier Sync Required

When an automatic courier update, cancellation or withdrawal fails (7.6, 7.7), the order shows a persistent amber warning and appears under the flag chip **Courier Sync Required**, in the Overview alerts, and in the user's notifications. The warning offers **Retry courier sync** and **Mark as resolved manually** (requires a note describing what was done at the courier). Resolving clears the flag and writes an activity entry.

## 9. Returns

**Permission:** returns.manage for starting and receiving returns; returns.inspect for inspection. **Implements:** BP-14, BP-54 to BP-58. All return work happens inside the original order page.

### 9.1 Start a return

- **Line level:** the Start Return action in a line menu.
- **Order level:** the **Return Entire Order** button in the side panel, visible when the order has Dispatched or Delivered lines.

The **Start Return** modal lists eligible lines (Dispatched or Delivered) with a checkbox, product, variant, available quantity and a **Quantity to return** stepper (default: full quantity; order-level starts with every line checked). Fields: **Reason**\* (Customer rejected, Wrong size, Defective, Wrong item, Courier return or not received, Other) and **Note** (required when Reason is Other).

On confirm the selected lines become **Return Processing**, the toast confirms, and the order status is re-derived (7.5). Lines that were never delivered are treated as undelivered returns for profit purposes (Policy Appendix C).

### 9.2 Partial quantities

If the quantity is less than the line quantity, the dialog says 'This line will be split: 1 unit stays Delivered and 1 unit moves to Return Processing.' After confirmation the original line shows the kept quantity and a new line is created with the returned quantity, labelled 'Split from line 2'. Price, discount share and cost snapshot are divided proportionally. Every line always holds a single status. \[BP-55\]

### 9.3 Mark Returned

When the parcel is physically received, the **Mark Returned** action on a Return Processing line (or several selected lines) opens a dialog with the received date and a confirmation: 'N units will be added to Pending Inspection at \<Store>. They are not available for sale until inspected.' The line becomes **Returned** with inspection status **Pending**, the persistent warning 'Pending inspection' appears, and a movement of type Return Receipt is recorded at the order's store. No location is chosen. \[BP-56\]

### 9.4 Inspection

**Entry points:** the Inspect action on a returned line, the flag filter 'Pending inspection' in the order list, and the Inventory quick filter 'Pending inspection'.

The **Inspect** dialog shows each pending line with two quantity inputs, **Restocked** and **Damaged**, which must sum to the pending quantity. A Note field is optional. If the quantities differ the line is split (9.2) so each part carries one outcome.

Confirmation text: 'Restocked units move to On-hand at \<Store> and become available. Damaged units move to Damaged stock and are not sellable. This cannot be undone.' Effects: Restocked, Pending Inspection decreases and On-hand increases, and the line's product cost is reversed in profit; Damaged, Pending Inspection decreases and Damaged stock increases, and the cost stays as a loss. When every returned line has been inspected as Damaged the order becomes **Damaged** (otherwise **Returned**). \[BP-57, BP-58\]

### 9.5 Returns & Exchanges tab

A table per order: line, quantity, reason, note, started by and date, received date, inspection outcome, inspected by and date. It also lists exchange events (section 10).

## 10. Exchanges

**Permission:** exchanges.manage. **Implements:** BP-59 to BP-62. An exchange is an ordinary new order linked to the original order.

### 10.1 Select original items for exchange

From the original order detail page, staff click **Exchange**. A dialog opens and lists only eligible **Delivered** line items, showing product, variant, SKU, delivered quantity and quantity still eligible for exchange. Staff can select one or more lines and specify a quantity for each. A partially selected line is split so that the selected quantity has its own line record and the remaining quantity retains its prior Delivered state. Staff click **Next** to continue.

The dialog prevents selecting quantities already in Exchange Processing or Exchanged, and the server revalidates eligibility at submission to prevent two staff members exchanging the same quantity.

### 10.2 Create the exchange order

After Next, the normal prefilled **Create Order** form opens. It behaves like the standard order creation form (7.4), with these initial values and additional data:

- A banner identifies the original order, for example **Exchange for ORD-000100**, with a link to its detail page.
- Channel, store, customer and address are prefilled from the original order; staff may edit them subject to normal permissions and validation.
- The selected original line items and quantities appear in a read-only **Items being exchanged** panel for reference. Staff cannot change the selection on this form; they must return to the selection dialog.
- Staff select the new products and variants using the normal product picker and set quantities, prices, discounts and delivery charge using normal pricing rules.
- The exchange order is linked to the original order and the exact selected original line quantities. There is no item-to-item mapping between old and new products.
- The selected original line quantities become **Exchange Processing** only when the new exchange order is successfully created. If order creation fails, the original lines remain Delivered (or are restored to Delivered) and no orphan exchange relationship remains.
- The new order is otherwise a normal order and follows the standard Pending/Pre-order, Confirmed, courier, dispatch, delivery, return and cancellation workflows. An In-store exchange is marked Delivered immediately and stock is deducted as usual.
- The exchange order's COD/customer collectable amount is calculated only from the newly selected products, their normal prices/discounts and applicable delivery charge. The value of the original items is not deducted or credited. No automatic refund or exchange offset is created.

After clicking **Create Order**, show the new order number and a link to both the new order and the original order.

### 10.3 Receive Exchanged Goods

On Exchange Processing and Exchanged lines the **Receive Exchanged Goods** action opens a dialog (quantity, received date). Confirming adds the units to **Pending Inspection** at the original order's store, then inspection follows (9.4). Until done, the warning 'Exchanged goods not received' stays on the order. It never blocks the exchange from completing. \[BP-61\]

### 10.4 Completion and cancellation

- When the exchange order becomes **Delivered**, the linked original lines become **Exchanged** and the original order shows Exchanged or Partially Exchanged (7.5 derivation).
- When the exchange order is **Cancelled** before delivery, the linked original line quantities return to **Delivered**. If original goods were already received, an administrator must resolve the receipt first. A dedicated **Reverse goods receipt** action is available only while the received units remain in Pending Inspection; after inspection, use an audited inventory correction. \[BP-62\]
- An exchange order can itself be returned or exchanged using the same flows.

### 10.5 Related Orders tab

- **On the original order:** each exchange order (number, status, date, covered lines) and the exchange status per line.
- **On an exchange order:** a link to the original order and the original lines it covers.
- Both pages show the relationship in the header chip and in the activity history.

## 11. Refunds

**Permissions:** refunds.record to add; refunds.manage to edit or delete; refunds.override to exceed the collected amount. **Implements:** BP-67, BP-69. Refunds are stored on an order and are deducted when profit is calculated.

### 11.1 Refund panel

In the order's **Financial Summary** tab: a card with Collected, Refunded and Refundable remaining, and a table of refunds (date, amount, method, reason, linked line, recorded by, actions). The **Record Refund** button appears when the order has at least one delivered line or is an In-store order.

### 11.2 Record Refund modal

| Field | Rules |
| --- | --- |
| Amount\* | Greater than 0. |
| Date\* | Defaults to today; not in the future. |
| Method\* | Cash, bKash, Nagad, Bank transfer, Other (list managed in General Settings). |
| Reason\* | Select (Returned item, Price adjustment, Exchange settlement, Other) plus a note (required for Other). |
| Linked line | Optional dropdown of the order's delivered lines. |

**Limit:** total refunds cannot exceed the collected amount (courier-collected amount when known; otherwise the customer collectable amount; for In-store, the amount paid). Exceeding shows 'Refund exceeds the collected amount (remaining ৳X)'. Users with refunds.override see an **Override limit** checkbox that requires a reason.

Confirmation dialog: 'Record a refund of ৳X? This reduces profit for this order.' Success: toast, activity entry, and profit recalculated.

### 11.3 Edit and delete

refunds.manage users can edit or delete a refund; both require a reason and are logged.

### 11.4 Exchanges and refunds

An exchange does not create a refund or credit automatically. The new exchange order COD is based only on its new products and normal pricing. If money is separately returned to the customer, staff record a refund on the relevant order. \[BP-60\]

## 12. Courier Payments

**Implements:** BP-63 to BP-66.

When a payment covers multiple orders, show per-consignment deductions on the relevant orders. If the provider supplies only aggregate payment-level deductions, keep them at payment level and show an **Unallocated deductions** amount. Staff with `payments.match` may allocate an amount to a specific order with a reason. Never copy the full aggregate deduction to every associated order.

### 12.1 Payment List

**Route:** /payments. **Permission:** payments.view. Buttons: **Sync Payments** (payments.sync) and **Add Payment** (payments.create). Search: payment ID, order number, consignment ID. Quick filters: All, Unverified, Unpaid, Paid, With warnings.

**Filters:** Status, Payment method, Created date, Paid date, Courier, Matching (matched or has unmatched), Discrepancy.

| Column | Content |
| --- | --- |
| Payment ID | Courier payment ID, link |
| Amount | Payment amount |
| Payment method | As reported |
| Due bills | Amount |
| Paid bills | Amount |
| Charges | Courier charges |
| Status | Pending/Unverified, Unpaid or Paid |
| Created date | Date |
| Paid date | Date or dash |
| Orders | Count of associated orders |
| Warnings | Chips: Unmatched, Discrepancy, Unverified |
| Actions | View, Match Orders, Verify (for Unverified) |

### 12.2 Sync Payments

Clicking **Sync Payments** requests available payments from the provider. A progress dialog shows while it runs. Already imported payments are updated, never duplicated. The result dialog shows four counts: **New**, **Updated**, **Unmatched** (payments with unmatched references) and **Failed**; failed items expand to show reasons. A courier API outage shows an error banner and imports nothing.

### 12.3 Add Payment manually

**Add Payment** opens a modal: Payment ID\* (and a courier select if more than one provider is active). On Save the system tries to retrieve the payment from the courier API. Success: the payment is saved with its data and matched orders. Failure: it is saved as **Pending/Unverified** with the warning 'Could not verify with the courier. You can verify it later.' The Verify action retries retrieval. \[BP-63\]

### 12.4 Payment Details

**Route:** /payments/:id. **Layout.** Header with payment ID, status, method and courier. Cards: Payment amount; Courier charges and deductions (delivery, COD, other); Due bills; Paid bills; Discrepancy (expected total of order collected amounts versus the payment amount, red when different). Persistent warnings strip.

Three tables/sections:

1. **Associated orders:** searchable and expandable; columns Order number (link), Customer, Collectable amount, Courier-collected amount, Difference (highlighted red when not zero), consignment-level charges, Matched by (Automatic or Manual), Action (Replace association, Remove).
2. **Unmatched records:** courier references that matched no order, each with a **Match to order** action.
3. **Deduction allocation:** when only aggregate payment-level deductions are supplied, show total deductions, allocated amount, and Unallocated amount. Users with `payments.match` can allocate an amount to an associated order through a dialog requiring amount and reason. The allocation cannot exceed the remaining unallocated amount.

### 12.5 Match Orders

Automatic matching runs on sync and on manual add using the courier references (consignment ID and invoice reference). Staff can also click **Match Orders**, search an order (number, phone, consignment ID) and assign it to a payment record.

If the chosen order already belongs to another active payment, a dialog warns 'ORD-000123 is already linked to payment 98765. Replace the existing association?' with **Keep existing** and **Replace**. Replacing requires explicit confirmation. The previous association becomes inactive but remains visible in association history with its date, actor and reason; the new association becomes active. \[BP-65\]

Amount differences never block matching. They show a red 'Differs by ৳X' chip and a persistent warning on both the payment and the order.

### 12.6 What propagates to the order

After association the order shows collected amount, courier delivery charge, COD charge, order-specific other deductions, payment link and payment status. Aggregate deductions remain on the payment until allocated; the payment page shows the unallocated balance. The **Settlement** badge becomes In Payment while the payment is not Paid and Settled when it is Paid; In-store orders show Not Applicable. Settlement status never changes the internal status or courier status. \[BP-66\]

## 13. Reports

**Route:** /reports. **Permission:** reports.view (profit and loss needs reports.profit; exports need reports.export). **Implements:** BP-71, BP-72.

**Layout.** A left list of report categories (a dropdown on mobile) and a main area with a filter bar, an optional chart and a table with a totals row. Every report has a date range (presets Today, Last 7 days, Last 30 days, This month, Last month, Custom), a Store filter (All my stores or one) and the extra filters listed below. Rows drill down to the filtered list (orders, purchases, inventory). **Export** (CSV or Excel) respects the current filters; very large exports run in the background and notify the user when ready.

Sales figures show two columns where relevant: **Net sales (realised)** (Policy Appendix C) and **Customer collectable (ordered)**, and reports label **Collected** and **Settled** amounts separately so sales revenue is never confused with courier settlement. \[BP-69\]

| Category | Report | Main columns | Extra filters |
| --- | --- | --- | --- |
| Sales | Sales by date | Date, orders, units, gross, discounts, net sales, delivery charges | Channel |
| Sales | Sales by channel | Channel, orders, units, net sales, average order value | None |
| Sales | Sales by product | Product, units, net sales, discounts | Category, Brand |
| Sales | Sales by variant | SKU, attributes, units, net sales | Category, Brand |
| Sales | Discounts | Order, line discounts, order discount, total (manual discounts only) | Channel |
| Sales | Order totals | Order number, date, status, collectable, collected | Status, Channel |
| Inventory | Current stock | Variant, On-hand, Reserved, Available, Pending Inspection, Damaged | Category, Stock status |
| Inventory | Stock by store | Variant by store columns | Store |
| Inventory | Stock movement | Variant, opening, in, out, closing for the period | Movement type, Store |
| Inventory | Low stock | Variant, Available, threshold | Store |
| Inventory | Inventory valuation | Variant, quantities, Average Cost, value; In Transit as its own line; Damaged excluded | Store, Category |
| Purchases | Purchases by supplier | Supplier, purchases, ordered, received, value | Supplier |
| Purchases | Purchase quantities and received quantities | Purchase, ordered, received, remaining | Status |
| Purchases | Purchase costs | Variant, batches, actual unit cost, quantity, value | Supplier |
| Courier | Orders by courier | Courier, orders by status | Courier |
| Courier | Delivery and return performance | Delivered, Partially Delivered and Returned counts and percentages, average days from dispatch to delivery | Courier |
| Courier | Courier charges | Delivery, COD, other deductions by courier | Courier |
| Courier | Payment reconciliation | Payment, orders, collected, charges, differences, unmatched | Payment status |
| Returns and exchanges | Returned quantities | Product, returned, restocked, damaged, pending inspection, reason | Reason |
| Returns and exchanges | Exchanges | Exchange orders, original order, status, completion | Status |
| Profit and loss | Profit and loss | Gross sales (realised), discounts, net sales, delivery charges, collected amounts, product costs, courier deductions, refunds, profit or loss | Group by Day, Month, Channel or Order |

Profit and loss follows Policy BP-69 and Appendix C. Lines of orders not yet settled make the figure **Provisional** (tag shown). An order-level view lists each order with all components.

## 14. Administration

### 14.1 Users

**Route:** /admin/users. **Permission:** users.manage. **Implements:** BP-02, BP-03.

**List:** search (name, email or username); filters Role, Store, Status; columns Name, Email or username, Role, Assigned stores, Status, Last activity, Actions. Button **Add User**.

**User form (drawer):** Name\*, Email or username\* (unique), Phone, Role\*, Assigned stores\* (multi-select with one marked Primary), Employee (optional link), Status (Active or Inactive). Access setup: **Send invitation** or **Set temporary password** (the user must change it at first sign-in), depending on the authentication setup.

**Actions:** Edit, Activate or Deactivate, Reset password, Sign out everywhere. Rules: users with historical activity are never hard-deleted (they can be deactivated); a user without activity may be deleted after confirmation; the last active administrator cannot be deactivated; users cannot change their own role.

### 14.2 Roles and Permissions

**Route:** /admin/roles. **Permission:** roles.manage.

**List:** Role name, Description, Users (count), Type (System or Custom). **Add Role** and **Duplicate** are available. The Administrator role is fixed and cannot be edited or deleted. A role with assigned users cannot be deleted.

**Role page:** Name\*, Description, and a **permission matrix**: one row per module (Products, Inventory, Transfers, Purchases, Suppliers, Customers, Orders, Payments, Reports, Users, Roles, Employees, Catalog Settings, General Settings, Activity) with View, Create, Edit and Delete or Archive columns, a row-level Select all, and a **Special permissions** section of checkboxes (Appendix A): Manual status override, Stock and negative-stock override, Edit after dispatch, Edit unit price, Receive above ordered quantity, Refund above collected amount, View costs, View profit, Export. Changes apply on the user's next request. \[BP-03\]

### 14.3 Employees

**Route:** /admin/employees. **Permission:** employees.manage. A simple directory: list columns Name, Phone, Designation, Employment status, Linked user, Actions. Modal fields: Name\*, Phone, Email, Address, Designation, Join date, Employment status (Active or Left), Linked user (optional). No attendance, no payroll. \[BP-04\]

### 14.4 Catalog Settings

See 3.5 to 3.7 (Attributes, Categories, Brands).

### 14.5 General Settings

**Route:** /settings/general. **Permission:** settings.manage. Tabbed page; each tab has its own Save button and a toast on success. Secrets are shown masked.

| Tab | Contents |
| --- | --- |
| Business | Business name, address, phone, email, logo |
| Stores | List of stores and warehouses with **Add Store**. Fields: Name\*, Code\* (unique), Type (Store or Warehouse), Address, Phone, Status. A store with stock or history cannot be deleted, only deactivated. At least one store must stay active. |
| Localisation | Currency BDT and timezone Asia/Dhaka (fixed, displayed), date format (selectable), number format |
| Inventory | Global low-stock threshold; list of adjustment reasons (add, rename, deactivate) |
| Orders and finance | Order attention threshold in hours (default 24); lists of refund methods and refund reasons |
| Courier | One block per provider (Steadfast first): Active toggle, Default toggle, API key, API secret, base URL, **webhook URL** (read-only with a Copy button) and webhook secret; **Test connection** button; a recent events log showing received webhooks and processing failures. New providers appear here without changing order screens. \[BP-50\] |

### 14.6 Activity History

**Route:** /activity. **Permission:** activity.view. **Implements:** BP-03, BP-45.

Read-only table (no edit or delete for anyone). Columns: Date and time, User, Action, Module, Record reference (link), Reason (where one was required). Filters: User, Module, Action type, Date range, Record reference. A row opens a drawer showing before and after values and the full reason. Recorded actions include overrides, reasons, status changes, stock changes, refunds, courier actions, permission-denied attempts and system actions (shown as 'System').

## 15. Message Catalogue

Use these texts so wording stays consistent. Angle brackets are placeholders.

| Type | Message |
| --- | --- |
| Field | Product title is required. |
| Field | SKU already exists. |
| Field | Slug already exists. |
| Field | Invalid phone number. |
| Field | Quantity must be greater than zero. |
| Field | Discount cannot exceed the product amount. |
| Field | Invalid image URL. |
| Field | Actual unit cost is required. |
| Field | Exceeds remaining quantity (\<N>). |
| Field | Source and destination must be different. |
| Banner | Unable to save the \<record>. Your entries were kept. Please try again. |
| Banner | Inventory validation failed: \<variant> needs \<N>, available \<M>. |
| Banner | Courier synchronisation failed. Retry or resolve manually. |
| Banner | Payment verification is unavailable. The payment was saved as Unverified. |
| Banner | This record was changed by \<user> at \<time>. Reload to see the latest version. |
| Toast | \<Record> created successfully. |
| Toast | Order \<number> updated successfully. |
| Toast | Inventory adjustment completed. |
| Toast | Stock received. |
| Toast | Payment synchronised. |
| Dialog | Cancel order \<number>? Reserved stock will be released. |
| Dialog | You do not have permission to \<action>. |
| Warning | Courier status conflict: courier reported \<status> but the order is \<internal status>. |
| Warning | Pre-order cannot be confirmed until stock is available. |
| Warning | Inventory is below zero for \<SKU> at \<Store>. |
| Warning | Pending inspection: \<N> units are not available for sale. |
| Empty | No results match your filters. |

## Appendix A: Permission Keys

| Module | Keys |
| --- | --- |
| Products | products.view, products.create, products.edit, products.archive, products.restore, products.delete |
| Costs | costs.view (Purchase Cost, Average Cost, valuation) |
| Catalog settings | catalog\_settings.manage |
| Inventory | inventory.view, inventory.adjust, inventory.override (admin) |
| Transfers | transfers.view, transfers.create (includes Confirm & Send), transfers.receive |
| Purchasing | purchases.view, purchases.create, purchases.edit, purchases.cancel, purchases.receive, purchases.receive\_over (admin) |
| Suppliers | suppliers.view, suppliers.manage |
| Customers | customers.view, customers.create, customers.edit, customers.archive, customers.restore, customers.delete |
| Orders | orders.view, orders.create, orders.edit, orders.edit\_price, orders.confirm, orders.hold, orders.cancel, orders.courier, orders.dispatch, orders.line\_status, orders.status\_override (admin), orders.edit\_after\_dispatch (admin), orders.stock\_override (admin) |
| Returns and exchanges | returns.manage, returns.inspect, exchanges.manage, exchanges.goods_receipt_override (admin) |
| Refunds | refunds.record, refunds.manage, refunds.override (admin) |
| Payments | payments.view, payments.sync, payments.create, payments.match |
| Reports | reports.view, reports.export, reports.profit |
| Administration | users.manage, roles.manage, employees.manage, settings.manage, activity.view |

Every key can be granted to any custom role; keys marked admin are given only to the Administrator role by default. Each user also has assigned stores (1.3).

## Appendix B: Traceability (Policy to UI)

| Policy rules | UI sections |
| --- | --- |
| BP-01, BP-02, BP-31 (stores, assignment) | 1.3, 14.1, 14.5 |
| BP-03, BP-04 (users, employees, activity) | 14.1 to 14.3, 14.6 |
| BP-05 to BP-08 (catalog) | 3.1 to 3.7 |
| BP-09 to BP-16 (inventory) | 4.1 to 4.4 |
| BP-17 (transfers) | 4.5 |
| BP-18 to BP-21 (costing) | 3.2 B, 3.3, 5.5 |
| BP-22 to BP-26 (purchasing) | 5.1 to 5.6 |
| BP-27 to BP-29 (customers) | 6.1 to 6.6, 7.4 B |
| BP-30 to BP-40 (orders) | 7.1 to 7.7 |
| BP-41 to BP-48 (statuses) | 1.9, 7.2, 7.5, 7.6 |
| BP-49 to BP-53 (courier) | 8.1 to 8.4 |
| BP-54 to BP-58 (returns) | 9.1 to 9.5 |
| BP-59 to BP-62 (exchanges) | 10.1 to 10.5 |
| BP-63 to BP-66 (courier payments) | 12.1 to 12.6 |
| BP-67 to BP-70 (refunds and finance) | 7.5 Financial Summary, 11.1 to 11.4, 13 |
| BP-71, BP-72 (dashboard and reports) | 2, 13 |
| BP-73 to BP-75 (system rules) | 1.10, 1.12, 1.13 |

## Appendix C: Fixed UI Behaviour Rules

1. Variant low-stock threshold is optional; blank inherits the global threshold.
2. Exchange orders are linked to the original order and selected original line quantities. There is no old-to-new product mapping.
3. Exchange order COD is calculated from the new products and normal order pricing only; no original-item value is deducted.
4. Post-dispatch edits never automatically return reduced/removed quantities to sellable On-hand. Physical returns use the return and inspection workflow.
5. Archived products restore as Inactive until explicitly activated.
6. Existing order snapshots never change when customer or catalog master data changes.
7. Customers may be created manually or automatically through the same phone-match flow; phone is not unique.
8. Adjustment, refund, return and other reason lists ship with defaults and are editable in General Settings.
9. In-store orders are fully paid at creation; Amount Paid is a read-only snapshot equal to the final total.
10. Administrators may override any order or line status only after reviewing a server-generated stock and operational preview and acknowledging warnings.

## Appendix D: Suggested Implementation Order

1. Foundations: authentication, users, roles, permissions, stores, general settings, activity log, status badges and shared list, form and dialog components.
2. Catalog: attributes, categories, brands, products and variants, images.
3. Inventory: stock buckets, movement ledger, adjustments, transfers.
4. Purchasing and costing: suppliers, purchases, receiving, Average Cost calculation.
5. Customers and orders: customer match dialog, order create and picker, workflow actions, edit rules, status derivation, in-store orders.
6. Courier: submission, dispatch, webhook processing and conflict handling.
7. Returns, exchanges and refunds.
8. Courier payments and settlement.
9. Overview and reports, including profit and loss.

**End of UI Flow & User Journey Specification**
