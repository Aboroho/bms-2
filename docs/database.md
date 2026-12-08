# Database Implementation Guide

**Application:** Shoes & Bags Business Management System\
**File:** `database.md`\
**Database platform:** MySQL (InnoDB), one application database\
**Application timezone:** Asia/Dhaka\
**Currency:** BDT

------------------------------------------------------------------------

## 1. Purpose and implementation boundaries

This document defines the relational database design required to
implement the application. It describes the tables, columns, primary and
foreign keys, indexes, relationships, transaction boundaries, and the
purpose of each data group.

The database must support the business rules and workflows in
`policy.md`, the screens and user journeys in `uiflow.md`, and the API
contract in `api.md`. These four documents should be implemented as one
specification.

### 1.1 Hosting assumptions

-   Deploy to the existing MySQL database supplied by Hostinger Business
    Hosting.
-   Use **one database only**. Do not require the application to create
    databases dynamically or create a database through a URL.
-   Run schema migrations against the database that the hosting control
    panel has already provisioned.
-   Use InnoDB for every transactional table.
-   Use `utf8mb4` with `utf8mb4_unicode_ci` (or a compatible `utf8mb4`
    collation supported by the installed MySQL version).
-   Prefer MySQL 8.0. Use features only after confirming the actual
    server version. Do not depend on `CHECK` constraints for correctness
    unless the deployed MySQL version enforces them; validate all
    business rules in the application/service layer as well.
-   Use parameterised SQL or a query builder/ORM. Never concatenate user
    input into SQL.
-   Do not assume a database user has permission to create databases,
    users, triggers, stored procedures, or scheduled events. The
    application must work with ordinary table/index/foreign-key
    permissions available on the provisioned database.
-   Do not create one database per store. Stores are rows in the same
    database.

### 1.2 Design principles

1.  **One business, multiple stores.** This version supports one
    business operating multiple stores/warehouses. Do not add
    multi-tenant complexity unless a later requirement explicitly asks
    for it.
2.  **Normalised master data, immutable transaction snapshots.**
    Products, customers, addresses and suppliers are master data.
    Orders, purchases, receipts, returns, refunds and courier records
    retain the values that applied when the transaction happened.
3.  **Ledger plus balance projection.** Inventory movements are
    append-only. `inventory_balances` is a transactionally maintained
    projection used for fast reads; it must reconcile to the ledger.
4.  **Never update stock directly from a form.** All stock changes go
    through a named domain operation that updates balances, writes
    movements and records activity in one database transaction.
5.  **Money uses exact decimal values.** Use `DECIMAL(14,2)` for BDT
    amounts and `DECIMAL(8,4)` for percentage rates. Do not use `FLOAT`
    or `DOUBLE` for money.
6.  **Quantities are whole units.** Use `INT UNSIGNED` for product
    quantities. Movement deltas may be signed `INT`.
7.  **Persist independent order dimensions.** Internal order status,
    courier status and settlement status are separate fields/records.
8.  **Historical data is not rewritten.** Archive/deactivate master
    records. Do not cascade-delete transaction history.
9.  **Audit high-impact actions.** Overrides, refunds, stock
    adjustments, status changes, exchange selection, payment matching
    and receipt corrections must have actor, timestamp and reason where
    required.
10. **Idempotency and concurrency are database concerns.** Enforce
    unique provider event IDs, unique provider payment IDs, unique
    document numbers and idempotency keys. Lock stock rows during
    stock-changing operations.
11. **Do not store derived values as independent truth.**
    `available = on_hand - reserved`; order totals are recalculated by
    the server and stored as transaction snapshots for historical
    stability; in-transit stock can be derived from open transfer lines.
12. **No hard delete after history exists.** Use status/archived fields
    and retain foreign-key references.

------------------------------------------------------------------------

## 2. SQL conventions and common columns

### 2.1 Naming and key conventions

-   Table names: plural `snake_case`, for example `order_lines`.
-   Column names: singular `snake_case`, for example `created_at`.
-   Primary keys: `id BIGINT UNSIGNED AUTO_INCREMENT` for internal
    relational keys.
-   Public/API IDs: expose opaque UUID/ULID-style identifiers
    (`public_id CHAR(26)` or `CHAR(36)`) where predictable sequential
    IDs should not be exposed. `public_id` must be unique.
-   Foreign keys: `<referenced_table_singular>_id`, for example
    `store_id`.
-   All tables should have a primary key. Add `public_id` to externally
    addressable records.
-   Use `ON DELETE RESTRICT` for business and transaction relationships.
    Use `ON DELETE CASCADE` only for pure join tables whose rows have no
    independent history, such as `role_permissions` and `user_stores`.
-   Avoid polymorphic foreign keys for core financial and inventory
    records. Where an audit or movement must reference different
    document types, use `reference_type` + `reference_id` and enforce
    the reference in application code; where practical, also store a
    specific nullable FK.

### 2.2 Standard mutable-record columns

Add these columns to mutable business records where applicable:

  -----------------------------------------------------------------------------------
  Column                  Type                                Purpose
  ----------------------- ----------------------------------- -----------------------
  `id`                    `BIGINT UNSIGNED` PK                Internal primary key

  `public_id`             `CHAR(26)` or `CHAR(36)` UNIQUE     Stable opaque
                                                              identifier used by APIs

  `created_at`            `DATETIME(3)`                       Creation time stored in
                                                              UTC

  `created_by`            `BIGINT UNSIGNED NULL` FK users     Actor who created the
                                                              record; null for
                                                              system/import records

  `updated_at`            `DATETIME(3)` NULL                  Last update time

  `updated_by`            `BIGINT UNSIGNED NULL` FK users     Last editor

  `version`               `INT UNSIGNED NOT NULL DEFAULT 1`   Optimistic concurrency
                                                              version
  -----------------------------------------------------------------------------------

Do not add mutable `updated_at` fields to immutable ledger/event rows.
Such rows should have only creation/recorded timestamps and actor/source
metadata.

### 2.3 Timestamp policy

-   Store timestamps in UTC in `DATETIME(3)`.
-   Convert to/from Asia/Dhaka (`+06:00`) at the API/UI boundary.
-   Store business-event dates separately where the user can choose a
    date, for example `order_date`, `received_at`, `refund_date`, and
    `paid_at`.
-   Date-only values use `DATE`; event instants use `DATETIME(3)`.
-   Reports must filter using the event date specified in `policy.md`,
    not a generic `created_at` for every report.

### 2.4 Money and snapshots

-   Amounts: `DECIMAL(14,2) NOT NULL DEFAULT 0.00`, unless nullable is
    meaningful.
-   Percentages: `DECIMAL(8,4)`.
-   Store the currency code (`currency_code CHAR(3)`, default `BDT`) on
    financial documents or at least on the business settings record. The
    business currently operates in BDT.
-   Store calculated order totals on `orders` and line totals on
    `order_lines` as immutable-at-creation snapshots, then recalculate
    through the controlled order-edit operation before dispatch. After
    dispatch, changes must preserve prior values in order revision
    history.
-   Never calculate historic profit using today's product price or
    today's average cost.

------------------------------------------------------------------------

## 3. Entity relationship overview

The main relationships are:

``` text
stores ──< user_stores >── users ──< activity_logs
  │                         │
  ├──< inventory_balances   ├──< notifications
  ├──< orders ──< order_lines ──> product_variants ──> products
  ├──< inventory_adjustments
  ├──< transfers ──< transfer_lines
  └──< purchases ──< purchase_lines ──< receiving_batch_lines

products ──< product_variants ──< variant_attribute_values >── attribute_values
customers ──< customer_phones
customers ──< customer_addresses
customers ──< orders (optional)

orders ──< order_lines
orders ──< returns ──< return_lines ──< return_inspection_lines
orders ──< refunds
orders ──< courier_consignment_events
orders ──< exchange_order_links >── exchange order
orders ──< courier_payment_order_associations >── courier_payments
courier_payments ──< courier_payment_deduction_allocations
product_variants ──< inventory_movements
```

The diagram is conceptual. The detailed definitions below are
authoritative for columns and constraints.

------------------------------------------------------------------------

## 4. Business, stores and configuration

### 4.1 `business_settings`

One row for this single-business installation. It holds business
identity and system-wide configuration that is not specific to a store.

  -------------------------------------------------------------------------------
  Column                         Type                     Rules / purpose
  ------------------------------ ------------------------ -----------------------
  `id`                           `BIGINT UNSIGNED` PK     Usually one row with
                                                          `id = 1`

  `business_name`                `VARCHAR(160)`           Required

  `legal_name`                   `VARCHAR(180) NULL`      Optional

  `logo_media_id`                `BIGINT UNSIGNED NULL`   Business logo
                                 FK `media_files.id`      

  `phone`                        `VARCHAR(30) NULL`       Contact

  `email`                        `VARCHAR(190) NULL`      Contact

  `address`                      `TEXT NULL`              Business address

  `currency_code`                `CHAR(3)`                `BDT`

  `timezone`                     `VARCHAR(64)`            `Asia/Dhaka`

  `date_format`                  `VARCHAR(32)`            UI preference

  `global_low_stock_threshold`   `INT UNSIGNED`           Default threshold
                                                          inherited by variants

  `order_attention_threshold`    `DECIMAL(14,2)`          Dashboard threshold

  `settings_json`                `JSON NULL`              Small non-relational
                                                          preferences only

  common mutable columns         ---                      `created_at`,
                                                          `updated_at`, `version`
  -------------------------------------------------------------------------------

Do not put core transactional data or frequently queried relational
settings in `settings_json`.

### 4.2 `stores`

Each row is a store or warehouse. Orders and stock transactions always
identify a store.

  -----------------------------------------------------------------------------
  Column                  Type                          Rules / purpose
  ----------------------- ----------------------------- -----------------------
  `id`                    PK                            

  `public_id`             unique                        API identifier

  `name`                  `VARCHAR(120)`                Required

  `code`                  `VARCHAR(30)`                 Required, unique

  `type`                  `ENUM('store','warehouse')`   UI store type
                          or `VARCHAR(20)`              

  `address`               `TEXT NULL`                   

  `phone`                 `VARCHAR(30) NULL`            

  `status`                `ENUM('active','inactive')`   No new transactions
                                                        against inactive stores

  common mutable columns  ---                           
  -----------------------------------------------------------------------------

A store with stock or transaction history cannot be deleted.
Deactivation preserves history.

### 4.3 `employees`

Employee directory, optionally linked to a login user. Attendance and
payroll are out of scope.

  Column                   Type                        Rules / purpose
  ------------------------ --------------------------- -----------------------
  `id`                     PK                          
  `public_id`              unique                      
  `name`                   `VARCHAR(160)`              Required
  `phone`                  `VARCHAR(30) NULL`          
  `email`                  `VARCHAR(190) NULL`         
  `address`                `TEXT NULL`                 
  `designation`            `VARCHAR(100) NULL`         
  `join_date`              `DATE NULL`                 
  `employment_status`      `ENUM('active','left')`     
  `user_id`                FK `users.id NULL` UNIQUE   Optional linked login
  common mutable columns   ---                         

### 4.4 `users`

Login identities and account status.

  -----------------------------------------------------------------------------
  Column                  Type                          Rules / purpose
  ----------------------- ----------------------------- -----------------------
  `id`                    PK                            

  `public_id`             unique                        

  `name`                  `VARCHAR(160)`                Required

  `username`              `VARCHAR(100) NULL`           Unique when present

  `email`                 `VARCHAR(190) NULL`           Unique when present

  `phone`                 `VARCHAR(30) NULL`            

  `password_hash`         `VARCHAR(255)`                Strong one-way hash
                                                        only

  `role_id`               FK `roles.id`                 Required

  `primary_store_id`      FK `stores.id NULL`           Must also be in
                                                        `user_stores`

  `employee_id`           FK `employees.id NULL`        Optional

  `status`                `ENUM('active','inactive')`   Inactive users cannot
                                                        authenticate

  `last_login_at`         `DATETIME(3) NULL`            

  common mutable columns  ---                           
  -----------------------------------------------------------------------------

At least one active Administrator must remain. Never return
`password_hash` through an API.

### 4.5 `roles`, `permissions`, `role_permissions`

`roles`:

  -----------------------------------------------------------------------
  Column                  Type                    Purpose
  ----------------------- ----------------------- -----------------------
  `id`                    PK                      

  `public_id`             unique                  

  `name`                  `VARCHAR(100)`          Unique

  `code`                  `VARCHAR(80)`           Unique stable code

  `is_system`             `BOOLEAN`               Administrator/system
                                                  roles cannot be deleted

  `description`           `VARCHAR(255) NULL`     

  common mutable columns  ---                     
  -----------------------------------------------------------------------

`permissions`:

  Column          Type                    Purpose
  --------------- ----------------------- -------------------------------------
  `id`            PK                      
  `code`          `VARCHAR(120)` UNIQUE   Exact permission key used by API/UI
  `module`        `VARCHAR(60)`           Permission grouping
  `description`   `VARCHAR(255)`          Human-readable purpose

`role_permissions`:

  Column            Type                         Purpose
  ----------------- ---------------------------- ---------------------
  `role_id`         FK `roles.id`                
  `permission_id`   FK `permissions.id`          
  `created_at`      `DATETIME(3)`                
  PK                `(role_id, permission_id)`   No duplicate grants

Seed the permission catalogue from `api.md` and `policy.md`, including
at minimum `customers.restore` and `exchanges.goods_receipt_override`.
The fixed Administrator role receives the administrator permissions.
Enforce permissions on the server, not only by hiding UI buttons.

### 4.6 `user_stores`

Many-to-many assignment between users and stores.

  -----------------------------------------------------------------------
  Column                  Type                    Purpose
  ----------------------- ----------------------- -----------------------
  `user_id`               FK `users.id`           

  `store_id`              FK `stores.id`          

  `is_primary`            `BOOLEAN`               Exactly one primary
                                                  store per user who has
                                                  assignments

  `created_at`            `DATETIME(3)`           

  PK                      `(user_id, store_id)`   
  -----------------------------------------------------------------------

The primary store must be one of the assigned stores. Administrators may
have access to all stores by permission policy; do not needlessly
duplicate every store assignment for them.

### 4.7 `user_sessions` and `password_reset_tokens`

`user_sessions` stores hashed session/token identifiers, `user_id`,
expiry, revocation time, IP/user-agent metadata and `created_at`. Index
`(user_id, expires_at)` and unique token hash. Never store a raw
bearer/session token.

`password_reset_tokens` stores `user_id`, unique token hash, expiry,
used timestamp and creation timestamp. Tokens are single-use and stored
hashed.

### 4.8 `document_sequences`

  -----------------------------------------------------------------------
  Column                  Type                    Purpose
  ----------------------- ----------------------- -----------------------
  `id`                    PK                      

  `document_type`         `VARCHAR(40)`           `order`, `purchase`,
                                                  `transfer`,
                                                  `adjustment`

  `prefix`                `VARCHAR(12)`           `ORD`, `PUR`, `TR`,
                                                  `ADJ`

  `next_number`           `BIGINT UNSIGNED`       Next sequence value

  `padding_length`        `TINYINT UNSIGNED`      Usually 6

  `updated_at`            `DATETIME(3)`           
  -----------------------------------------------------------------------

Unique `document_type`. Generate numbers under a transaction/row lock
and never reuse a number after a failed or cancelled transaction once
issued.

------------------------------------------------------------------------

## 5. Catalog tables

### 5.1 `categories`

  Column                   Type                          Purpose
  ------------------------ ----------------------------- ----------------------
  `id`                     PK                            
  `public_id`              unique                        
  `name`                   `VARCHAR(120)`                Required
  `slug`                   `VARCHAR(150)` UNIQUE         URL/filter identity
  `parent_id`              FK `categories.id NULL`       Nested category tree
  `status`                 `ENUM('active','inactive')`   
  `sort_order`             `INT`                         UI ordering
  common mutable columns   ---                           

Prevent a category from being its own parent or descendant. Used
categories are deactivated, not hard-deleted.

### 5.2 `brands`

  Column                   Type                          Purpose
  ------------------------ ----------------------------- ----------
  `id`                     PK                            
  `public_id`              unique                        
  `name`                   `VARCHAR(120)`                Required
  `slug`                   `VARCHAR(150)` UNIQUE         
  `status`                 `ENUM('active','inactive')`   
  common mutable columns   ---                           

### 5.3 `attributes` and `attribute_values`

`attributes` columns: `id`, `public_id`, `name VARCHAR(100)`,
`code VARCHAR(100) UNIQUE`, `status`, `sort_order`, common mutable
columns.

`attribute_values` columns: `id`, `public_id`, `attribute_id FK`,
`value VARCHAR(100)`, `sku_code VARCHAR(20) NULL`,
`colour_hex CHAR(7) NULL`, `sort_order INT`, `status`, common mutable
columns.

Constraints: - Unique `(attribute_id, value)` and unique
`(attribute_id, sku_code)` when SKU code is not null. - An attribute
value belongs to exactly one attribute. - Used values are deactivated
rather than deleted. - Attribute values support combinations such as
Color, Size and Material.

### 5.4 `media_files`

Stores uploaded media metadata; actual files live in the configured
hosting storage path, not in MySQL blobs.

  Column                Type                 Purpose
  --------------------- -------------------- --------------------------------
  `id`                  PK                   
  `public_id`           unique               
  `storage_disk`        `VARCHAR(40)`        Local or configured storage
  `storage_path`        `VARCHAR(500)`       Private/internal relative path
  `original_filename`   `VARCHAR(255)`       
  `mime_type`           `VARCHAR(100)`       Validate actual content
  `size_bytes`          `BIGINT UNSIGNED`    
  `checksum_sha256`     `CHAR(64) NULL`      Integrity/deduplication
  `uploaded_by`         FK `users.id NULL`   
  `created_at`          `DATETIME(3)`        

Do not store image binary data in the relational database. Do not delete
a media row/file while referenced by products or retained history.

### 5.5 `products`

  ----------------------------------------------------------------------------------------
  Column                  Type                                     Purpose
  ----------------------- ---------------------------------------- -----------------------
  `id`                    PK                                       

  `public_id`             unique                                   

  `title`                 `VARCHAR(180)`                           Required

  `slug`                  `VARCHAR(200)` UNIQUE                    

  `base_sku`              `VARCHAR(80)` UNIQUE                     Required

  `category_id`           FK `categories.id`                       Required

  `brand_id`              FK `brands.id NULL`                      Optional

  `description`           `TEXT NULL`                              

  `status`                `ENUM('active','inactive','archived')`   

  `seo_title`             `VARCHAR(180) NULL`                      

  `seo_description`       `VARCHAR(320) NULL`                      

  `primary_media_id`      FK `media_files.id NULL`                 Uploaded image

  `primary_image_url`     `VARCHAR(2048) NULL`                     External image URL

  `purchase_cost`         `DECIMAL(14,2) NULL`                     Inherited default,
                                                                   permission-controlled

  `selling_price`         `DECIMAL(14,2)`                          Base price

  `discount_price`        `DECIMAL(14,2) NULL`                     Must be below effective
                                                                   selling price

  common mutable columns  ---                                      
  ----------------------------------------------------------------------------------------

Product-level values are defaults inherited by variants. Historical
transaction snapshots must not change when this row changes.

### 5.6 `product_images`

  Column         Type                       Purpose
  -------------- -------------------------- ----------------
  `id`           PK                         
  `product_id`   FK `products.id`           
  `media_id`     FK `media_files.id NULL`   Uploaded image
  `image_url`    `VARCHAR(2048) NULL`       External image
  `position`     `INT UNSIGNED`             Gallery order
  `created_at`   `DATETIME(3)`              

A row must reference either `media_id` or `image_url`.

### 5.7 `product_variants`

  --------------------------------------------------------------------------------------------
  Column                      Type                                     Purpose
  --------------------------- ---------------------------------------- -----------------------
  `id`                        PK                                       

  `public_id`                 unique                                   

  `product_id`                FK `products.id`                         Parent product

  `sku`                       `VARCHAR(100) UNIQUE`                    Generated then editable

  `combination_key`           `VARCHAR(500)`                           Canonical sorted
                                                                       value-ID combination

  `is_default`                `BOOLEAN`                                One default variant for
                                                                       products without
                                                                       attributes

  `purchase_cost_override`    `DECIMAL(14,2) NULL`                     Null inherits product

  `selling_price_override`    `DECIMAL(14,2) NULL`                     Null inherits product

  `discount_price_override`   `DECIMAL(14,2) NULL`                     Null inherits product

  `average_cost`              `DECIMAL(14,2)`                          System-calculated
                                                                       weighted average

  `low_stock_threshold`       `INT UNSIGNED NULL`                      Null inherits global
                                                                       threshold

  `status`                    `ENUM('active','inactive','archived')`   

  `image_media_id`            FK `media_files.id NULL`                 Optional override

  `image_url`                 `VARCHAR(2048) NULL`                     Optional override

  common mutable columns      ---                                      
  --------------------------------------------------------------------------------------------

Unique `(product_id, combination_key)`. A product with no attributes has
one `Default` variant whose SKU equals the base SKU. The server
generates the Cartesian set of combinations; it must not create
duplicate combinations. `average_cost` is never client-editable.

### 5.8 `variant_attribute_values`

  ------------------------------------------------------------------------------
  Column                  Type                           Purpose
  ----------------------- ------------------------------ -----------------------
  `variant_id`            FK `product_variants.id`       

  `attribute_id`          FK `attributes.id`             

  `attribute_value_id`    FK `attribute_values.id`       

  PK                      `(variant_id, attribute_id)`   One value per attribute
                                                         per variant
  ------------------------------------------------------------------------------

Validate that `attribute_value_id` belongs to `attribute_id`. The
combination is used for SKU generation, product selection and variant
display.

------------------------------------------------------------------------

## 6. Inventory and stock ledger

### 6.1 `inventory_balances`

One row per `(store_id, variant_id)`. This is the current stock
projection and must be changed only by domain services inside a
transaction.

  -----------------------------------------------------------------------
  Column                  Type                    Purpose
  ----------------------- ----------------------- -----------------------
  `id`                    PK                      

  `store_id`              FK `stores.id`          Stock location

  `variant_id`            FK                      Stock keeping unit
                          `product_variants.id`   

  `on_hand`               `INT`                   Sellable physical
                                                  units; may be negative
                                                  only after admin
                                                  override

  `reserved`              `INT UNSIGNED`          Subset of On-hand held
                                                  for confirmed orders

  `pending_inspection`    `INT UNSIGNED`          Returned goods awaiting
                                                  inspection

  `damaged`               `INT UNSIGNED`          Inspected damaged goods

  `in_transit`            `INT UNSIGNED`          Transfer quantity sent
                                                  from this store and not
                                                  yet received

  `updated_at`            `DATETIME(3)`           

  `version`               `INT UNSIGNED`          Concurrency/version
  -----------------------------------------------------------------------

Unique `(store_id, variant_id)`. `available` is calculated as
`on_hand - reserved`; do not let clients write it. `in_transit` is not
available at either store and is shown separately. Damaged is excluded
from valuation.

### 6.2 `inventory_movements`

Append-only stock ledger. Every stock-bucket or reservation change must
produce one or more rows.

  --------------------------------------------------------------------------------------------------------------------------
  Column                  Type                                                                       Purpose
  ----------------------- -------------------------------------------------------------------------- -----------------------
  `id`                    PK                                                                         

  `public_id`             unique                                                                     

  `store_id`              FK `stores.id`                                                             

  `variant_id`            FK `product_variants.id`                                                   

  `bucket`                `ENUM('on_hand','reserved','pending_inspection','damaged','in_transit')`   Affected bucket

  `movement_type`         `VARCHAR(40)`                                                              Policy movement type

  `quantity_change`       `INT`                                                                      Signed delta

  `balance_after`         `INT`                                                                      Balance after this
                                                                                                     event in the bucket

  `reference_type`        `VARCHAR(40)`                                                              e.g. order, receipt,
                                                                                                     transfer, adjustment

  `reference_id`          `BIGINT UNSIGNED`                                                          Internal referenced
                                                                                                     record ID

  `reference_line_id`     `BIGINT UNSIGNED NULL`                                                     Specific line where
                                                                                                     applicable

  `reason_code`           `VARCHAR(60) NULL`                                                         Reason

  `note`                  `VARCHAR(500) NULL`                                                        

  `actor_user_id`         FK `users.id NULL`                                                         Null for system event

  `idempotency_key`       `VARCHAR(100) NULL` UNIQUE                                                 Prevent duplicate
                                                                                                     movement from retried
                                                                                                     operation

  `created_at`            `DATETIME(3)`                                                              Immutable event time
  --------------------------------------------------------------------------------------------------------------------------

Movement types include `purchase_receipt`, `order_dispatch`,
`in_store_sale`, `return_receipt`, `exchange_receipt`,
`inspection_restock`, `inspection_damaged`, `adjustment`,
`damaged_write_off`, `transfer_out`, `transfer_in`, `reservation`,
`reservation_release`, and `override_reversal`.

Indexes: `(variant_id, store_id, created_at)`,
`(reference_type, reference_id)`, `(movement_type, created_at)`. Never
update/delete movement rows to correct history; create a compensating
movement with a reason.

### 6.3 `order_stock_reservations`

Tracks the order-line quantities currently reserved. A reservation is a
subset of On-hand, not a separate physical bucket.

  -------------------------------------------------------------------------------------------------------------
  Column                  Type                                                          Purpose
  ----------------------- ------------------------------------------------------------- -----------------------
  `id`                    PK                                                            

  `order_id`              FK `orders.id`                                                

  `order_line_id`         FK `order_lines.id`                                           

  `store_id`              FK `stores.id`                                                

  `variant_id`            FK `product_variants.id`                                      

  `quantity`              `INT UNSIGNED`                                                Original/current
                                                                                        reserved quantity

  `released_quantity`     `INT UNSIGNED`                                                Quantity released

  `status`                `ENUM('active','released','consumed','partially_released')`   Lifecycle

  `reserved_at`           `DATETIME(3)`                                                 

  `released_at`           `DATETIME(3) NULL`                                            

  `created_by`            FK `users.id NULL`                                            
  -------------------------------------------------------------------------------------------------------------

Use reservation rows to identify exactly which order owns Reserved
units. Every change must reconcile with `inventory_balances.reserved`
and reservation movements. Dispatch consumes reservation and decreases
On-hand atomically.

### 6.4 `inventory_adjustments` and `inventory_adjustment_lines`

`inventory_adjustments` header columns: - `id`, `public_id`,
`adjustment_number VARCHAR(30) UNIQUE` - `store_id FK`,
`reason_code VARCHAR(60)`, `note VARCHAR(500) NULL` -
`status ENUM('posted')` - `created_at`, `created_by`

`inventory_adjustment_lines` columns: - `id`, `adjustment_id FK`,
`variant_id FK` - `bucket ENUM('on_hand','damaged')` -
`quantity_change INT` (signed; damaged bucket only decreases for
write-off) - `balance_before INT`, `balance_after INT` -
`override_applied BOOLEAN`, `override_reason VARCHAR(500) NULL`

Each line creates a corresponding movement. Header + lines + movements +
activity log are one transaction.

### 6.5 `transfers` and `transfer_lines`

`transfers` columns: - `id`, `public_id`,
`transfer_number VARCHAR(30) UNIQUE` - `source_store_id FK`,
`destination_store_id FK` -
`status ENUM('draft','in_transit','received','cancelled')` -
`note VARCHAR(500) NULL` - `created_at`, `created_by`, `sent_at`,
`sent_by`, `received_at`, `received_by` - `cancelled_at`,
`cancelled_by`, `cancellation_reason` - `version`

`transfer_lines` columns: - `id`, `transfer_id FK`, `variant_id FK` -
`quantity_sent INT UNSIGNED` - `quantity_received INT UNSIGNED NULL` -
`unit_average_cost_snapshot DECIMAL(14,2) NULL` - `created_at`

Unique `(transfer_id, variant_id)`. Source and destination must differ.
Draft has no stock effect. Confirming moves source On-hand to In
Transit; receiving moves In Transit to destination On-hand. Receive the
full sent quantity under the normal workflow; any subsequently
discovered loss is an adjustment. Only Draft can be cancelled. Transfers
do not change Average Cost.

### 6.6 Inventory reconciliation rule

For every `(store, variant, bucket)`, the balance projection must equal
the sum of the corresponding ledger movements, adjusted for a documented
opening balance if the system is seeded with opening stock. Opening
stock must itself be recorded as an opening-balance movement. Build an
administrator reconciliation report; never silently overwrite a
discrepancy.

------------------------------------------------------------------------

## 7. Suppliers and purchasing

### 7.1 `suppliers`

Columns: `id`, `public_id`, `name VARCHAR(160)`,
`phone VARCHAR(30) NULL`, `email VARCHAR(190) NULL`,
`address TEXT NULL`, `notes TEXT NULL`,
`status ENUM('active','inactive','archived')`, common mutable columns.

Suppliers with purchase history are archived, not deleted. Supplier
payments are out of scope.

### 7.2 `purchases`

  ---------------------------------------------------------------------------------------------------------------
  Column                  Type                                                            Purpose
  ----------------------- --------------------------------------------------------------- -----------------------
  `id`                    PK                                                              

  `public_id`             unique                                                          

  `purchase_number`       `VARCHAR(30) UNIQUE`                                            PUR number

  `supplier_id`           FK `suppliers.id`                                               

  `default_store_id`      FK `stores.id`                                                  Default receiving store

  `purchase_date`         `DATE`                                                          Business date

  `status`                `ENUM('pending','partially_received','received','cancelled')`   

  `note`                  `TEXT NULL`                                                     

  `ordered_total`         `DECIMAL(14,2)`                                                 Snapshot of ordered
                                                                                          cost total

  `created_at`,           ---                                                             
  `created_by`,                                                                           
  `updated_at`,                                                                           
  `updated_by`, `version`                                                                 
  ---------------------------------------------------------------------------------------------------------------

### 7.3 `purchase_lines`

Columns: - `id`, `purchase_id FK`, `variant_id FK` - product/variant
snapshots: `product_title_snapshot`, `variant_sku_snapshot`,
`variant_label_snapshot` - `ordered_quantity INT UNSIGNED` -
`received_quantity INT UNSIGNED DEFAULT 0` -
`over_received_quantity INT UNSIGNED DEFAULT 0` -
`unit_cost DECIMAL(14,2)` (planned/default cost) -
`line_total DECIMAL(14,2)` - common timestamps

Unique `(purchase_id, variant_id)`. Remaining quantity is calculated as
`GREATEST(ordered_quantity - received_quantity, 0)`. Over-received
quantity is separate and never makes remaining quantity negative. Once
receiving begins, received quantities and costs are locked; only
remaining quantities/costs may be edited under policy.

### 7.4 `receiving_batches`

One purchase may be received in multiple batches and possibly at
different stores.

Columns: - `id`, `public_id`, `purchase_id FK` -
`batch_number VARCHAR(40)` unique within purchase - `store_id FK` -
`received_at DATETIME(3)` - `note VARCHAR(500) NULL` - `created_at`,
`created_by`

### 7.5 `receiving_batch_lines`

Columns: - `id`, `receiving_batch_id FK`, `purchase_line_id FK`,
`variant_id FK` - `quantity_received INT UNSIGNED` -
`quantity_over_received INT UNSIGNED DEFAULT 0` -
`actual_unit_cost DECIMAL(14,2)` - `line_cost_total DECIMAL(14,2)` -
`average_cost_before DECIMAL(14,2)` -
`average_cost_after DECIMAL(14,2)` -
`purchase_cost_before DECIMAL(14,2) NULL` -
`purchase_cost_after DECIMAL(14,2) NULL`

Each line creates a purchase-receipt movement and increases On-hand at
the receiving store. Recalculate business-wide Average Cost using
On-hand + Pending Inspection + In Transit across all stores, with
existing quantity floored at zero and Damaged excluded. Store
before/after cost snapshots for audit. Update Purchase Cost to the
actual cost of the latest receiving. Receipt batch rows are immutable.

------------------------------------------------------------------------

## 8. Customers and addresses

### 8.1 `customers`

Columns: `id`, `public_id`, `name VARCHAR(160)`, `notes TEXT NULL`,
`status ENUM('active','archived')`, common mutable columns.

Phone is not unique. Multiple customers may share a phone number. Do not
automatically merge customers by phone.

### 8.2 `customer_phones`

Columns: `id`, `customer_id FK`, `phone VARCHAR(30)`,
`normalised_phone VARCHAR(30)`,
`phone_type ENUM('primary','alternative')`, `is_primary BOOLEAN`,
`created_at`.

Indexes on `normalised_phone` and `(customer_id, is_primary)`. Do not
place a unique constraint on phone. A customer may have multiple phone
numbers; ensure at most one primary number per customer in service
logic.

### 8.3 `customer_addresses`

Columns: - `id`, `public_id`, `customer_id FK` -
`label VARCHAR(80) NULL` - `address TEXT`, `district VARCHAR(100)`,
`additional_information TEXT NULL` - `is_default BOOLEAN` - common
mutable columns

An address belongs to one customer. Editing an address must not change
historical order snapshots.

------------------------------------------------------------------------

## 9. Orders and sales

### 9.1 `orders`

One row per sale/order. An exchange order is also a normal order and
uses the same table.

  -----------------------------------------------------------------------------------------------------------------------------
  Column                                  Type                                                          Purpose
  --------------------------------------- ------------------------------------------------------------- -----------------------
  `id`                                    PK                                                            

  `public_id`                             unique                                                        

  `order_number`                          `VARCHAR(30) UNIQUE`                                          ORD number

  `channel`                               `ENUM('facebook','in_store','other')`                         Sales channel

  `order_date`                            `DATETIME(3)`                                                 Order creation/business
                                                                                                        date

  `store_id`                              FK `stores.id`                                                Stock source/return
                                                                                                        destination

  `customer_id`                           FK `customers.id NULL`                                        Master customer,
                                                                                                        optional for walk-in

  `customer_name_snapshot`                `VARCHAR(160) NULL`                                           Historical identity

  `customer_phone_snapshot`               `VARCHAR(30) NULL`                                            Historical phone

  `customer_alternative_phone_snapshot`   `VARCHAR(30) NULL`                                            

  `address_id`                            FK `customer_addresses.id NULL`                               Source address
                                                                                                        reference

  `address_snapshot`                      `TEXT NULL`                                                   Historical address

  `district_snapshot`                     `VARCHAR(100) NULL`                                           

  `internal_status`                       `VARCHAR(32)`                                                 Internal workflow
                                                                                                        status

  `courier_status`                        `VARCHAR(100) NULL`                                           Provider status
                                                                                                        wording/normalised
                                                                                                        value

  `settlement_status`                     `ENUM('not_applicable','unsettled','in_payment','settled')`   Independent finance
                                                                                                        state

  `has_settlement_discrepancy`            `BOOLEAN`                                                     Independent warning
                                                                                                        flag

  `delivery_charge`                       `DECIMAL(14,2)`                                               Customer charge

  `gross_product_amount`                  `DECIMAL(14,2)`                                               Calculated from line
                                                                                                        list-price values

  `line_discount_total`                   `DECIMAL(14,2)`                                               

  `order_discount_type`                   `ENUM('fixed','percentage') NULL`                             

  `order_discount_value`                  `DECIMAL(14,2) NULL`                                          Entered fixed amount or
                                                                                                        percentage

  `order_discount_total`                  `DECIMAL(14,2)`                                               Calculated amount

  `net_product_amount`                    `DECIMAL(14,2)`                                               

  `customer_collectable_amount`           `DECIMAL(14,2)`                                               Net product amount +
                                                                                                        delivery charge

  `amount_paid`                           `DECIMAL(14,2) NULL`                                          In-store only; equals
                                                                                                        collectable total

  `amount_paid_at`                        `DATETIME(3) NULL`                                            In-store payment time

  `courier_collected_amount`              `DECIMAL(14,2) NULL`                                          Amount courier reports
                                                                                                        collecting

  `courier_delivery_charge`               `DECIMAL(14,2) NULL`                                          Consignment-level when
                                                                                                        known

  `courier_cod_charge`                    `DECIMAL(14,2) NULL`                                          Consignment-level when
                                                                                                        known

  `courier_other_deductions`              `DECIMAL(14,2) NULL`                                          Order-specific
                                                                                                        deductions only

  `courier_consignment_id`                `VARCHAR(120) NULL`                                           Provider consignment
                                                                                                        reference

  `courier_tracking_code`                 `VARCHAR(120) NULL`                                           

  `internal_note`                         `TEXT NULL`                                                   

  `courier_note`                          `TEXT NULL`                                                   

  `inventory_state`                       `ENUM('none','reserved','deducted')`                          Override
                                                                                                        preview/current
                                                                                                        operational state

  `exchange_original_order_id`            FK `orders.id NULL`                                           Denormalised
                                                                                                        convenience link for
                                                                                                        exchange order

  `is_exchange_order`                     `BOOLEAN DEFAULT FALSE`                                       Derived/validated
                                                                                                        convenience flag

  `created_at`, `created_by`,             ---                                                           
  `updated_at`, `updated_by`, `version`                                                                 
  -----------------------------------------------------------------------------------------------------------------------------

Indexes: - unique `order_number`; -
`(store_id, internal_status, order_date)`; - `(channel, order_date)`; -
`(customer_id, order_date)`; - `(courier_consignment_id)`; -
`(settlement_status, order_date)`; - `(exchange_original_order_id)`.

For an In-store order: no courier, delivery charge zero, out-of-stock
products blocked, status immediately `delivered`, stock deducted
immediately, `amount_paid = customer_collectable_amount`, and each line
stores its cost snapshot. Do not support partial payment or an
outstanding balance.

For online orders, `amount_paid` is null unless a future explicit
payment workflow is approved. Courier collection is stored separately
from the customer collectable amount.

The `exchange_original_order_id` is a convenience field only. The
authoritative exchange coverage is in `exchange_order_links` below. Do
not use this field to map replacement products to original products.

### 9.2 `order_lines`

A line stores a product/variant snapshot and the financial values used
by that order.

  -----------------------------------------------------------------------------------------------------------
  Column                     Type                                           Purpose
  -------------------------- ---------------------------------------------- ---------------------------------
  `id`                       PK                                             

  `public_id`                unique                                         

  `order_id`                 FK `orders.id`                                 Parent order

  `variant_id`               FK `product_variants.id`                       Current catalog reference

  `product_title_snapshot`   `VARCHAR(180)`                                 Product name at order time

  `product_sku_snapshot`     `VARCHAR(100)`                                 Base SKU snapshot

  `variant_sku_snapshot`     `VARCHAR(100)`                                 SKU snapshot

  `variant_label_snapshot`   `VARCHAR(255)`                                 Size/colour/material label

  `quantity`                 `INT UNSIGNED`                                 Quantity represented by this line

  `line_status`              `VARCHAR(32) NULL`                             Independent after dispatch;
                                                                            before dispatch follows order

  `list_unit_price`          `DECIMAL(14,2)`                                List price snapshot

  `unit_price`               `DECIMAL(14,2)`                                Actual unit price before line
                                                                            discount

  `line_discount_type`       `ENUM('fixed','percentage') NULL`              

  `line_discount_value`      `DECIMAL(14,2) NULL`                           

  `line_discount_total`      `DECIMAL(14,2)`                                Allocated total discount

  `net_line_amount`          `DECIMAL(14,2)`                                After line/order discount
                                                                            allocation

  `cost_snapshot`            `DECIMAL(14,2) NULL`                           Average Cost per unit at stock
                                                                            departure

  `cost_snapshot_quantity`   `INT UNSIGNED DEFAULT 0`                       Units covered by cost snapshot

  `delivered_at`             `DATETIME(3) NULL`                             Sales realisation date

  `parent_line_id`           FK `order_lines.id NULL`                       Line split ancestry

  `split_reason`             `VARCHAR(40) NULL`                             return/exchange/inspection/edit
                                                                            split

  `inspection_status`        `ENUM('pending','restocked','damaged') NULL`   Separate from line status

  `created_at`, `created_by` ---                                            
  -----------------------------------------------------------------------------------------------------------

Indexes `(order_id)`, `(variant_id)`, `(line_status)`,
`(parent_line_id)`. The same variant cannot appear twice in the active
submitted order composition; merge duplicates in the UI/service. Partial
return/exchange splits a line into child lines, preserving total amounts
exactly. Allocate proportional amounts to two decimals and assign
rounding remainder to retained quantity. A line's cost snapshot must not
be overwritten by later Average Cost changes.

The line stores `net_line_amount` as the final allocated line amount
used in sales/profit reporting. If the order-level discount is allocated
across lines, persist the allocation so historic reports do not need to
recalculate it using changed quantities.

### 9.3 `order_line_revisions`

Append-only snapshot of material edits to order lines, especially after
dispatch.

Columns: `id`, `order_id FK`, `order_line_id FK NULL`,
`revision_number INT`, `before_json JSON`, `after_json JSON`,
`reason VARCHAR(500)`, `actor_user_id FK users`, `created_at`.

Use this table before applying a permitted edit. Do not erase delivery,
return, inspection, exchange or inventory history when an order line is
edited.

### 9.4 `order_status_history`

Columns: `id`, `order_id FK`, `order_line_id FK NULL`,
`from_status VARCHAR(32) NULL`, `to_status VARCHAR(32)`,
`change_source ENUM('user','courier_webhook','system','admin_override')`,
`reason VARCHAR(500) NULL`, `preview_json JSON NULL`,
`actor_user_id FK users NULL`, `created_at`.

Records each order/line status change and the stock/operational preview
for administrator overrides. It is append-only.

### 9.5 `order_notes` (optional if notes are kept only on `orders`)

Use only if the UI needs multiple timestamped notes. Columns: `id`,
`order_id FK`, `note_type`, `body TEXT`, `created_by`, `created_at`.
Otherwise retain `internal_note` and `courier_note` on `orders`.

------------------------------------------------------------------------

## 10. Courier integration and event history

### 10.1 `courier_providers`

Columns: `id`, `public_id`, `code VARCHAR(40) UNIQUE`
(e.g. `steadfast`), `name VARCHAR(100)`,
`status ENUM('active','inactive')`, `configuration_json JSON`,
`secret_reference VARCHAR(255) NULL`, common mutable columns.

Secrets should be stored encrypted or in hosting environment secrets
where possible. Never return secret values in settings reads.
Provider-specific details must not leak into generic order logic.

### 10.2 `courier_consignment_events`

Append-only record of provider webhook and sync events.

Columns: - `id`, `provider_id FK` -
`provider_event_id VARCHAR(160) NULL` -
`provider_consignment_id VARCHAR(160) NULL` -
`order_id FK orders.id NULL` - `event_type VARCHAR(100)` -
`provider_status VARCHAR(100) NULL` - `payload_json JSON` -
`event_occurred_at DATETIME(3) NULL` - `received_at DATETIME(3)` -
`processing_status ENUM('received','processed','ignored','failed')` -
`processing_error TEXT NULL` - `idempotency_key VARCHAR(200)`

Unique `(provider_id, provider_event_id)` where provider event ID is
present; if the provider has no event ID, construct a stable
deduplication key from provider reference + event timestamp + event
type + payload hash. Index `(order_id, received_at)` and
`(processing_status, received_at)`.

Store all received events, including out-of-order/conflicting events.
Deduplicate before applying effects. A stale event must not regress a
later valid state or repeat stock/financial effects.

### 10.3 `courier_sync_attempts`

Columns: `id`, `provider_id FK`, `order_id FK`, `operation VARCHAR(40)`,
`request_json JSON`, `response_json JSON NULL`,
`status ENUM('success','failed','pending')`, `error_message TEXT NULL`,
`attempted_at DATETIME(3)`, `attempted_by FK users NULL`.

Supports Send to Courier, cancel/withdraw, retry and Courier Sync
Required warnings.

### 10.4 `courier_order_financials` (optional normalisation)

If courier amounts are kept on `orders`, this table is not required. If
using it, one current row per order holds `courier_collected_amount`,
`delivery_charge`, `cod_charge`, `other_deductions`,
`provider_updated_at`, and source event. Do not store the same current
values in both places as independently editable truth. Prefer the
columns on `orders` for simpler implementation unless provider history
needs a separate current projection.

------------------------------------------------------------------------

## 11. Returns and inspections

### 11.1 `returns`

A return case is initiated from an order and may contain multiple
selected order lines.

Columns: - `id`, `public_id`, `return_number VARCHAR(40) UNIQUE` -
`order_id FK orders.id` - `reason_code VARCHAR(60)`,
`note VARCHAR(500) NULL` -
`status ENUM('processing','received','inspection_pending','partially_inspected','inspected','cancelled')` -
`started_at`, `started_by` - `received_at DATETIME(3) NULL`,
`received_by FK users NULL` - `created_at`

A return is a physical reverse-logistics record. It does not itself
create a refund.

### 11.2 `return_lines`

Columns: - `id`, `return_id FK`, `order_line_id FK` -
`quantity_expected INT UNSIGNED` -
`quantity_received INT UNSIGNED DEFAULT 0` -
`quantity_pending_inspection INT UNSIGNED DEFAULT 0` -
`quantity_restocked INT UNSIGNED DEFAULT 0` -
`quantity_damaged INT UNSIGNED DEFAULT 0` -
`reason_code VARCHAR(60) NULL` - `created_at`

Use one row per selected order-line quantity. If an original line is
partially returned, split the order line so each resulting line has a
single status and exact proportional financial/cost allocation.
Return-line records preserve the relationship to the source line.

### 11.3 `return_inspections`

Inspection session header: `id`, `public_id`, `return_id FK`, `note`,
`inspected_at`, `inspected_by`, `created_at`.

### 11.4 `return_inspection_lines`

Columns: `id`, `inspection_id FK`, `return_line_id FK`,
`order_line_id FK`, `restocked_quantity INT UNSIGNED`,
`damaged_quantity INT UNSIGNED`, `note VARCHAR(500) NULL`, `created_at`.

For each inspection line, restocked + damaged must equal the quantity
inspected in that operation. Restocked moves Pending Inspection to
On-hand. Damaged moves Pending Inspection to Damaged. Create
corresponding immutable movements. The inspection outcome is separate
from the order line's lifecycle status.

------------------------------------------------------------------------

## 12. Exchange relationships

### 12.1 `exchange_selections`

Stores a temporary server-side selection created by the exchange dialog
before the staff submits the normal prefilled order form.

Columns: - `id`, `public_id` - `original_order_id FK orders.id` -
`created_by FK users.id` -
`status ENUM('open','consumed','expired','cancelled')` -
`expires_at DATETIME(3)` - `consumed_by_order_id FK orders.id NULL` -
`created_at`, `consumed_at`

This protects the selected original quantities while the user proceeds
to the normal order form. The selection must expire and be revalidated
at final order creation. If the UI uses only client state, the server
must still perform equivalent eligibility validation atomically at order
creation.

### 12.2 `exchange_selection_lines`

Columns: `id`, `selection_id FK exchange_selections.id`,
`original_order_line_id FK order_lines.id`, `quantity INT UNSIGNED`,
`created_at`.

The selected quantity must be currently Delivered and not already in
Exchange Processing or Exchanged. Partial quantities must first be
represented by split order lines.

### 12.3 `exchange_order_links`

Authoritative relationship between a newly created ordinary order and
the original order quantities selected for exchange.

Columns: - `id`, `public_id` - `original_order_id FK orders.id` -
`exchange_order_id FK orders.id` -
`original_order_line_id FK order_lines.id` - `quantity INT UNSIGNED` -
`status ENUM('processing','exchanged','reverted')` - `created_at`,
`created_by` - `completed_at DATETIME(3) NULL` -
`reverted_at DATETIME(3) NULL` - `revert_reason VARCHAR(500) NULL`

Indexes on `(original_order_id)`, `(exchange_order_id)`,
`(original_order_line_id)`. The new order is a normal order; this table
records which original line quantities it is exchanging. **There is
intentionally no mapping between an old product and a new product.** The
new order's COD/customer collectable amount is calculated only from its
own order lines and delivery charge. Do not subtract original item value
or create an automatic refund/credit.

At successful creation of the new order, selected original line
quantities become `exchange_processing` and links are inserted in the
same transaction. If order creation fails, neither the links nor the
status change may remain. When the exchange order is Delivered, links
become `exchanged` and original lines become Exchanged. If the exchange
order is cancelled before delivery, links become `reverted` and original
lines return to Delivered, subject to the separate exchanged-goods
receipt reversal rule.

### 12.4 Exchange goods receipt

Exchange goods are the original goods returned by the customer, not the
new replacement products. Use a dedicated receipt record or reuse the
return/inspection structure with `return_type = exchange_goods`; do not
confuse it with the new exchange order's delivery.

Recommended `exchange_goods_receipts` columns: - `id`, `public_id` -
`exchange_order_link_id FK exchange_order_links.id` -
`original_order_id FK orders.id` -
`original_order_line_id FK order_lines.id` - `store_id FK stores.id`
(must be original order store) - `quantity_received INT UNSIGNED` -
`received_at DATETIME(3)` - `received_by FK users.id` -
`status ENUM('pending_inspection','inspected','reversed')` -
`reversed_at`, `reversed_by`, `reversal_reason` - `created_at`

If using this dedicated table, add `exchange_goods_inspection_lines` or
link to a common inspection table so the received units follow the same
Pending Inspection → Restocked/Damaged process. Receipt reversal is
administrator-only and allowed only while all reversed units remain in
Pending Inspection. Preserve the receipt row and create compensating
inventory movements; never delete the receipt.

------------------------------------------------------------------------

## 13. Refunds

### 13.1 `refunds`

One row per refund transaction. Multiple refunds may exist for one
order.

  ------------------------------------------------------------------------------
  Column                   Type                          Purpose
  ------------------------ ----------------------------- -----------------------
  `id`                     PK                            

  `public_id`              unique                        

  `refund_number`          `VARCHAR(40) UNIQUE`          Internal reference

  `order_id`               FK `orders.id`                Refund belongs to an
                                                         order

  `amount`                 `DECIMAL(14,2)`               Positive amount

  `refund_date`            `DATETIME(3)`                 Financial event date

  `method`                 `VARCHAR(40)`                 Cash, bKash, Nagad,
                                                         Bank transfer, Other

  `reason_code`            `VARCHAR(60)`                 

  `note`                   `VARCHAR(500) NULL`           Required for Other

  `linked_order_line_id`   FK `order_lines.id NULL`      Optional source line

  `status`                 `ENUM('recorded','voided')`   Do not hard-delete

  `override_limit`         `BOOLEAN`                     

  `override_reason`        `VARCHAR(500) NULL`           Required if over
                                                         collected limit

  `created_at`,            ---                           
  `created_by`,                                          
  `updated_at`,                                          
  `updated_by`, `version`                                
  ------------------------------------------------------------------------------

Refund limit uses courier-collected amount when known; otherwise
customer collectable amount; for In-store it uses `amount_paid`. Sum of
active refunds must not exceed the applicable limit unless
`refunds.override` is granted and a reason is recorded. Refunds reduce
profit; exchanges do not automatically create refunds.

------------------------------------------------------------------------

## 14. Courier payments and reconciliation

### 14.1 `courier_payments`

One provider payment can cover multiple orders.

Columns: - `id`, `public_id` - `provider_id FK courier_providers.id` -
`provider_payment_id VARCHAR(160)` (unique with provider) -
`payment_method VARCHAR(80) NULL` - `payment_amount DECIMAL(14,2)` -
`due_bills DECIMAL(14,2) NULL` - `paid_bills DECIMAL(14,2) NULL` -
`delivery_deductions DECIMAL(14,2) DEFAULT 0` -
`cod_deductions DECIMAL(14,2) DEFAULT 0` -
`other_deductions DECIMAL(14,2) DEFAULT 0` -
`status ENUM('pending_unverified','unpaid','paid')` -
`created_date DATETIME(3) NULL` (provider-created date) -
`paid_at DATETIME(3) NULL` - `provider_payload JSON NULL` -
`verification_status`, `verified_at`, `verified_by` - `created_at`,
`updated_at`, `version`

Unique `(provider_id, provider_payment_id)`. Payment-level aggregate
deductions remain on this row. Do not copy aggregate charges to each
associated order.

### 14.2 `courier_payment_order_associations`

Historical many-to-many association between courier payments and orders.
An order can have only one active payment association at a time, but its
prior associations remain.

Columns: - `id`, `payment_id FK courier_payments.id`,
`order_id FK orders.id` - `match_method ENUM('automatic','manual')` -
`is_active BOOLEAN` - `matched_at DATETIME(3)`,
`matched_by FK users.id NULL` - `inactive_at DATETIME(3) NULL`,
`inactive_by FK users.id NULL` - `change_reason VARCHAR(500) NULL` -
`expected_amount DECIMAL(14,2) NULL` -
`courier_collected_amount DECIMAL(14,2) NULL` -
`difference_amount DECIMAL(14,2) NULL`

Indexes `(payment_id, is_active)`, `(order_id, is_active)`. Enforce at
most one active association per order in application logic/transaction
(MySQL partial unique indexes are not available in the same way as some
other DBs). Amount differences do not block matching; they create
discrepancy flags/warnings.

### 14.3 `courier_payment_deduction_allocations`

Manual allocation of aggregate payment deductions to an associated
order.

Columns: - `id`, `payment_id FK`, `order_id FK` -
`deduction_type ENUM('delivery','cod','other')` -
`amount DECIMAL(14,2)` - `reason VARCHAR(500)` -
`allocated_at DATETIME(3)` - `allocated_by FK users.id` -
`status ENUM('active','reversed')` - `reversed_at`, `reversed_by`,
`reversal_reason`

The sum of active allocations by deduction type cannot exceed the
corresponding aggregate amount on the payment. Unallocated = payment
aggregate deduction − active allocations. Use a row lock on the payment
before allocating. Never replicate the entire aggregate deduction to
each associated order.

### 14.4 `courier_unmatched_records`

Stores provider payment/consignment references that could not be
matched.

Columns: `id`, `payment_id FK`, `provider_reference VARCHAR(160)`,
`consignment_id VARCHAR(160) NULL`,
`invoice_reference VARCHAR(160) NULL`, `payload_json JSON`,
`status ENUM('unmatched','matched','ignored')`,
`matched_order_id FK orders.id NULL`, `matched_at`, `matched_by`,
`created_at`.

Supports the Unmatched records panel and later manual matching.

------------------------------------------------------------------------

## 15. Notifications, warnings and activity audit

### 15.1 `notifications`

Columns: `id`, `public_id`, `user_id FK`, `store_id FK NULL`,
`type VARCHAR(80)`, `title VARCHAR(180)`, `message VARCHAR(500)`,
`reference_type VARCHAR(40) NULL`, `reference_id BIGINT UNSIGNED NULL`,
`read_at DATETIME(3) NULL`, `created_at`.

Index `(user_id, read_at, created_at)`. Notifications are user-facing
reminders; they are not the authoritative warning state on a business
record.

### 15.2 `record_warnings`

Persistent warning attached to an order, payment, purchase, transfer or
other record.

Columns: `id`, `record_type VARCHAR(40)`, `record_id BIGINT UNSIGNED`,
`warning_code VARCHAR(80)`,
`severity ENUM('info','warning','critical')`, `message VARCHAR(500)`,
`is_active BOOLEAN`, `created_at`, `created_by FK users.id NULL`,
`resolved_at`, `resolved_by FK users.id NULL`,
`resolution_note VARCHAR(500) NULL`.

Unique active warning per `(record_type, record_id, warning_code)`
enforced by service logic. Warnings include courier sync required, line
resolution needed, courier status conflict, payment discrepancy,
unmatched payment, unverified payment, pending inspection, exchange
goods not received, pre-order cannot be confirmed, and negative stock.

### 15.3 `activity_logs`

Append-only audit history.

Columns: - `id`, `public_id` - `actor_user_id FK users.id NULL` (null
for system) - `action VARCHAR(100)` (e.g. order.status_override,
inventory.adjusted) - `module VARCHAR(60)` - `record_type VARCHAR(40)`,
`record_id BIGINT UNSIGNED` - `reason VARCHAR(500) NULL` -
`before_json JSON NULL` - `after_json JSON NULL` -
`ip_address VARCHAR(45) NULL` - `user_agent VARCHAR(500) NULL` -
`created_at DATETIME(3)`

Indexes `(record_type, record_id, created_at)`,
`(actor_user_id, created_at)`, `(module, action, created_at)`. Never
expose write/update/delete endpoints for activity logs.

### 15.4 `idempotency_records`

Stores request idempotency for retry-safe writes.

Columns: `id`, `idempotency_key VARCHAR(100) UNIQUE`,
`user_id FK users.id`, `http_method VARCHAR(10)`,
`route_key VARCHAR(180)`, `request_hash CHAR(64)`,
`response_status SMALLINT`, `response_json JSON`, `created_at`,
`expires_at`.

A reused key with a different request hash must be rejected. Store the
completed response so a retry returns the original result without
repeating stock or financial effects.

------------------------------------------------------------------------

## 16. Operational settings and reason catalogues

### 16.1 `setting_options`

Stores editable lists used by UI dropdowns, such as refund
methods/reasons, return reasons, adjustment reasons, and payment
methods.

Columns: `id`, `setting_group VARCHAR(60)`, `code VARCHAR(80)`,
`label VARCHAR(120)`, `sort_order INT`, `is_active BOOLEAN`,
`created_at`, `updated_at`.

Unique `(setting_group, code)`. Historical documents store the selected
code and a label snapshot where necessary; deactivating an option must
not alter history.

### 16.2 Courier credentials

Keep provider credentials in encrypted application
configuration/environment secrets where possible. If stored in
`courier_providers.configuration_json`, encrypt sensitive values at
application level and never return them in API responses or logs.

------------------------------------------------------------------------

## 17. Relationships and cardinality summary

  ----------------------------------------------------------------------------------------------------
  Parent                Child                                     Relationship      Why it exists
  --------------------- ----------------------------------------- ----------------- ------------------
  `stores`              `user_stores`                             1-to-many         Staff store access

  `users`               `user_stores`                             1-to-many         Staff store access

  `roles`               `users`                                   1-to-many         One role per user

  `roles`               `role_permissions`                        1-to-many         Role grants

  `permissions`         `role_permissions`                        1-to-many         Permission
                                                                                    catalogue

  `categories`          `categories`                              self 1-to-many    Nested categories

  `products`            `product_variants`                        1-to-many         Variant
                                                                                    combinations

  `attributes`          `attribute_values`                        1-to-many         Variant dimensions

  `product_variants`    `variant_attribute_values`                1-to-many         Variant
                                                                                    combination

  `stores` +            `inventory_balances`                      unique pair       Current stock
  `product_variants`                                                                projection

  `product_variants`    `inventory_movements`                     1-to-many         Stock audit ledger

  `suppliers`           `purchases`                               1-to-many         Supplier purchase
                                                                                    history

  `purchases`           `purchase_lines`                          1-to-many         Ordered variants

  `purchases`           `receiving_batches`                       1-to-many         Partial receipts

  `receiving_batches`   `receiving_batch_lines`                   1-to-many         Actual received
                                                                                    costs/quantities

  `customers`           `customer_phones`                         1-to-many         Multiple/shared
                                                                                    phones

  `customers`           `customer_addresses`                      1-to-many         Delivery addresses

  `orders`              `order_lines`                             1-to-many         Sold products

  `orders`              `order_stock_reservations`                1-to-many         Held stock

  `orders`              `order_status_history`                    1-to-many         Workflow history

  `orders`              `returns`                                 1-to-many         Return cases

  `returns`             `return_lines`                            1-to-many         Returned
                                                                                    quantities

  `returns`             `return_inspections`                      1-to-many         Inspection
                                                                                    sessions

  `orders`              `refunds`                                 1-to-many         Multiple refund
                                                                                    transactions

  `orders`              `exchange_order_links`                    1-to-many         Original
                                                                                    quantities linked
                                                                                    to new order

  `orders`              `exchange_order_links`                    1-to-many as      Reverse navigation
                                                                  exchange order    to original order

  `courier_payments`    `courier_payment_order_associations`      1-to-many         One payment can
                                                                                    cover multiple
                                                                                    orders

  `orders`              `courier_payment_order_associations`      1-to-many         Reassignment
                                                                  historical        history

  `courier_payments`    `courier_payment_deduction_allocations`   1-to-many         Allocate aggregate
                                                                                    deductions

  `users`               `activity_logs`                           1-to-many         Actor audit

  `users`               `notifications`                           1-to-many         User notifications
  ----------------------------------------------------------------------------------------------------

------------------------------------------------------------------------

## 18. Required indexes and unique constraints

At minimum implement:

-   Unique: `stores.code`, `users.username`, `users.email`,
    `roles.code`, `permissions.code`.
-   Unique: `products.base_sku`, `products.slug`,
    `product_variants.sku`, `(product_id, combination_key)`.
-   Unique: `orders.order_number`, `purchases.purchase_number`,
    `transfers.transfer_number`,
    `inventory_adjustments.adjustment_number`.
-   Unique: `(store_id, variant_id)` in `inventory_balances`.
-   Unique: `(purchase_id, variant_id)` in `purchase_lines`.
-   Unique: `(provider_id, provider_event_id)` when provider event ID
    exists.
-   Unique: `(provider_id, provider_payment_id)` in `courier_payments`.
-   Unique: `idempotency_records.idempotency_key`.
-   Index order search: `orders.order_date`, `orders.internal_status`,
    `orders.store_id`, `orders.customer_id`,
    `orders.courier_consignment_id`.
-   Index customer matching: `customer_phones.normalised_phone` (not
    unique).
-   Index inventory: `(variant_id, store_id)` and
    `(store_id, variant_id)`.
-   Index movement history: `(variant_id, store_id, created_at)`,
    `(reference_type, reference_id)`.
-   Index payment matching: `(order_id, is_active)`,
    `(payment_id, is_active)`.
-   Index reports: `order_lines.delivered_at`, `refunds.refund_date`,
    `courier_payments.paid_at`, `receiving_batches.received_at`.

Do not add indexes indiscriminately. Verify with real query plans and
the filters in the UI/API documents.

------------------------------------------------------------------------

## 19. Transaction boundaries (mandatory)

Every operation below must be atomic. If any step fails, roll back the
whole database transaction.

### 19.1 Create online order

1.  Validate user permission and store assignment.
2.  Lock/read relevant inventory rows for stock availability
    calculation.
3.  Insert customer/address only if the order save succeeds.
4.  Insert order and order lines with product, variant, customer and
    address snapshots.
5.  Calculate totals on the server.
6.  Set Pending or Pre-order based on Available stock.
7.  Insert status history and activity log.
8.  Commit.

Pending and Pre-order do not reserve stock.

### 19.2 Create In-store order

1.  Begin transaction and lock each `(store_id, variant_id)` balance row
    in a stable sorted order.
2.  Validate all requested quantities are available.
3.  Insert order and lines.
4.  Set internal status Delivered.
5.  Deduct On-hand, capture Average Cost snapshot, and write movement
    rows.
6.  Set `amount_paid` equal to `customer_collectable_amount` and
    `amount_paid_at`.
7.  Insert status history and activity.
8.  Commit.

No courier record is created. Do not allow partial payment.

### 19.3 Confirm order

1.  Lock all required inventory balance rows in stable variant-ID order.
2.  Revalidate Available = On-hand − Reserved.
3.  If insufficient, reject with all shortages and make no changes
    unless authorised negative-stock override is explicitly used.
4.  Increase Reserved and create reservation records/movements.
5.  Set order Confirmed and `inventory_state = reserved`.
6.  Write history/activity.
7.  Commit.

### 19.4 Dispatch order

1.  Lock order, reservation and stock rows.
2.  Confirm the order is eligible for dispatch.
3.  Decrease On-hand by dispatched quantity.
4.  Decrease Reserved by the consumed reservation quantity.
5.  Mark reservations consumed.
6.  Capture Average Cost on each line for dispatched quantity.
7.  Write On-hand and Reserved movements.
8.  Set status Dispatched and inventory state Deducted.
9.  Write history/activity.
10. Commit.

Courier API calls must occur outside the database transaction. Persist
attempt/result separately; do not hold stock locks while waiting on an
external HTTP request.

### 19.5 Purchase receiving

1.  Lock purchase and affected purchase lines.
2.  Lock inventory balance rows for receiving store/variants.
3.  Validate actual unit costs, remaining quantities and over-receive
    permission/reason.
4.  Insert receiving batch and batch lines.
5.  Increase On-hand and write movements.
6.  Recalculate Average Cost per variant using all stores' eligible
    stock quantity and existing average.
7.  Update Purchase Cost to the latest actual receiving cost.
8.  Update purchase received and over-received quantities/status.
9.  Write activity.
10. Commit.

### 19.6 Return receipt and inspection

Return receipt: 1. Lock order, return and selected line rows. 2.
Validate the return quantity and split partial order lines if needed. 3.
On physical receipt, increase Pending Inspection and write movements. 4.
Mark return/line states and warnings. 5. Commit.

Inspection: 1. Lock pending inspection balance rows and return lines. 2.
Validate restocked + damaged equals inspected quantity. 3. Decrease
Pending Inspection; increase On-hand for restocked and Damaged for
damaged. 4. Write movements, inspection records, status/history and
activity. 5. Commit.

### 19.7 Create exchange order

1.  Lock original order and selected original line rows.
2.  Revalidate selected quantities are Delivered and not already in an
    active exchange.
3.  If selection token exists, verify owner, expiry and unused status.
4.  Create the new ordinary order and its ordinary order
    lines/pricing/totals.
5.  Insert `exchange_order_links` for the selected original line
    quantities.
6.  Change selected original quantities to Exchange Processing.
7.  Consume the selection token.
8.  Write original/new order history and activity.
9.  Commit all steps together.

If the new order fails, no exchange link is committed and original lines
remain Delivered. No old-product/new-product mapping is stored. No
original value is deducted from the new order COD.

### 19.8 Exchange order delivered/cancelled

-   When exchange order is Delivered, update its exchange links to
    `exchanged` and the covered original lines to Exchanged.
-   If cancelled before delivery, revert links and original lines to
    Delivered.
-   If original goods were already received, apply the
    administrator-only goods-receipt reversal rules. A receipt may be
    reversed only while units remain in Pending Inspection; otherwise
    use an audited inventory correction. Never delete the receipt or its
    movements.

### 19.9 Record refund

1.  Lock order and active refunds.
2.  Determine applicable collected amount: courier-collected amount when
    known; otherwise customer collectable amount; In-store uses amount
    paid.
3.  Sum existing active refunds.
4.  Enforce remaining refundable amount unless authorised override and
    reason.
5.  Insert refund, activity log and update report projections if any.
6.  Commit.

### 19.10 Match courier payment / allocate deductions

-   Lock payment and relevant association rows.
-   Enforce at most one active payment association per order.
-   On replacement, deactivate prior association with actor/time/reason
    and insert new active association.
-   For manual deduction allocation, lock payment row and ensure total
    active allocations by deduction type do not exceed the payment
    aggregate.
-   Preserve unallocated remainder at payment level.
-   Update settlement projection/warnings in the same transaction.

### 19.11 Administrator status override

1.  Build preview from current order/line statuses, reservations,
    physical movements and current stock.
2.  Return the preview to the UI; do not apply changes yet.
3.  On confirmation, re-lock order, lines, reservations and affected
    inventory rows.
4.  Recompute preview. If it differs from the confirmed preview or
    record version, return a conflict and require a new review.
5.  Apply only the target status and inventory state changes supported
    by policy.
6.  Never fabricate delivery, return, inspection, courier or settlement
    events. Never alter Pending Inspection/Damaged buckets
    automatically.
7.  Record before/after state, preview, reason and actor.
8.  Commit.

------------------------------------------------------------------------

## 20. Concurrency, locking and idempotency

-   Lock stock balance rows using `SELECT ... FOR UPDATE` inside InnoDB
    transactions.
-   When locking multiple variants, always lock in ascending
    `variant_id` (and then `store_id`) order to reduce deadlocks.
-   Use optimistic `version` checks on mutable records. Increment
    `version` on each successful update.
-   Use idempotency keys for order creation, refunds, stock adjustments,
    purchase receiving, transfer confirmation/receipt, exchange creation
    and payment allocation.
-   Store courier webhook event IDs uniquely per provider. Store
    duplicate events as duplicate/ignored only if useful for
    diagnostics; never repeat their effects.
-   Process webhook state transitions with provider event time/sequence
    where available. Persist out-of-order events and prevent regression
    to older states.
-   If a deadlock occurs, retry the complete transaction a small bounded
    number of times with the same idempotency key.
-   Do not use MyISAM.
-   Do not rely on UI disabled buttons for concurrency safety.

------------------------------------------------------------------------

## 21. Reporting data and event dates

Use the following event date for each report:

  Report                        Date basis
  ----------------------------- -----------------------------------------
  Sales / realised revenue      `order_lines.delivered_at`
  Order volume                  `orders.order_date`
  Product/variant performance   Delivered line date and line snapshots
  Purchases received            `receiving_batches.received_at`
  Purchase commitments          `purchases.purchase_date`
  Refunds                       `refunds.refund_date`
  Courier settlement            `courier_payments.paid_at`
  Stock movement                `inventory_movements.created_at`
  Transfer activity             Sent/received/cancelled event timestamp

Date ranges are inclusive in Asia/Dhaka. Use UTC storage but convert the
local date boundaries to UTC before querying.

Profit must follow the line-level rules in `policy.md`: delivered lines
realise sales and cost; returned restocked quantities reverse cost;
damaged returns retain cost as loss; refunds reduce profit; courier
deductions are included as reported/allocated. Do not count a
dispatched-but-undelivered line as realised sales.

------------------------------------------------------------------------

## 22. Data integrity and deletion rules

1.  Do not hard-delete products, variants, customers, suppliers, stores,
    users, orders, purchases, transfers, refunds, receipts, movements,
    courier events, payment associations or audit records once
    referenced by history.
2.  Archive/deactivate master data instead.
3.  Foreign keys for transaction history use `RESTRICT`, not cascading
    deletion.
4.  Join tables such as `role_permissions`, `user_stores` and
    `variant_attribute_values` may cascade only when deleting an unused
    parent is explicitly permitted; historical variants should not be
    deleted.
5.  A return, inspection, refund, transfer receipt, purchase receipt,
    courier event and stock movement is immutable after posting. Correct
    mistakes using a separate reversal/correction transaction.
6.  Product/customer/address changes never update historical snapshots.
7.  Use decimal arithmetic and server-side calculation for every
    monetary total.
8.  The API must never accept direct writes to `inventory_balances`,
    `average_cost`, `settlement_status`, or derived order totals.

------------------------------------------------------------------------

## 23. Migration and deployment plan

1.  Confirm MySQL version, database name, collation, timezone
    configuration and available privileges in Hostinger.
2.  Configure the application to connect to the already provisioned
    database. Do not attempt `CREATE DATABASE`.
3.  Create versioned migrations in source control. Each migration must
    be repeatable-safe and have a corresponding rollback strategy where
    rollback is safe.
4.  Run migrations against a staging copy first, then the provisioned
    production database.
5.  Create tables in FK dependency order: settings/stores/users/roles;
    catalog; inventory; suppliers/purchases; customers; orders; courier;
    returns/exchanges/refunds; payments; audit/notifications.
6.  Seed required permissions, Administrator role, default settings,
    reason lists and document sequences. Do not seed fake sales, stock
    or customer records in production.
7.  If opening stock is imported, create inventory balances and matching
    opening-balance movements in one controlled import. Record the
    import actor/date/source.
8.  Create at least one active store and one active Administrator
    through a secure installation/seed process.
9.  Verify indexes and foreign keys after migration.
10. Test backup and restore using the hosting provider's available
    database tools. Back up database and uploaded media together.
11. Never run destructive migrations that drop columns/tables containing
    production history without a verified backup and explicit approval.

------------------------------------------------------------------------

## 24. Minimum database acceptance checks

The implementation is not complete until these checks pass:

-   A variant can have one inventory balance row per store and no
    duplicate pair.
-   Available always equals On-hand minus Reserved.
-   Confirming two concurrent orders for the last unit cannot reserve
    the same unit twice.
-   Dispatch consumes reservation and On-hand exactly once.
-   In-store order creation deducts stock once and records amount paid
    equal to total.
-   An online Pending/Pre-order order has no reservation.
-   Purchase receiving writes an immutable batch, updates On-hand,
    Purchase Cost and Average Cost atomically.
-   Average Cost includes On-hand + Pending Inspection + In Transit
    across all stores and excludes Damaged.
-   A transfer moves source stock to In Transit and then to destination
    On-hand without changing Average Cost.
-   A partial return splits the line and preserves exact line amount and
    cost totals.
-   Inspection moves Pending Inspection to either On-hand or Damaged
    with exact quantities.
-   Exchange selection can only use Delivered quantities and cannot be
    claimed concurrently twice.
-   Exchange order creation and original line status update either both
    commit or both roll back.
-   Exchange order COD uses only new order pricing and delivery charge;
    no original value is deducted.
-   Exchange cancellation restores original line status only under the
    defined workflow and does not erase any goods receipt history.
-   Multiple refunds are allowed but the total refundable limit is
    enforced unless authorised override.
-   One courier payment can be linked to many orders; an order has at
    most one active payment link.
-   Aggregate deductions remain on payment until manually allocated;
    unallocated amount is correct.
-   Replacing a payment association preserves the old association as
    inactive history.
-   Duplicate courier webhooks and duplicate API submissions do not
    repeat effects.
-   An administrator status override requires preview, reason and
    confirmation, and never rewrites physical stock history.
-   Reports use the event dates specified in `policy.md`.
-   Archived customers can be restored without changing historical order
    snapshots.
-   Activity history records all high-impact actions and cannot be
    edited through the application.

------------------------------------------------------------------------

## 25. Implementation notes for the coding agent

-   Treat this document as the database-level design, not permission to
    invent new business workflows.
-   Implement service/repository methods for each stock/financial
    operation; do not scatter raw stock updates across controllers.
-   Keep schema migrations, ORM models, API serializers and validation
    rules aligned.
-   Use explicit database transactions for every operation listed in
    section 19.
-   Keep the database compatible with the actual MySQL version available
    on Hostinger.
-   If an ORM cannot express a needed lock or atomic update safely, use
    a parameterised raw SQL statement inside the transaction.
-   Document any deliberate deviation from this schema and explain how
    it preserves the same constraints and behaviour.
