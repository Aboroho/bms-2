# API Contract
## Shoes & Bags Business Management System

**Purpose:** Defines the API resources, routes, payloads, validation, permissions, transaction boundaries, side effects and acceptance scenarios required to implement the UI workflows and business rules. The API must implement `uiflow.md` and `policy.md` without introducing different business behaviour.

## 0. How to use this contract

### 0.1 Authority and interpretation

`uiflow.md` defines the primary user journeys and screen actions. `policy.md` defines the authoritative business rules and inventory/financial consequences. This document defines the technical API contract that implements both. If an API example conflicts with either specification, the UI workflow and business policy take precedence and the API implementation must be corrected.

Labels used in this document:

- **Required behaviour** — mandatory for compatibility with the application workflow.
- **Recommended contract** — technical design detail selected to make the required behaviour reliable.

### 0.2 API design principles

1. Use resource-oriented routes for reads and CRUD, and explicit action endpoints for workflow transitions.
2. Validate permissions, store assignment, record state and business rules on the server.
3. Execute stock, cost, order status, refund, payment association and activity changes in database transactions.
4. Use idempotency keys for all externally retryable writes and webhook processing.
5. Use optimistic concurrency and atomic stock validation to prevent stale writes and overselling.
6. Keep courier-provider code behind provider adapters.
7. Preserve immutable stock movements, receiving batches, order snapshots, refunds, webhook events and association history.
8. Use exact decimal arithmetic for money. Never use binary floating-point for financial calculations.
9. Keep internal order status, courier status and settlement status separate.
10. Do not let a status-only update bypass a workflow action or its inventory preview.

### 0.3 Suggested route conventions

| Item | Convention |
|---|---|
| API prefix | `/api/v1` |
| Content type | `application/json; charset=utf-8` |
| Field names | `camelCase` |
| IDs | Opaque IDs in URLs; document numbers are separate |
| Date-only | `YYYY-MM-DD` |
| Timestamp | ISO 8601 with offset; business timezone `Asia/Dhaka` |
| Currency | BDT; decimal strings with two decimal places |
| Quantity | Integer |
| Enum wire values | `snake_case` |
| Deletion | Archive/deactivate when history exists |
| Pagination | `page`, `perPage`, `sort`, `direction`; default 25, maximum 100 |

Examples use representative IDs and values.

## 1. Common HTTP contract

### 1.1 Authentication

All routes are authenticated except:

- `POST /api/v1/auth/login`
- Courier webhook routes under `/api/v1/webhooks/couriers/{providerCode}`

For the same-origin web application, use secure HttpOnly session cookies, CSRF protection for state-changing requests, and server-side session revocation. Do not accept a user ID supplied by the client as proof of identity. If a separate trusted client is added later, define a separate token flow without weakening browser-session security.

Recommended session routes:

| Method and route | Permission | Purpose |
|---|---|---|
| `POST /auth/login` | Public | Authenticate a user |
| `POST /auth/logout` | Authenticated | End the current session |
| `GET /auth/me` | Authenticated | Return the current user, assigned stores, primary store, role, and effective permissions |
| `POST /auth/change-password` | Authenticated | Change the current user's password |
| `POST /auth/forgot-password` | Public, if enabled | Start password recovery |
| `POST /auth/reset-password` | Public, if enabled | Complete password recovery using a one-time token |

**Login request**

```json
{
  "usernameOrEmail": "staff@example.com",
  "password": "user-entered-password"
}
```

**Successful login response**

```json
{
  "data": {
    "user": {
      "id": "usr_01",
      "name": "Example Staff",
      "role": {
        "id": "role_sales",
        "name": "Sales"
      },
      "assignedStores": [
        {
          "id": "store_dhk",
          "name": "Dhaka Store",
          "isPrimary": true
        }
      ],
      "permissions": [
        "orders.view",
        "orders.create",
        "orders.confirm",
        "inventory.view"
      ]
    }
  }
}
```

The session credential is delivered using the selected authentication mechanism; do not expose password hashes or secrets in JSON.

### 1.2 Standard success response

For a single resource or action:

```json
{
  "data": {
    "id": "ord_01",
    "orderNumber": "ORD-000123"
  },
  "meta": {
    "requestId": "req_01"
  }
}
```

For a list:

```json
{
  "data": [],
  "meta": {
    "page": 1,
    "perPage": 25,
    "totalItems": 143,
    "totalPages": 6,
    "sort": "createdAt",
    "direction": "desc"
  }
}
```

For an action with a preview or a partial result, return the action-specific fields inside `data`.

### 1.3 Standard error response

Use meaningful HTTP status codes and a stable machine-readable error code.

```json
{
  "error": {
    "code": "INSUFFICIENT_AVAILABLE_STOCK",
    "message": "Inventory validation failed.",
    "fields": {},
    "details": {
      "shortages": [
        {
          "variantId": "var_01",
          "sku": "SANDAL-BLK-39",
          "required": 3,
          "available": 1,
          "shortBy": 2
        }
      ]
    },
    "requestId": "req_01"
  }
}
```

Recommended status codes:

| HTTP | Use |
|---|---|
| `400` | Malformed request or invalid query syntax |
| `401` | Missing or invalid authentication |
| `403` | Authenticated user lacks permission or store access |
| `404` | Resource does not exist or is outside the user's permitted scope |
| `409` | State conflict, duplicate association, stale version, idempotency conflict, or business-rule conflict |
| `422` | Field validation or business validation failure |
| `429` | Rate limit |
| `500` | Unexpected server failure |
| `502` / `503` | External courier/provider unavailable |

Do not return stack traces, SQL errors, API secrets, or internal file paths.

### 1.4 List query parameters

Use the following common parameters where relevant:

| Parameter | Meaning |
|---|---|
| `page` | 1-based page number |
| `perPage` | 10, 25, 50, or 100 |
| `sort` | Whitelisted sortable field |
| `direction` | `asc` or `desc` |
| `search` | Server-side search |
| `from` / `to` | Inclusive date range in business timezone |
| `storeId` | Filter to one permitted store |
| `storeScope=all` | Consolidated scope; only where the user is allowed to see all relevant stores |
| `status` | One or more comma-separated statuses |
| `includeArchived` | Include archived resources when the user has permission |

The UI debounces search by 300 ms and stores search, filters, sort, and page in the URL. These are client behaviours; the server must still validate and whitelist all query parameters.

### 1.5 Permissions and store scope

Use the exact permission keys from `uiflow.md` Appendix A. Check permissions in API middleware and, for store-sensitive actions, check the target store against the authenticated user's assigned stores.

Administrators may operate across all stores as defined in BP-02. Staff may see other stores' stock read-only, but cannot create orders, receive stock, adjust stock, or transfer stock out from an unassigned store.

Costs must be omitted or redacted unless the user has `costs.view`. Profit fields and profit reports require `reports.profit`. Do not rely on the UI to hide sensitive fields.

### 1.6 Idempotency

Every write request should send:

```http
Idempotency-Key: 8c7c0c3b-4f5d-4e55-a0bb-4bb4e5f4d001
```

Recommended behaviour:

- Scope the key to the authenticated user and operation.
- Store the request hash and the completed response.
- Repeating the same key with the same request returns the original response without repeating effects.
- Reusing the same key with a different payload returns `409 IDEMPOTENCY_KEY_REUSED`.
- Keep idempotency records long enough to cover delayed retries; 24–72 hours is a practical starting point.

This is especially important for receiving, transfer confirmation/receipt, dispatch, returns, inspection, refunds, payment sync, and courier webhook processing.

### 1.7 Optimistic concurrency

Editable records return a numeric `version` field. Updates and actions that depend on a previously loaded record must send that version:

```json
{
  "version": 7,
  "note": "Updated customer delivery instructions."
}
```

If the current database version is no longer 7, return:

```http
409 Conflict
```

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "This record was changed by another user. Reload to see the latest version.",
    "details": {
      "currentVersion": 8,
      "updatedBy": "usr_02",
      "updatedAt": "2026-12-08T14:15:00+06:00"
    }
  }
}
```

### 1.8 Money and calculation rules

- Serialize BDT amounts as strings, for example `"12500.00"`.
- Calculate using a decimal library or database decimal type.
- Round to two decimal places at the points specified by the business rules. The order UI specifies rounding to two decimals per line.
- Return calculated totals from the server. The UI may preview calculations, but the server is authoritative.
- Never accept client-supplied `averageCost`, `productCostSnapshot`, `netProfit`, `available`, or other derived values as trusted write input.

### 1.9 Activity logging

For important mutations, write an activity entry in the same database transaction as the mutation. Include:

- actor user ID, or `System` for automated actions;
- timestamp;
- action and module;
- resource reference;
- reason where required;
- before and after values where relevant;
- request/correlation ID.

Log all overrides and reason-bearing actions. Log permission-denied attempts when security-relevant, as required by the activity-history rules in `policy.md` and `uiflow.md`.

### 1.10 Transaction and external-service boundary

For inventory and finance operations, one database transaction should update the business record, related balances, movement ledger, and activity history together.

For courier calls, do not keep a database transaction open while waiting on the courier network. Use a two-step pattern:

1. Validate and record an operation attempt or outbox job.
2. Call the provider adapter.
3. Persist the confirmed provider result, or a failure requiring retry/manual resolution.

Never mark a courier submission or cancellation as successful merely because the request was sent.

---

## 2. Core resource and status model

### 2.1 Main resource groups

| Resource | Main purpose |
|---|---|
| Users, roles, permissions | Authentication and access control |
| Stores and settings | Business configuration and store scope |
| Products, variants, attributes, categories, brands, media | Catalog |
| Inventory balances, movements, adjustments, transfers | Stock control |
| Suppliers, purchases, receiving batches | Purchasing and cost recalculation |
| Customers, addresses | Customer directory and order snapshots |
| Orders, order lines | Sales and order workflow |
| Courier submissions, courier events | Provider interaction and delivery updates |
| Returns, inspections, exchange links | Returned goods lifecycle |
| Refunds | Money returned to customers |
| Courier payments and payment-order associations | COD reconciliation |
| Notifications, activity entries | Operational visibility and audit |
| Reports and exports | Reporting |

### 2.2 Order status enums

Use these wire values for `internalStatus`:

```text
pending
on_hold
pre_order
confirmed
ready_to_dispatch
dispatched
delivered
partially_delivered
return_processing
returned
damaged
exchange_processing
partially_exchanged
exchanged
cancelled
```

The UI may display title-case labels. Do not use the courier's status as `internalStatus`.

After dispatch, calculate the order's internal status from its line statuses using BP-48. The API should return the derived order status and should not accept arbitrary status updates from ordinary order-edit endpoints.

### 2.3 Other order dimensions

- `courierStatus`: provider's own status/wording, normalised only enough for consistent filtering.
- `settlementStatus`: `not_applicable`, `unsettled`, `in_payment`, `settled`.
- `hasSettlementDiscrepancy`: independent boolean.
- `inventoryState`: `none`, `reserved`, or `deducted`, used for administrator override previews.
- `warnings`: structured persistent warnings such as `courier_sync_required`, `line_resolution_needed`, `courier_status_conflict`, `pending_inspection`, and `exchange_goods_not_received`.

### 2.4 Inventory bucket meanings

Per variant and store:

- `onHand`: physical sellable units, including units reserved for orders.
- `reserved`: subset of on-hand held by Confirmed or Ready to Dispatch orders.
- `available = onHand - reserved`.
- `pendingInspection`: returned units that cannot yet be sold.
- `damaged`: inspected damaged units; excluded from valuation.
- `inTransit`: confirmed transfer quantity not yet received; shown separately and business-wide for valuation.

### 2.5 Recommended common record fields

Where applicable, resources should expose:

```json
{
  "id": "resource_01",
  "createdAt": "2026-12-08T10:00:00+06:00",
  "createdBy": {
    "id": "usr_01",
    "name": "Example Staff"
  },
  "updatedAt": "2026-12-08T11:00:00+06:00",
  "updatedBy": {
    "id": "usr_01",
    "name": "Example Staff"
  },
  "version": 3
}
```

Do not add mutable `updatedAt` semantics to immutable ledger rows; movement and receiving history should be append-only.

---

## 3. Dashboard, notifications, and overview

### 3.1 Overview

| Method and route | Permission | Use case |
|---|---|---|
| `GET /overview` | Authenticated | Load summary cards for a store scope and reporting period |
| `GET /overview/charts` | Authenticated | Load chart datasets |
| `GET /overview/alerts` | Authenticated | Load condition-driven alert groups |

**`GET /overview` query**

```text
?period=last_30_days&from=2026-11-08&to=2026-12-08&storeScope=assigned
```

Supported period presets: `today`, `last_7_days`, `last_30_days`, `this_month`, `custom`. Backlog status counts are current; period-sensitive cards follow the selected period. Today's Sales and Today's Orders always refer to today in `Asia/Dhaka`, as specified by the UI.

**Response example**

```json
{
  "data": {
    "today": {
      "sales": "12500.00",
      "orders": 8
    },
    "backlog": {
      "pending": 12,
      "preOrder": 3,
      "onHold": 1,
      "confirmed": 7,
      "readyToDispatch": 4,
      "dispatched": 9
    },
    "period": {
      "from": "2026-11-08",
      "to": "2026-12-08",
      "deliveredOrders": 38,
      "outstandingCourierSettlements": "42750.00",
      "profit": {
        "amount": "18400.00",
        "marginPercent": "18.40",
        "isProvisional": true
      }
    },
    "inventory": {
      "lowStockVariants": 6,
      "outOfStockVariants": 2,
      "pendingInspectionUnits": 4
    }
  }
}
```

**Important:** Do not use customer collectable as realised sales. The dashboard's ordered/collectable metrics and profitability metrics have different definitions.

### 3.2 Charts

`GET /overview/charts?period=last_30_days&storeScope=assigned`

Return data series for:

- sales over time: daily customer collectable for non-cancelled orders;
- orders by status;
- sales by channel;
- best-selling base products, with variant breakdown available in tooltip data;
- inventory distribution by store, Available and Reserved segments;
- courier performance, including delivered, returned and partially delivered percentages.

The API returns data points and labels; chart rendering remains a frontend responsibility.

### 3.3 Alerts

`GET /overview/alerts`

Return grouped `critical`, `warning`, and `information` arrays. Each alert should have a stable `code`, count, display message, and a server-generated target URL or route descriptor. Alerts are condition-driven, not manually dismissible. They clear when the underlying condition clears.

### 3.4 Notifications

| Method and route | Permission | Use case |
|---|---|---|
| `GET /notifications?limit=20` | Authenticated | Get the latest 20 notifications relevant to the user's stores |
| `PATCH /notifications/{notificationId}` | Authenticated | Mark a notification read/unread |
| `POST /notifications/read-all` | Authenticated | Mark all current user's notifications read |

**Patch request**

```json
{
  "isRead": true,
  "version": 1
}
```

Notifications should link to the related order, transfer, payment, or filtered list. A user's read state is personal and does not clear an operational warning.

---

## 4. Catalog API

### 4.1 Products

| Method and route | Permission | Use case |
|---|---|---|
| `GET /products` | `products.view` | List/search/filter products with variants |
| `POST /products` | `products.create` | Create a base product and its variants |
| `GET /products/{productId}` | `products.view` | Load product detail, images, variants, and stock summary |
| `PATCH /products/{productId}` | `products.edit` | Edit product fields and permitted variant configuration |
| `POST /products/{productId}/activate` | `products.edit` | Activate a product |
| `POST /products/{productId}/deactivate` | `products.edit` | Deactivate a product |
| `POST /products/{productId}/archive` | `products.archive` | Archive a product |
| `POST /products/{productId}/restore` | `products.restore` | Restore an archived product as Inactive |
| `DELETE /products/{productId}` | `products.delete` | Permanently delete only if no transaction or stock history exists |
| `GET /products/{productId}/history` | `products.view` | View product activity/history |

**List query examples**

```text
GET /products?search= sandal &status=active&categoryId=cat_01&brandId=brand_01&hasDiscountPrice=true&page=1&perPage=25
```

Search must match product title, base SKU, and variant SKU. A variant-SKU match should include the parent product and identify the matching variant.

**Create request**

```json
{
  "title": "Elegant Sandal",
  "slug": "elegant-sandal",
  "baseSku": "ES-100",
  "categoryId": "cat_01",
  "brandId": "brand_01",
  "description": "Product description",
  "status": "active",
  "purchaseCost": "550.00",
  "sellingPrice": "1200.00",
  "discountPrice": "1050.00",
  "attributes": [
    {
      "attributeId": "attr_color",
      "valueIds": ["val_black", "val_white"]
    },
    {
      "attributeId": "attr_size",
      "valueIds": ["val_38", "val_39"]
    }
  ],
  "variants": [
    {
      "combination": ["val_black", "val_38"],
      "sku": "ES-100-BLK-38",
      "purchaseCostOverride": null,
      "sellingPriceOverride": null,
      "discountPriceOverride": null,
      "lowStockThreshold": 3,
      "status": "active"
    }
  ],
  "images": {
    "primaryUploadId": "media_01",
    "primaryUrl": null,
    "gallery": [
      {
        "uploadId": "media_02",
        "url": null,
        "position": 1
      }
    ]
  },
  "seoTitle": "Elegant Sandal",
  "seoDescription": "Elegant ladies sandal"
}
```

The server must generate the full Cartesian combination set from active attribute values, unless the payload uses a documented explicit variant-configuration mode. The example's `variants` array illustrates editable attributes for generated rows, not permission to create duplicate combinations. A product without attributes receives one `Default` variant whose SKU equals the base SKU.

**Create/edit validations**

- Base SKU and all variant SKUs are globally unique across products and variants.
- Slug is unique.
- No duplicate attribute combination.
- No more than 500 variants.
- At least one active variant.
- Discount price must be lower than the effective selling price.
- Variant values and base product/category/brand must be valid and active for new assignment.
- Purchase Cost is optional and visible/writable only with `costs.view`.
- Average Cost is always server-calculated and read-only.
- Once history exists, do not hard-delete a historical product or variant. Apply the UI's attribute-change rules and deactivate historical variants when removal is not permitted.
- Product snapshots in existing orders, purchases, and movements must not change when catalog fields change.

**Response fields**

Return product fields, image fallback information, variants, and `version`. Cost fields must be omitted unless `costs.view` is granted. Variant list responses should include `sku`, `combination`, effective prices, active status, and optionally stock hints when the calling screen needs them.

### 4.2 Variants

| Method and route | Permission | Use case |
|---|---|---|
| `GET /variants/{variantId}` | `products.view` | Read one variant |
| `PATCH /variants/{variantId}` | `products.edit` | Edit SKU, price overrides, Purchase Cost, image, status, and low-stock threshold |
| `GET /inventory/variants/{variantId}/stock` | `inventory.view` | Read store-level stock and consolidated buckets |
| `GET /inventory/variants/{variantId}/movements` | `inventory.view` | Read the variant movement ledger |

Do not expose an API that lets clients directly edit Average Cost or stock bucket balances.

For attribute/value changes on an existing product, the UI's **Review variant changes** dialog needs a server preview before commit:

| Method and route | Permission | Use case |
|---|---|---|
| `POST /products/{productId}/variant-changes/preview` | `products.edit` | Preview kept, new, removed, and deactivated variants before saving |

The preview request contains the proposed active attribute/value IDs and current product `version`. The response lists generated combinations/SKUs and explains which historical variants will be deactivated rather than deleted. The final `PATCH /products/{productId}` must revalidate the same proposal and version.

**Variant update request**

```json
{
  "version": 4,
  "sku": "ES-100-BLK-38",
  "purchaseCostOverride": "575.00",
  "sellingPriceOverride": null,
  "discountPriceOverride": "1090.00",
  "lowStockThreshold": 4,
  "status": "active",
  "image": {
    "uploadId": "media_03",
    "url": null
  }
}
```

`null` for an override means reset to inherited. Distinguish this from omitting a property, which means leave it unchanged.

### 4.3 Product and variant stock hints

`GET /variants/{variantId}/stock?storeId=store_dhk`

**Response**

```json
{
  "data": {
    "variantId": "var_01",
    "storeId": "store_dhk",
    "onHand": 12,
    "reserved": 3,
    "available": 9,
    "pendingInspection": 2,
    "damaged": 1,
    "inTransit": 4,
    "lowStockThreshold": 3,
    "stockStatus": "normal"
  }
}
```

`inTransit` is normally a business-wide value, not stock available at the queried store. Clearly document its scope in the response.

### 4.4 Attributes, values, categories, and brands

All catalog settings require `catalog_settings.manage`.

| Method and route | Use case |
|---|---|
| `GET /catalog/attributes` | List attributes and values |
| `POST /catalog/attributes` | Create attribute |
| `PATCH /catalog/attributes/{attributeId}` | Rename or change attribute status |
| `DELETE /catalog/attributes/{attributeId}` | Delete only when no variants use it |
| `POST /catalog/attributes/{attributeId}/values` | Add a value |
| `PATCH /catalog/attributes/{attributeId}/values/{valueId}` | Rename, reorder, recolour, or deactivate a value |
| `DELETE /catalog/attributes/{attributeId}/values/{valueId}` | Delete only when unused |
| `GET /catalog/categories` | Get category tree |
| `POST /catalog/categories` | Create category or child |
| `PATCH /catalog/categories/{categoryId}` | Rename, move, activate, or deactivate |
| `DELETE /catalog/categories/{categoryId}` | Delete only when it has no products or child categories |
| `GET /catalog/brands` | List brands |
| `POST /catalog/brands` | Create brand |
| `PATCH /catalog/brands/{brandId}` | Edit or activate/deactivate brand |
| `DELETE /catalog/brands/{brandId}` | Delete only when unused |

**Attribute create request**

```json
{
  "name": "Color",
  "status": "active"
}
```

**Value create request**

```json
{
  "value": "Black",
  "skuCode": "BLK",
  "colourHex": "#111111",
  "position": 1,
  "status": "active"
}
```

SKU code is optional, uppercase letters/digits, and unique within the attribute. A used value cannot be deleted; it may be deactivated. Renaming a value must not mutate historical transaction snapshots.

**Category request**

```json
{
  "name": "Sandals",
  "parentId": "cat_shoes",
  "status": "active"
}
```

Reject moving a category under its own descendant. Reject deletion while products or child categories exist.

**Brand request**

```json
{
  "name": "Example Brand",
  "status": "active"
}
```

### 4.5 Media and images

The UI supports JPG, PNG, WebP uploads up to 5 MB, and validated external HTTP(S) image URLs.

Recommended routes:

| Method and route | Use case |
|---|---|
| `POST /media` | Upload an image as `multipart/form-data` |
| `GET /media/{mediaId}` | Read image metadata or an authorised image URL |
| `DELETE /media/{mediaId}` | Delete an unreferenced upload, subject to retention rules |
| `POST /media/validate-url` | Validate and preview an external image URL |

**Upload response**

```json
{
  "data": {
    "id": "media_01",
    "fileName": "product-front.webp",
    "mimeType": "image/webp",
    "sizeBytes": 183421,
    "url": "https://example.invalid/media/media_01"
  }
}
```

Do not trust a URL's extension alone. Validate content type and file size. Do not delete a file still referenced by a product or historical record.

---

## 5. Inventory API

### 5.1 Inventory list and summary

| Method and route | Permission | Use case |
|---|---|---|
| `GET /inventory` | `inventory.view` | Product/variant inventory list |
| `GET /inventory/summary` | `inventory.view` | Inventory summary cards and valuation |
| `GET /inventory/variants/{variantId}` | `inventory.view` | Read bucket balances by store |
| `GET /inventory/variants/{variantId}/movements` | `inventory.view` | Read movement history |

**List query examples**

```text
GET /inventory?storeScope=all&stockStatus=low,out_of_stock&categoryId=cat_01&search=ES-100&page=1&perPage=25
```

`available = onHand - reserved`. Low, out-of-stock, and negative stock indicators must use Available, not On-hand.

**Inventory summary response**

```json
{
  "data": {
    "onHandUnits": 240,
    "reservedUnits": 18,
    "availableUnits": 222,
    "lowStockVariants": 6,
    "outOfStockVariants": 2,
    "pendingInspectionUnits": 4,
    "damagedUnits": 3,
    "valuation": {
      "onHandAndPendingInspection": "185000.00",
      "inTransit": "12000.00",
      "total": "197000.00"
    }
  }
}
```

Valuation requires `costs.view` and follows BP-16: `(On-hand + Pending Inspection + In Transit) × Average Cost`; Damaged is excluded. Keep In Transit separately identifiable.

### 5.2 Inventory adjustments

| Method and route | Permission | Use case |
|---|---|---|
| `GET /inventory/adjustments` | `inventory.view` | List read-only adjustment history |
| `POST /inventory/adjustments` | `inventory.adjust` | Increase/decrease On-hand or write off Damaged stock |
| `GET /inventory/adjustments/{adjustmentId}` | `inventory.view` | Read one adjustment |

**Create request — sellable stock**

```json
{
  "storeId": "store_dhk",
  "variantId": "var_01",
  "bucket": "on_hand",
  "direction": "decrease",
  "quantity": 2,
  "reason": "stock_count_correction",
  "note": "Physical count was two units lower.",
  "override": {
    "enabled": false,
    "reason": null
  }
}
```

**Create request — Damaged write-off**

```json
{
  "storeId": "store_dhk",
  "variantId": "var_01",
  "bucket": "damaged",
  "direction": "decrease",
  "quantity": 1,
  "reason": "write_off_damaged",
  "note": "Unusable damaged unit."
}
```

Rules:

- Store must be assigned to the user.
- Quantity must be a whole number greater than zero.
- Reason is required. If reason is `other`, note is required.
- Decreasing On-hand cannot make Available negative unless an authorised administrator enables override and supplies a reason.
- Damaged stock can only decrease through a write-off adjustment.
- Adjustment never changes Average Cost.
- Write the adjustment, movement, and activity entry atomically.
- Do not update stock directly through `PATCH /inventory`.

**Response**

```json
{
  "data": {
    "id": "adj_01",
    "adjustmentNumber": "ADJ-000001",
    "storeId": "store_dhk",
    "variantId": "var_01",
    "bucket": "on_hand",
    "quantityChange": -2,
    "reason": "stock_count_correction",
    "overrideApplied": false,
    "createdAt": "2026-12-08T12:00:00+06:00"
  }
}
```

### 5.3 Movement history

`GET /inventory/variants/{variantId}/movements`

Query parameters: `storeId`, `bucket`, `type`, `from`, `to`, `userId`, `includeReservationEvents`, pagination.

Movement types required by BP-13:

```text
purchase_receipt
order_dispatch
in_store_sale
return_receipt
exchange_receipt
inspection_restock
inspection_damaged
adjustment
damaged_write_off
transfer_out
transfer_in
reservation
reservation_release
override_reversal
```

**Response example**

```json
{
  "data": [
    {
      "id": "mov_01",
      "variantId": "var_01",
      "storeId": "store_dhk",
      "bucket": "on_hand",
      "movementType": "purchase_receipt",
      "quantityChange": 10,
      "balanceAfter": 22,
      "reference": {
        "type": "purchase_receipt",
        "id": "receipt_01",
        "number": "PUR-000001 / Batch 1"
      },
      "reason": null,
      "actor": {
        "id": "usr_01",
        "name": "Example Staff"
      },
      "createdAt": "2026-12-08T12:00:00+06:00"
    }
  ],
  "meta": {
    "page": 1,
    "perPage": 25,
    "totalItems": 1,
    "totalPages": 1
  }
}
```

Rows are append-only. Reservation events should be filterable separately because they affect Reserved/Available, not On-hand.

### 5.4 Transfers

| Method and route | Permission | Use case |
|---|---|---|
| `GET /transfers` | `transfers.view` | List transfers |
| `POST /transfers` | `transfers.create` | Create a Draft transfer |
| `GET /transfers/{transferId}` | `transfers.view` | Transfer detail and timeline |
| `PATCH /transfers/{transferId}` | `transfers.create` | Edit a Draft only |
| `POST /transfers/{transferId}/confirm` | `transfers.create` | Confirm & Send; deduct source On-hand and create In Transit |
| `POST /transfers/{transferId}/receive` | `transfers.receive` | Receive the full sent quantity at destination |
| `POST /transfers/{transferId}/cancel` | `transfers.create` | Cancel a Draft only |

**Create draft request**

```json
{
  "sourceStoreId": "store_dhk",
  "destinationStoreId": "store_ctg",
  "note": "Restocking Chattogram.",
  "lines": [
    {
      "variantId": "var_01",
      "quantity": 5
    },
    {
      "variantId": "var_02",
      "quantity": 3
    }
  ]
}
```

**Confirm request**

```json
{
  "version": 2,
  "confirmation": true
}
```

Confirming must revalidate Available quantities for every line. If any line fails, return `409 INSUFFICIENT_AVAILABLE_STOCK` with all shortages and make no stock changes. On success, decrement source On-hand, create In Transit quantities, change status to `in_transit`, and write movements/activity.

**Receive request**

```json
{
  "version": 3,
  "receivedAt": "2026-12-08T15:00:00+06:00",
  "note": "All sent units received."
}
```

Only staff assigned to the destination store may receive. Receiving adds the full sent quantity to destination On-hand, clears In Transit, and sets `received`. Partial receipt is not supported. Any shortage or loss discovered after receipt is documented and corrected by an inventory adjustment.

**Transfer response**

Include transfer number, source/destination, line snapshots, sent quantities, status, created/sent/received actor and timestamps, and activity timeline. A Draft cancellation must not affect stock. Cancelled is a terminal status available only from Draft and has no stock effect.

---

## 6. Purchasing and suppliers API

### 6.1 Suppliers

| Method and route | Permission | Use case |
|---|---|---|
| `GET /suppliers` | `suppliers.view` | Search and filter suppliers |
| `POST /suppliers` | `suppliers.manage` | Create supplier |
| `GET /suppliers/{supplierId}` | `suppliers.view` | Supplier detail and recent purchases |
| `PATCH /suppliers/{supplierId}` | `suppliers.manage` | Edit supplier |
| `POST /suppliers/{supplierId}/archive` | `suppliers.manage` | Archive a supplier with history |
| `DELETE /suppliers/{supplierId}` | `suppliers.manage` | Delete a supplier with no history |

Fields: `name` (required, unique), `contactPerson`, `phone`, `email`, `address`, `note`, `status`.

Purchases must keep a supplier snapshot so supplier edits do not alter historical purchases. A supplier with purchase history can only be archived.

### 6.2 Purchases

| Method and route | Permission | Use case |
|---|---|---|
| `GET /purchases` | `purchases.view` | List/filter purchases |
| `POST /purchases` | `purchases.create` | Create Pending purchase |
| `GET /purchases/{purchaseId}` | `purchases.view` | Purchase detail, lines, receipts, activity |
| `PATCH /purchases/{purchaseId}` | `purchases.edit` | Edit purchase according to receiving state |
| `POST /purchases/{purchaseId}/cancel` | `purchases.cancel` | Cancel before any receiving |
| `POST /purchases/{purchaseId}/receipts` | `purchases.receive` | Receive a batch of stock |

**Create purchase request**

```json
{
  "supplierId": "sup_01",
  "receivingStoreId": "store_dhk",
  "purchaseDate": "2026-12-08",
  "supplierInvoiceNumber": "INV-9001",
  "note": "December stock.",
  "lines": [
    {
      "variantId": "var_01",
      "quantityOrdered": 10,
      "plannedUnitCost": "550.00"
    },
    {
      "variantId": "var_02",
      "quantityOrdered": 5,
      "plannedUnitCost": null
    }
  ]
}
```

The UI selects base products, then quantities for their active variants. The API may accept flattened variant lines as above, but should return the base-product grouping needed by the UI. A purchase requires at least one variant quantity above zero. Planned unit cost is optional. Creating a purchase never changes stock.

**Purchase statuses**

```text
pending
partially_received
received
cancelled
```

**Edit behaviour**

- Before receiving, supplier, store, date, lines, quantities, and planned costs may be edited.
- After receiving starts, received quantities and actual costs are immutable.
- Remaining quantities and costs may be changed; quantity cannot be reduced below received quantity.
- Variants with received stock cannot be removed.
- New lines may be added.
- Cancel only while nothing has been received.

### 6.3 Receive stock

**Route**

`POST /purchases/{purchaseId}/receipts`

**Permission:** `purchases.receive`

**Request**

```json
{
  "version": 4,
  "receivingStoreId": "store_dhk",
  "receivedAt": "2026-12-08",
  "note": "First delivery batch.",
  "allowOverReceiving": false,
  "overReceivingReason": null,
  "lines": [
    {
      "variantId": "var_01",
      "quantityReceived": 6,
      "actualUnitCost": "560.00"
    },
    {
      "variantId": "var_02",
      "quantityReceived": 2,
      "actualUnitCost": "700.00"
    }
  ]
}
```

Rules:

- At least one line has `quantityReceived > 0`.
- Actual unit cost is mandatory and non-negative for every line whose quantity is above zero.
- Receiving date cannot be in the future.
- Quantity cannot exceed remaining ordered quantity unless the user has `purchases.receive_over`, includes a reason, and confirms.
- Receiving store must be assigned to the user.
- Each receiving batch preserves date, store, user, quantities, and actual costs. With authorised over-receiving, `remainingQuantity` is clamped at zero and `overReceivedQuantity` is tracked separately; the excess remains in the immutable receipt batch.

**Average Cost recalculation (BP-19)**

For each received variant:

```text
existingQuantity =
  max(0, sum(On-hand + Pending Inspection + In Transit across all stores))

newAverageCost =
  (
    existingQuantity * currentAverageCost
    + receivedQuantity * actualUnitCost
  )
  / (existingQuantity + receivedQuantity)
```

Damaged is excluded. If there is no prior quantity/value, use the received actual unit cost as the new Average Cost. Update the variant's Purchase Cost to the actual unit cost of this receiving batch. Receiving must update On-hand at the chosen receiving store, Average Cost, Purchase Cost, batch history, movements, and activity atomically.

**Response**

```json
{
  "data": {
    "receipt": {
      "id": "receipt_01",
      "purchaseId": "pur_01",
      "batchNumber": 1,
      "receivingStoreId": "store_dhk",
      "receivedAt": "2026-12-08",
      "lines": [
        {
          "variantId": "var_01",
          "quantityReceived": 6,
          "actualUnitCost": "560.00",
          "averageCostBefore": "520.00",
          "averageCostAfter": "533.33"
        }
      ]
    },
    "purchaseStatus": "partially_received"
  }
}
```

Return Average Cost preview/result only to users with `costs.view`.

---

## 7. Customers API

### 7.1 Customer search and matching

| Method and route | Permission | Use case |
|---|---|---|
| `GET /customers` | `customers.view` | List/search customers |
| `POST /customers/match-phone` | `customers.create` or `orders.create` | Find active customers matching a phone |
| `POST /customers` | `customers.create` | Manually create customer |
| `GET /customers/{customerId}` | `customers.view` | Customer details and purchase summary |
| `PATCH /customers/{customerId}` | `customers.edit` | Edit customer master data |
| `POST /customers/{customerId}/archive` | `customers.archive` | Archive customer with order history |
| `POST /customers/{customerId}/restore` | Administrator/customer restore permission | Restore archived customer |
| `DELETE /customers/{customerId}` | `customers.delete` | Delete only if there is no order history |

**Phone match request**

```json
{
  "phone": "01712345678"
}
```

**Response**

```json
{
  "data": {
    "matches": [
      {
        "id": "cus_01",
        "name": "Example Customer",
        "primaryPhone": "01712345678",
        "alternativePhone": "01812345678",
        "addressCount": 2,
        "defaultAddress": {
          "id": "addr_01",
          "address": "House 10, Road 2",
          "district": "Dhaka"
        },
        "orderCount": 12,
        "lastOrderAt": "2026-12-01T12:00:00+06:00"
      }
    ]
  }
}
```

Phone is not unique. Return every active match across primary and alternative numbers. Do not automatically merge customers or create a new customer when the phone is entered. The UI's chosen customer/new-customer decision is submitted with the order.

### 7.2 Customer creation and addresses

**Create request**

```json
{
  "name": "Example Customer",
  "primaryPhone": "01712345678",
  "alternativePhone": "01812345678",
  "notes": "Prefers evening delivery.",
  "addresses": [
    {
      "address": "House 10, Road 2",
      "district": "Dhaka",
      "additionalInformation": "Near the market.",
      "isDefault": true
    }
  ]
}
```

Customer may be created manually or automatically as part of order creation. For an online order, name, valid phone, and address/district are required. An in-store walk-in order may omit the customer and phone and must not create a customer record.

Recommended address routes:

| Method and route | Permission | Use case |
|---|---|---|
| `POST /customers/{customerId}/addresses` | `customers.edit` | Add address |
| `PATCH /customers/{customerId}/addresses/{addressId}` | `customers.edit` | Edit address |
| `POST /customers/{customerId}/addresses/{addressId}/set-default` | `customers.edit` | Set default address |
| `DELETE /customers/{customerId}/addresses/{addressId}` | `customers.edit` | Remove address |

Each order stores a customer and address snapshot. Editing the customer or address later must not change an existing order.

| `POST /customers/{customerId}/restore` | `customers.restore` | Restore an archived customer; historical order snapshots remain unchanged |

### 7.3 Customer detail response

Include contact data, addresses, default address, order count, total purchase value, average order value, last order date, and paginated related orders. The purchase-value definition must exclude orders in the states stated by `uiflow.md` section 6.1; do not treat it as cash collected.

---

## 8. Orders API

Orders are the central operational resource. All status and inventory transitions must use explicit action endpoints, not generic status field updates.

### 8.1 Order list and detail

| Method and route | Permission | Use case |
|---|---|---|
| `GET /orders` | `orders.view` | List, search, filter, and paginate orders |
| `POST /orders` | `orders.create` | Create an online, Other, In-store, or exchange order |
| `GET /orders/{orderId}` | `orders.view` | Order detail, items, financials, warnings, history |
| `PATCH /orders/{orderId}` | `orders.edit` | Edit order under state-dependent rules |
| `GET /orders/{orderId}/activity` | `orders.view` | Order activity/status history |
| `GET /orders/{orderId}/courier-events` | `orders.view` | Courier event history |
| `POST /orders/{orderId}/lines/{lineId}/mark-delivered` | `orders.line_status` | Manually mark one Dispatched line Delivered |
| `POST /orders/{orderId}/lines/resolve-partial-delivery` | `orders.line_status` | Resolve selected Dispatched lines after a Partially Delivered webhook |
| `POST /orders/bulk/status` | `orders.view` plus required action permission per order | Apply a normal status transition or admin override to eligible selected orders |
| `POST /orders/bulk/courier-submissions` | `orders.courier` | Submit eligible confirmed orders independently |

List search must include order number, customer name/phone, consignment ID, and courier tracking code. Filters include internal/courier/settlement status, date, channel, customer, phone, courier, store, courier payment status, product/variant, exchange flag, and district. Store filtering must enforce store visibility.

### 8.2 Create order

**Request**

```json
{
  "channel": "facebook",
  "orderDate": "2026-12-08T12:30:00+06:00",
  "storeId": "store_dhk",
  "internalNote": "Call before delivery.",
  "courierNote": "Fragile package.",
  "customer": {
    "mode": "existing",
    "customerId": "cus_01",
    "addressId": "addr_01"
  },
  "lines": [
    {
      "variantId": "var_01",
      "quantity": 2,
      "unitPrice": "1050.00",
      "lineDiscount": {
        "type": "fixed",
        "value": "100.00"
      }
    }
  ],
  "orderDiscount": {
    "type": "percentage",
    "value": "5.00"
  },
  "deliveryCharge": "80.00",
  "exchange": null
}
```

For a new customer:

```json
{
  "customer": {
    "mode": "new",
    "name": "New Customer",
    "primaryPhone": "01712345678",
    "alternativePhone": null,
    "address": {
      "address": "House 10, Road 2",
      "district": "Dhaka",
      "additionalInformation": "Near the market."
    }
  }
}
```

For an in-store walk-in sale, `channel` is `in_store`, customer may be omitted, and delivery charge must be zero/omitted. `amountPaid` is server-calculated and must equal the final customer collectable amount; clients may display the value but cannot submit a partial or alternate amount. The order is fully paid at creation.

For an exchange order, include:

```json
{
  "exchange": {
    "originalOrderId": "ord_original",
    "selectionId": "exsel_01"
  }
}
```

**Server behaviour**

- Validate the store is assigned to the user.
- Validate active variants and quantities. A variant may appear only once in the submitted lines; the UI merges repeated selections.
- Default unit price is variant discount price when present, otherwise selling price. Store list-price snapshot and actual charged unit price.
- Enforce `orders.edit_price` for manual price overrides.
- Apply line discount, then order discount according to UI rules. A fixed order discount cannot exceed product amount after line discounts; percentage is 0–100.
- Delivery charge is the only extra customer charge. It is hidden/forbidden for In-store.
- For online orders, require valid customer phone and address.
- If any online line quantity exceeds Available at the chosen store, create the order as `pre_order`; otherwise create it as `pending`.
- Pending orders do not reserve stock.
- Pre-orders cannot be confirmed. Moving them to Pending is a separate manual action after stock becomes available or unavailable variants are removed.
- In-store orders must not include out-of-stock variants. Create directly as `delivered`, deduct On-hand immediately, and store Average Cost snapshot on each line.
- For a new customer, create the customer record only when the order save transaction succeeds.
- Save product/variant/customer/address snapshots on the order.
- Generate order number server-side; never reuse a document number.

**Successful response**

```json
{
  "data": {
    "id": "ord_01",
    "orderNumber": "ORD-000123",
    "channel": "facebook",
    "internalStatus": "pending",
    "courierStatus": null,
    "settlementStatus": "unsettled",
    "storeId": "store_dhk",
    "customerSnapshot": {
      "name": "Example Customer",
      "primaryPhone": "01712345678"
    },
    "totals": {
      "grossProductAmount": "2100.00",
      "lineDiscountTotal": "100.00",
      "orderDiscountTotal": "100.00",
      "netProductAmount": "1900.00",
      "deliveryCharge": "80.00",
      "customerCollectableAmount": "1980.00",
      "amountPaid": null
    },
    "inventoryState": "none",
    "version": 1
  }
}
```

The response's actual totals and status must be calculated by the server. Do not rely on client totals.

### 8.3 Order edit

`PATCH /orders/{orderId}`

**Request**

Send the complete editable state or a well-defined JSON merge patch; include `version`. A complete-state update is recommended for order lines because the server must compare old and new quantities.

```json
{
  "version": 3,
  "storeId": "store_dhk",
  "customer": {
    "mode": "existing",
    "customerId": "cus_01",
    "addressId": "addr_02"
  },
  "lines": [
    {
      "id": "line_01",
      "variantId": "var_01",
      "quantity": 3,
      "unitPrice": "1050.00",
      "lineDiscount": {
        "type": "fixed",
        "value": "100.00"
      }
    }
  ],
  "orderDiscount": {
    "type": "fixed",
    "value": "50.00"
  },
  "deliveryCharge": "100.00",
  "internalNote": "Updated note.",
  "courierNote": "Updated courier note."
}
```

Rules by status:

- `pending`, `pre_order`, `on_hold`: edit permitted fields without reservation effects; Pending may become Pre-order if newly added quantities are unavailable. A Pre-order stays Pre-order until staff explicitly move it to Pending.
- `confirmed`: release old reservation, validate the complete new order, then reserve the new quantities in the same transaction. If validation fails, do not save.
- `ready_to_dispatch`: same reservation procedure, then attempt courier synchronisation outside the database transaction. If sync fails, persist `courier_sync_required`; never assume the courier was updated.
- `dispatched` and later: only administrators with `orders.edit_after_dispatch`; require a reason and confirmation. Preview every inventory and courier consequence. Added quantities may be deducted through an explicit correction and use current Average Cost for their added-unit cost snapshot. Reduced/removed quantities are not automatically restored to sellable On-hand. Physical returns use return receipt and inspection. Preserve delivery, return, inspection and exchange history. Courier synchronisation is attempted only where supported; failure creates a persistent warning.

Always save before/after details to activity history. The customer master record is not changed by editing the order's customer/address snapshot.

### 8.4 Confirm order

`POST /orders/{orderId}/confirm`  
**Permission:** `orders.confirm`

**Request**

```json
{
  "version": 2,
  "overrideStock": false,
  "overrideReason": null
}
```

Normal confirmation validates Available at the order's store for every line. If sufficient, reserve the quantities and set `confirmed`. If insufficient, return `409 INSUFFICIENT_AVAILABLE_STOCK` with each variant's required, available, and short-by values and make no changes.

If the user has `orders.stock_override`, the request may set `overrideStock: true` with a mandatory reason. Apply the authorised negative-stock override, record the reason, and create the persistent negative-stock warning. Never use this field without checking the permission.

### 8.5 Move a Pre-order to Pending

`POST /orders/{orderId}/move-to-pending`  
**Permission:** `orders.edit`

Request includes `version`. Revalidate every line. If every line is available, set `pending`; do not reserve. If any line is short, return the shortages and leave the order unchanged. This action is always manual.

### 8.6 Line delivery resolution

`POST /orders/{orderId}/lines/{lineId}/mark-delivered`  
**Permission:** `orders.line_status`

```json
{
  "version": 4,
  "deliveredAt": "2026-12-08T16:00:00+06:00",
  "note": "Delivery confirmed by staff."
}
```

Only a `dispatched` line may be manually marked Delivered. Set its delivery timestamp, then recalculate the order's derived internal status using BP-48.

For a Partially Delivered webhook, the UI must resolve each affected line as either Delivered or Return Processing. Use this action for Delivered lines and `POST /orders/{orderId}/returns` for undelivered/returned lines. The optional bulk route `POST /orders/{orderId}/lines/resolve-partial-delivery` may accept a list of per-line decisions. It must validate each decision independently and report blocked lines without silently changing them.

**Bulk resolution request example**

```json
{
  "version": 5,
  "decisions": [
    {
      "lineId": "line_01",
      "outcome": "delivered",
      "deliveredAt": "2026-12-08T16:00:00+06:00"
    },
    {
      "lineId": "line_02",
      "outcome": "return_processing",
      "returnReason": "courier_return"
    }
  ]
}
```

The `return_processing` decision must invoke the same return validation, reason, quantity-splitting, and audit behaviour as the normal Start Return flow. Do not create two independent status implementations.

### 8.7 Place On Hold and release hold

| Method and route | Permission | Purpose |
|---|---|---|
| `POST /orders/{orderId}/hold` | `orders.hold` | Put Pending or Confirmed order On Hold |
| `POST /orders/{orderId}/release-hold` | `orders.edit` | Return On Hold order to Pending |

**Hold request**

```json
{
  "version": 2,
  "reason": "Customer asked to delay dispatch."
}
```

Reason is mandatory (5–500 characters). Release any reservation and set `on_hold`.

Release-hold request includes `version` and optional note. It sets `pending`; it does not restore a prior Confirmed reservation. The order must be confirmed again with a fresh stock check.

### 8.8 Cancel order

`POST /orders/{orderId}/cancel`  
**Permission:** `orders.cancel`

```json
{
  "version": 3,
  "reason": "Customer cancelled the order.",
  "confirmation": true
}
```

Allowed only from `pending`, `pre_order`, `on_hold`, `confirmed`, and `ready_to_dispatch`. Require a reason and confirmation. Release reservation where applicable. For Ready to Dispatch, attempt courier cancellation; a failed call must not reverse the internal cancellation, but must create `courier_sync_required` for manual resolution. After dispatch, use the return workflow, not cancellation.

### 8.9 Bulk order status change

`POST /orders/bulk/status`

**Request**

```json
{
  "orderIds": ["ord_01", "ord_02", "ord_03"],
  "targetStatus": "on_hold",
  "reason": "Waiting for customer confirmation.",
  "override": false,
  "confirmation": true
}
```

Validate each order independently. Eligible orders are updated; blocked orders remain unchanged. Return partial results; do not fail the whole batch because one order is blocked.

**Response**

```json
{
  "data": {
    "updatedCount": 2,
    "failedCount": 1,
    "results": [
      {
        "orderId": "ord_01",
        "result": "updated",
        "internalStatus": "on_hold"
      },
      {
        "orderId": "ord_02",
        "result": "updated",
        "internalStatus": "on_hold"
      },
      {
        "orderId": "ord_03",
        "result": "blocked",
        "code": "INVALID_STATUS_TRANSITION",
        "message": "Dispatched orders cannot be cancelled through this action."
      }
    ]
  }
}
```

If administrator override mode is selected, require `orders.status_override`, a reason, and the server-generated inventory preview/confirmation workflow. Never accept a client-calculated stock-effects preview as authoritative.

### 8.10 Administrator order or line status override

| Method and route | Permission | Use case |
|---|---|---|
| `POST /orders/{orderId}/status-override/preview` | `orders.status_override` | Preview status and inventory consequences |
| `POST /orders/{orderId}/status-override` | `orders.status_override` | Apply a confirmed override |
| `POST /orders/{orderId}/lines/{lineId}/status-override/preview` | `orders.status_override` | Preview line override |
| `POST /orders/{orderId}/lines/{lineId}/status-override` | `orders.status_override` | Apply line override |

Preview request includes target status and current `version`. Preview response should enumerate each variant/line and the exact bucket changes. Apply request includes the preview token or preview ID, the same target status, version, reason, and confirmation. Recalculate the preview at apply time or reject if the version/balances changed.

Administrators may target any internal status. The preview must show current/target status, current/target inventory state (none/reserved/deducted), exact per-line On-hand and Reserved deltas, possible negative stock, and warnings that courier status, settlement, refunds and physical event history are unchanged. Pending Inspection and Damaged buckets are never automatically changed. Apply requires the preview ID, unchanged version, explicit acknowledgement, reason and confirmation. The server must reject an expired preview or changed stock/version and return a new preview requirement. Log all before/after values.

### 8.11 Dispatch

`POST /orders/{orderId}/dispatch`  
**Permission:** `orders.dispatch`

```json
{
  "version": 4,
  "confirmation": true
}
```

Allowed from `ready_to_dispatch` in the normal workflow. All lines dispatch together; partial dispatch is not supported. Atomically deduct On-hand, release reservation, store current Average Cost on each line as the Product Cost snapshot, create movements, set all lines `dispatched`, and set order `dispatched`.

### 8.12 Ready to Dispatch rollback

`POST /orders/{orderId}/move-back-to-confirmed`  
**Permission:** `orders.courier`

```json
{
  "version": 5,
  "reason": "Parcel was not handed to the courier.",
  "confirmation": true
}
```

Attempt to withdraw the courier record. On successful withdrawal, release the Ready-to-Dispatch state and return the order to `confirmed` with the reservation restored/revalidated according to the policy workflow. If provider withdrawal fails, flag `courier_sync_required`; never assume withdrawal succeeded. The exact reservation sequence should be transactional and validated before status transition.

---

## 9. Courier API

### 9.1 Provider-neutral courier submission

| Method and route | Permission | Use case |
|---|---|---|
| `POST /orders/{orderId}/courier-submissions` | `orders.courier` | Submit one confirmed online order |
| `POST /orders/bulk/courier-submissions` | `orders.courier` | Submit many orders independently |
| `POST /orders/{orderId}/courier-sync/retry` | `orders.courier` | Retry failed courier update/cancellation/withdrawal |
| `POST /orders/{orderId}/courier-sync/resolve` | Permission to resolve courier warning; recommended `orders.courier` | Manually resolve with a note |
| `POST /orders/{orderId}/courier-conflicts/mark-reviewed` | `orders.courier` | Mark a conflicting courier status as reviewed, with note |

**Single submission request**

```json
{
  "providerCode": "steadfast",
  "version": 2
}
```

The server builds recipient, address, district, phone, COD amount, and courier note from the order snapshot and financial totals. Validate phone, address, and non-negative COD. Only online orders in `confirmed` are eligible.

**Success response**

```json
{
  "data": {
    "orderId": "ord_01",
    "providerCode": "steadfast",
    "consignmentId": "CNS-12345",
    "trackingCode": "TRK-12345",
    "courierStatus": "Pending",
    "internalStatus": "ready_to_dispatch"
  }
}
```

On provider failure, keep the order Confirmed and return the provider-safe failure reason. Record the failed attempt in activity. Do not store a success consignment identifier unless the provider confirms it.

Bulk submissions must return an independent success/failure result per order. One provider error must not conceal the result of other orders.

### 9.2 Courier webhook

`POST /webhooks/couriers/{providerCode}`  
**Authentication:** provider-specific signature/secret verification; not a user permission.

The provider adapter must:

1. Verify the webhook signature/secret and reject invalid requests.
2. Persist the raw event and provider event ID.
3. Deduplicate by `(provider, eventId)` before applying any business effects.
4. Resolve the associated order using provider references.
5. Update courier status, collected amount, delivery charge, COD charge, consignment and tracking data.
6. Apply only the internal-status reactions specified by BP-49.
7. Record Processed, Duplicate, or Conflict outcome for the event.
8. Return a provider-compatible acknowledgement.

Required internal reactions:

- Delivered while internal status is Dispatched: mark all lines Delivered.
- Delivered while internal status is Ready to Dispatch: perform dispatch first (deduct stock, release reservation, capture cost snapshot), then mark Delivered; log both system actions.
- Partially Delivered while Dispatched or Ready to Dispatch: auto-dispatch first if needed, set/derive partially delivered state, set `line_resolution_needed`, and wait for staff to resolve each line as Delivered or Return Processing.
- Delivered/Partially Delivered for other internal states: update courier data, do not overwrite internal status, and create `courier_status_conflict`.
- Other courier statuses: update courier data only.
- Duplicate event: no repeated stock or finance effect.

**Acknowledgement example**

```json
{
  "received": true,
  "eventId": "evt_123",
  "processingResult": "processed"
}
```

Webhook handlers should enqueue slow downstream work where appropriate, but the event ID must be durably recorded before acknowledging it.

### 9.3 Courier events and manual resolution

`GET /orders/{orderId}/courier-events` returns event ID, provider, event timestamp, received timestamp, courier status, processing result, and safe diagnostic message. Do not expose secrets or unfiltered raw payloads to ordinary users.

`POST /orders/{orderId}/courier-sync/resolve`:

```json
{
  "version": 5,
  "note": "Courier confirmed the consignment was cancelled by phone."
}
```

Require a non-empty note. Clear the persistent warning only after the user explicitly confirms manual resolution.

`POST /orders/{orderId}/courier-conflicts/mark-reviewed` similarly requires a note; reviewing a conflict must not silently change the internal status.

### 9.4 Courier provider settings

Settings routes are in Section 17. Provider credentials must be encrypted at rest and masked in read responses. The webhook URL is generated by the server and read-only.

---

## 10. Returns API

All returns are managed against the original order. Returns affect order lines and inventory, not a separate sale/order.

### 10.1 Start a return

`POST /orders/{orderId}/returns`  
**Permission:** `returns.manage`

```json
{
  "version": 6,
  "reason": "wrong_size",
  "note": null,
  "lines": [
    {
      "orderLineId": "line_01",
      "quantity": 1
    }
  ]
}
```

Allowed source line statuses: `dispatched` or `delivered`. Quantity must be positive and cannot exceed the line's eligible quantity. `reason` must be one of the configured return reasons. If `other`, note is required.

If only part of a line is returned, split it into two lines. Allocate price, discount share, and cost snapshot proportionally. Every resulting line must have one status. Set the selected returned quantity to `return_processing`. Recalculate order status using BP-48.

### 10.2 Return entire order

The UI provides an order-level action. It may call the same endpoint with all eligible lines and their full quantities. The server must independently validate each line and return a clear failure if any requested quantity is ineligible.

### 10.3 Mark return parcel received

`POST /orders/{orderId}/returns/{returnId}/receive`  
**Permission:** `returns.manage`

```json
{
  "version": 2,
  "receivedAt": "2026-12-08",
  "confirmation": true
}
```

Only mark units returned when the parcel is physically received. Move the returned quantity to `pending_inspection` at the original order's store. No location can be selected by the caller. Set line status `returned`, inspection status `pending`, create Return Receipt movement, and add `pending_inspection` warning.

### 10.4 Inspect returned goods

`POST /orders/{orderId}/returns/{returnId}/inspection`  
**Permission:** `returns.inspect`

```json
{
  "version": 3,
  "note": "One pair has damaged straps.",
  "lines": [
    {
      "orderLineId": "line_returned_01",
      "restockedQuantity": 1,
      "damagedQuantity": 1
    }
  ],
  "confirmation": true
}
```

For every line, restocked plus damaged must equal the pending inspection quantity. If both outcomes are present, split the line so each part has a single inspection outcome.

Effects:

- Restocked: Pending Inspection decreases, On-hand increases, inspection status `restocked`, and product cost is reversed for profit calculation.
- Damaged: Pending Inspection decreases, Damaged increases, inspection status `damaged`, and product cost remains a loss.
- No inspection result may be inferred from the line's internal status.
- Once all relevant returned quantities are inspected, clear pending-inspection warning. Derive order status per BP-48; if every returned line is Damaged, order status is Damaged, otherwise Returned.

### 10.5 Return history

`GET /orders/{orderId}/returns`

Return return reason, note, quantities, original and split line IDs, started/received/inspected actor and timestamps, inspection quantities/outcomes, and inventory movement references. Return records and inspection history should be immutable; corrections should be explicit audited actions rather than edits that erase history.

---

## 11. Exchanges API

An exchange is initiated from the original order detail page. Staff select eligible Delivered original line quantities in a dialog, then create a normal new order. The exchange relationship is an operational link, not a price offset.

### 11.1 List exchange-eligible original lines

`GET /orders/{orderId}/exchange-eligible-lines`
**Permission:** `orders.view`, `exchanges.manage`

Return only quantities currently in `delivered` state and not already covered by another exchange. Include line ID, product/variant snapshots, delivered quantity, eligible quantity and unit/line values for display.

### 11.2 Select original lines for exchange

`POST /orders/{orderId}/exchanges/selection`
**Permission:** `exchanges.manage`

```json
{
  "version": 7,
  "lines": [
    { "orderLineId": "line_01", "quantity": 1 },
    { "orderLineId": "line_02", "quantity": 2 }
  ],
  "note": "Customer requested different sizes."
}
```

This endpoint validates that the selected quantities are still Delivered, splits partial quantities using the standard split/rounding rule, and creates a short-lived exchange selection record. It does not yet change the original line status. Selection records expire and are revalidated when the new order is created.

### 11.3 Create the exchange order

Use the normal `POST /orders` endpoint with an `exchange` object:

```json
{
  "exchange": {
    "originalOrderId": "ord_original",
    "selectionId": "exsel_01"
  },
  "channel": "facebook",
  "storeId": "store_dhk",
  "customer": { "mode": "existing", "customerId": "cus_01", "addressId": "addr_01" },
  "lines": [
    { "variantId": "var_new", "quantity": 1, "unitPrice": "1900.00" }
  ],
  "deliveryCharge": "80.00"
}
```

Within one database transaction, create the new order using ordinary order rules, create the exchange relationship and covered-original-line records, and change only the selected original quantities to `exchange_processing`. If order creation fails, none of those changes may commit. The new order has its own channel, store, customer/address snapshot, product lines, prices, discounts, delivery charge, inventory state, internal status, courier status and settlement status.

The new order's customer collectable/COD is calculated only from its new products and charges. Do not deduct or credit the value of original items. Do not create a refund or additional-payment transaction automatically. Do not map original product lines to new product lines.

### 11.4 Receive exchanged original goods

`POST /orders/{originalOrderId}/exchanges/{exchangeId}/receive-goods`
**Permission:** `exchanges.manage`

```json
{
  "version": 2,
  "receivedAt": "2026-12-08",
  "lines": [{ "originalOrderLineId": "line_01", "quantity": 1 }],
  "confirmation": true
}
```

Move physically received original goods to Pending Inspection at the original order's store. This receipt is separate from the new order and does not alter its COD or delivery workflow. The goods receipt does not block exchange order completion. Inspection uses the standard return inspection endpoint.

### 11.5 Exchange completion and cancellation

When the exchange order becomes Delivered, change only its covered original line quantities from `exchange_processing` to `exchanged`. If the exchange order is cancelled before delivery, restore those covered original quantities to `delivered`. If the original goods have already been received, cancellation is blocked until the receipt is resolved by an administrator.

`POST /orders/{originalOrderId}/exchanges/{exchangeId}/reverse-goods-receipt`
**Permission:** `exchanges.goods_receipt_override` (Administrator only)

Requires version, reason and confirmation. It may reverse only quantities still in Pending Inspection. If the goods have been inspected or moved, use a separate audited inventory correction; never erase historical receipt or inspection movements.

### 11.6 Related orders

`GET /orders/{orderId}/related-orders` returns original/exchange relationships, new order status/date, covered original line quantities and per-line exchange state.

---

## 12. Refunds API

### 12.1 List and create refunds

| Method and route | Permission | Use case |
|---|---|---|
| `GET /orders/{orderId}/refunds` | `orders.view` | View refunds |
| `POST /orders/{orderId}/refunds` | `refunds.record` | Record refund |
| `PATCH /orders/{orderId}/refunds/{refundId}` | `refunds.manage` | Edit refund with reason |
| `DELETE /orders/{orderId}/refunds/{refundId}` | `refunds.manage` | Delete refund with reason |

**Create request**

```json
{
  "amount": "500.00",
  "date": "2026-12-08",
  "method": "bkash",
  "reason": "returned_item",
  "note": null,
  "orderLineId": "line_01",
  "overrideLimit": false,
  "overrideReason": null
}
```

Rules:

- Amount must be greater than zero.
- Date cannot be in the future.
- Require method and reason from configured lists.
- If reason is `other`, note is required.
- Optional order-line link must belong to the order and be eligible according to the order workflow.
- Total refunds cannot exceed collected amount: courier-collected amount when known, otherwise customer collectable; for In-store orders, the amount actually paid.
- Exceeding the limit requires `refunds.override`, an explicit override flag, and a reason.
- Editing and deleting a refund requires `refunds.manage` and a reason.
- Every create/edit/delete is recorded in activity.
- Refunds reduce profit. Exchange creation itself never creates a refund.

**Response**

```json
{
  "data": {
    "id": "ref_01",
    "orderId": "ord_01",
    "amount": "500.00",
    "date": "2026-12-08",
    "method": "bkash",
    "reason": "returned_item",
    "orderLineId": "line_01",
    "totalRefunded": "500.00",
    "refundableRemaining": "1480.00"
  }
}
```

---

## 13. Courier payments and COD reconciliation API

A courier payment can cover multiple orders, including orders from different dates/batches. An order may have at most one active payment association. Matching is independent of amount equality.

### 13.1 Payment resources

| Method and route | Permission | Use case |
|---|---|---|
| `GET /courier-payments` | `payments.view` | List and filter payments |
| `POST /courier-payments/sync` | `payments.sync` | Import/update payments from provider |
| `POST /courier-payments` | `payments.create` | Add payment manually by provider payment ID |
| `GET /courier-payments/{paymentId}` | `payments.view` | Payment detail and associated/unmatched records |
| `POST /courier-payments/{paymentId}/verify` | `payments.sync` | Retry retrieval for Unverified payment |
| `POST /courier-payments/{paymentId}/matches` | `payments.match` | Associate one order |
| `DELETE /courier-payments/{paymentId}/matches/{orderId}` | `payments.match` | Remove an association |
| `POST /courier-payments/{paymentId}/matches/{orderId}/replace` | `payments.match` | Replace another active payment association |
| `GET /courier-payments/{paymentId}/allocations` | `payments.view` | View deduction allocations and unallocated balance |
| `POST /courier-payments/{paymentId}/allocations` | `payments.match` | Allocate aggregate deductions to an order with a reason |

### 13.2 Sync payments

`POST /courier-payments/sync`

```json
{
  "providerCode": "steadfast",
  "from": "2026-12-01",
  "to": "2026-12-08"
}
```

The source says sync requests available payments from the provider; the date filter is a recommended optional filter if the provider supports it.

**Response**

```json
{
  "data": {
    "newCount": 4,
    "updatedCount": 2,
    "unmatchedCount": 1,
    "failedCount": 1,
    "results": [
      {
        "paymentId": "pay_01",
        "result": "new"
      },
      {
        "providerPaymentId": "PAY-9001",
        "result": "failed",
        "message": "Provider request timed out."
      }
    ]
  }
}
```

Already imported payments must be updated, never duplicated. If the provider API is unavailable, return a failure and import nothing for that failed sync operation.

### 13.3 Add payment manually

`POST /courier-payments`

```json
{
  "providerCode": "steadfast",
  "providerPaymentId": "PAY-9001"
}
```

Attempt to retrieve the payment from the provider. If successful, save its data and automatic matches. If retrieval fails, save it as `pending_unverified` with an Unverified warning so staff can verify later. Repeating the same provider payment ID must not create a duplicate.

### 13.4 Match an order

`POST /courier-payments/{paymentId}/matches`

```json
{
  "orderId": "ord_01",
  "matchMethod": "manual",
  "replaceExisting": false,
  "confirmation": true
}
```

Automatic matching runs on sync/manual add using courier references such as consignment ID and invoice reference.

If the order already belongs to another active payment:
- without replacement confirmation, return `409 ORDER_ALREADY_ASSOCIATED`;
- with `replaceExisting: true`, require explicit confirmation and replace the previous association completely;
- retain the old association as inactive history;
- still write the replacement action to activity history.

Amount differences never block matching. Return the expected and actual amounts and set the discrepancy flag.

### 13.5 Payment response and propagation

Payment fields should include:

- provider payment ID;
- payment amount, method, due bills, paid bills;
- delivery, COD, and other courier deductions;
- payment status (`pending_unverified`, `unpaid`, `paid`);
- created and paid dates;
- associated orders and unmatched provider records;
- discrepancy details.

After matching, propagate collected amount, delivery charge, COD charge, other deductions, payment link, and payment status to the associated order(s). Settlement status:
- In-store: `not_applicable`;
- no payment: `unsettled`;
- associated payment not Paid: `in_payment`;
- associated payment Paid: `settled`.

If the provider supplies per-consignment deductions, associate those values with the relevant orders. If it supplies only aggregate payment-level deductions, keep them on the payment record and expose `unallocatedDeductions`. A manual allocation endpoint records amount, order, reason, actor and timestamp; total allocations cannot exceed the payment aggregate. Never copy the aggregate amount to every associated order.

---

## 14. Finance, reports, and exports API

### 14.1 Order financial summary

`GET /orders/{orderId}/financial-summary`  
Permission: `orders.view`; cost/profit subfields additionally require `costs.view` / `reports.profit`.

Return:

- gross product amount;
- line discounts;
- order discount;
- net product amount;
- delivery charge billed;
- customer collectable amount;
- `amountPaid` for In-store orders (null for online orders);
- collected amount;
- product cost;
- courier deductions (delivery, COD, other);
- refunds;
- net profit/loss and provisional indicator.

Financial calculations must follow BP-68, BP-69, and Policy Appendix C.

### 14.2 Profit calculation rules

Use the source rules per line:

- A line is realised when Delivered (delivery timestamp set).
- Dispatched but not delivered: no sales and no cost counted; show as in transit.
- Delivered / Exchange Processing / Exchanged: sales and cost counted.
- Returned after delivery, Restocked: sales remain counted (offset by refund if money returned), product cost is reversed.
- Returned after delivery, Damaged or Pending Inspection: sales remain counted (offset by refund); cost remains as a loss/provisional cost.
- Returned undelivered, Restocked: no sales and no cost.
- Returned undelivered, Damaged or Pending Inspection: no sales; cost is a loss/provisional cost.
- Delivery charge billed counts when at least one line is realised.
- Courier deductions are those reported by the courier, including delivery, COD, other, and return charges.

Net profit/loss:

```text
realised net sales
+ delivery charge billed
- product cost charged
- courier deductions
- refunds
```

Reports must distinguish revenue, customer collectable, collected amount, and settled amount.

### 14.3 Reports

| Method and route | Permission | Use case |
|---|---|---|
| `GET /reports` | `reports.view` | Discover available report types |
| `GET /reports/sales-by-date` | `reports.view` | Daily sales/orders/discounts |
| `GET /reports/sales-by-channel` | `reports.view` | Channel performance |
| `GET /reports/sales-by-product` | `reports.view` | Product sales |
| `GET /reports/sales-by-variant` | `reports.view` | Variant sales |
| `GET /reports/discounts` | `reports.view` | Manual discount reporting |
| `GET /reports/order-totals` | `reports.view` | Collectable/collected by order |
| `GET /reports/inventory/current-stock` | `reports.view` | Current stock buckets |
| `GET /reports/inventory/stock-by-store` | `reports.view` | Per-store stock |
| `GET /reports/inventory/stock-movement` | `reports.view` | Opening/in/out/closing movements |
| `GET /reports/inventory/low-stock` | `reports.view` | Low stock |
| `GET /reports/inventory/valuation` | `reports.view` and `costs.view` | Inventory valuation |
| `GET /reports/purchases/by-supplier` | `reports.view` | Supplier purchase totals |
| `GET /reports/purchases/quantities` | `reports.view` | Ordered/received/remaining quantities |
| `GET /reports/purchases/costs` | `reports.view` and `costs.view` | Actual purchase costs by batch |
| `GET /reports/courier/orders` | `reports.view` | Orders by courier |
| `GET /reports/courier/performance` | `reports.view` | Delivery/return performance |
| `GET /reports/courier/charges` | `reports.view` | Courier charges |
| `GET /reports/courier/reconciliation` | `reports.view` | Payment reconciliation |
| `GET /reports/returns/quantities` | `reports.view` | Returned/restocked/damaged/pending quantities |
| `GET /reports/exchanges` | `reports.view` | Exchange order links and completion |
| `GET /reports/profit-loss` | `reports.view`, `reports.profit` | Profit and loss |

Common query parameters: `from`, `to`, `storeId` or permitted `storeScope`, `channel`, `categoryId`, `brandId`, `status`, `groupBy`, and pagination as applicable.

All report queries must use the definitions in `uiflow.md` section 13 and `policy.md` Appendix C. Mark profit/loss as Provisional while unsettled orders are included. Date filters are inclusive in `Asia/Dhaka`. Use order creation date for order-volume reports, delivery/realisation date for sales, receiving date for stock receipts/purchase receiving, refund date for refunds, payment paid date for settlement reports, and movement date for stock movement reports. The selected date basis must be returned in report metadata.

### 14.4 Exports

| Method and route | Permission | Use case |
|---|---|---|
| `POST /reports/exports` | `reports.export` | Request CSV/Excel export using report type and filters |
| `GET /reports/exports/{exportId}` | `reports.export` | Check export status and download metadata |
| `GET /reports/exports/{exportId}/download` | `reports.export` | Download completed export |

**Request**

```json
{
  "report": "profit-loss",
  "format": "xlsx",
  "filters": {
    "from": "2026-11-01",
    "to": "2026-11-30",
    "storeScope": "assigned",
    "groupBy": "day"
  }
}
```

Small exports may complete synchronously. Large exports may be queued and notify the user when ready, as specified by `uiflow.md` section 13. The export must preserve the exact filters and permission redactions used at request time.

---

## 15. Administration API

### 15.1 Users

| Method and route | Permission | Use case |
|---|---|---|
| `GET /admin/users` | `users.manage` | List/search/filter users |
| `POST /admin/users` | `users.manage` | Create user and configure access |
| `GET /admin/users/{userId}` | `users.manage` | User details |
| `PATCH /admin/users/{userId}` | `users.manage` | Edit user, role, assigned stores, status |
| `POST /admin/users/{userId}/activate` | `users.manage` | Activate user |
| `POST /admin/users/{userId}/deactivate` | `users.manage` | Deactivate user |
| `POST /admin/users/{userId}/reset-password` | `users.manage` | Reset password |
| `POST /admin/users/{userId}/sign-out-everywhere` | `users.manage` | Revoke all sessions |
| `DELETE /admin/users/{userId}` | `users.manage` | Delete only if user has no activity |

User request fields: `name`, unique `emailOrUsername`, `phone`, `roleId`, `assignedStoreIds`, `primaryStoreId`, optional `employeeId`, `status`, and access setup (`sendInvitation` or `temporaryPassword`). Never return a password or password hash.

Prevent:
- deactivating the last active administrator;
- users changing their own role;
- deleting users with activity history.

### 15.2 Roles and permissions

| Method and route | Permission | Use case |
|---|---|---|
| `GET /admin/permissions` | `roles.manage` | Return permission catalogue |
| `GET /admin/roles` | `roles.manage` | List roles |
| `POST /admin/roles` | `roles.manage` | Create custom role |
| `GET /admin/roles/{roleId}` | `roles.manage` | Role and permission detail |
| `PATCH /admin/roles/{roleId}` | `roles.manage` | Edit custom role permissions |
| `POST /admin/roles/{roleId}/duplicate` | `roles.manage` | Duplicate role |
| `DELETE /admin/roles/{roleId}` | `roles.manage` | Delete only if no users are assigned |

The Administrator role is fixed. Permission changes apply on the user's next request. Enforce the role and permission checks server-side.

### 15.2A Additional permission endpoints and actions

The permission catalogue must include `customers.restore` (Administrator only by default) and `exchanges.goods_receipt_override` (Administrator only). The UI may expose restore/reversal actions only when these permissions are present.

### 15.3 Employees

| Method and route | Permission | Use case |
|---|---|---|
| `GET /admin/employees` | `employees.manage` | Employee directory |
| `POST /admin/employees` | `employees.manage` | Create employee |
| `GET /admin/employees/{employeeId}` | `employees.manage` | Employee detail |
| `PATCH /admin/employees/{employeeId}` | `employees.manage` | Edit employee or linked user |
| `DELETE /admin/employees/{employeeId}` | `employees.manage` | Delete only if allowed by history/link rules |

Fields: name (required), phone, email, address, designation, join date, employment status (`active` or `left`), optional linked user. Attendance and payroll are out of scope.

### 15.4 Stores and business settings

Recommended routes:

| Method and route | Permission | Use case |
|---|---|---|
| `GET /settings/business` | `settings.manage` | Read business details |
| `PATCH /settings/business` | `settings.manage` | Update business details |
| `GET /stores` | Authenticated, subject to visibility | List stores user may see |
| `POST /stores` | `settings.manage` | Create store/warehouse |
| `GET /stores/{storeId}` | Store visibility | Read store |
| `PATCH /stores/{storeId}` | `settings.manage` | Edit or deactivate store |
| `POST /stores/{storeId}/activate` | `settings.manage` | Activate store |
| `POST /stores/{storeId}/deactivate` | `settings.manage` | Deactivate store |
| `GET /settings/localisation` | `settings.manage` | Read localisation values |
| `PATCH /settings/localisation` | `settings.manage` | Update selectable date/number formats |

A store with stock or history cannot be deleted. At least one store must remain active. Currency BDT and timezone Asia/Dhaka are fixed by the source policy; do not allow UI changes to them.

**Store create request**

```json
{
  "name": "Dhaka Store",
  "code": "DHK",
  "type": "store",
  "address": "Dhaka, Bangladesh",
  "phone": "01712345678",
  "status": "active"
}
```

### 15.5 Operational settings

| Method and route | Permission | Use case |
|---|---|---|
| `GET /settings/inventory` | `settings.manage` | Read global low-stock threshold and adjustment reasons |
| `PATCH /settings/inventory` | `settings.manage` | Update threshold and reason options |
| `GET /settings/orders-finance` | `settings.manage` | Read attention threshold, refund methods/reasons |
| `PATCH /settings/orders-finance` | `settings.manage` | Update permitted lists and threshold |
| `GET /settings/couriers` | `settings.manage` | Read provider configuration (secrets masked) |
| `POST /settings/couriers` | `settings.manage` | Add a courier provider configuration |
| `PATCH /settings/couriers/{providerId}` | `settings.manage` | Update provider settings |
| `POST /settings/couriers/{providerId}/test-connection` | `settings.manage` | Test provider credentials |
| `GET /settings/couriers/{providerId}/webhook-info` | `settings.manage` | Read webhook URL and recent event summary |

Courier secret values must be write-only/masked on read. Provider settings are isolated behind adapters; adding a new courier must not change order workflow endpoints.

### 15.6 Activity history

| Method and route | Permission | Use case |
|---|---|---|
| `GET /activity` | `activity.view` | Search/filter activity entries |
| `GET /activity/{activityId}` | `activity.view` | View full before/after values and reason |

Activity is read-only. Support filters for user, module, action type, date range, and record reference. Include system entries, overrides, status changes, stock changes, refunds, courier actions, permission-denied attempts, and manual warning resolutions.

---

## 16. End-to-end workflow examples

### 16.1 Create and dispatch an online order

1. `POST /customers/match-phone` — display matching active customers.
2. `GET /products` / `GET /variants/{variantId}/stock` — populate product picker and availability.
3. `POST /orders` — create Pending or Pre-order; no stock reservation.
4. `POST /orders/{id}/confirm` — validate and reserve stock; Pre-order cannot be confirmed.
5. `POST /orders/{id}/courier-submissions` — submit the confirmed online order.
6. `POST /orders/{id}/dispatch` — when courier physically receives parcel, deduct On-hand, release reservation, capture cost snapshot.
7. Courier webhook updates delivery status. Staff resolve individual lines after a Partially Delivered event.
8. Courier payment sync/matching updates collected amount and settlement status.

### 16.2 Receive a purchase

1. `POST /purchases` — create Pending purchase; stock unchanged.
2. `POST /purchases/{id}/receipts` — receive one batch.
3. Server validates actual costs and quantities.
4. One transaction updates On-hand, Average Cost, Purchase Cost, receiving batch, movements, purchase status, and activity.
5. Repeat with subsequent batches until the purchase is Received.

### 16.3 Return and inspect an item

1. `POST /orders/{id}/returns` — move eligible quantity to Return Processing; split partial quantity if required.
2. `POST /orders/{id}/returns/{returnId}/receive` — physically received parcel moves quantity into Pending Inspection.
3. `POST /orders/{id}/returns/{returnId}/inspection` — split Restocked/Damaged quantities, move stock buckets, and apply the correct profit treatment.

### 16.4 Complete an exchange

1. `GET /orders/{originalId}/exchange-eligible-lines` — load eligible Delivered quantities.
2. `POST /orders/{originalId}/exchanges/selection` — select original quantities and create a short-lived selection.
3. `POST /orders` with the `exchange` object — create the linked ordinary order and atomically mark selected original quantities Exchange Processing.
4. Complete the new order through normal confirmation/courier/dispatch/delivery or In-store flow.
5. When the exchange order becomes Delivered, original covered lines become Exchanged.
6. `POST /orders/{originalId}/exchanges/{exchangeId}/receive-goods` — receive original goods when physically returned.
7. Inspect those goods through the standard inspection endpoint.

### 16.5 Reconcile a courier payment

1. `POST /courier-payments/sync` or `POST /courier-payments`.
2. Provider references automatically match applicable orders.
3. Staff match unmatched payment records with `POST /courier-payments/{id}/matches`.
4. If an order already has an active payment association, explicitly confirm replacement.
5. Payment/order details expose differences and warnings. Matching is allowed even when amounts differ.

---

## 17. Validation and business-rule enforcement checklist

The API implementation should enforce at least the following on the server:

### Catalog
- Global SKU uniqueness across base and variant SKUs.
- Unique slug.
- No duplicate variant combinations; 500-variant maximum.
- At least one active variant.
- Product/variant history prevents destructive deletion.
- Inactive/archived products and variants cannot be newly selected in order, purchase, or transfer workflows.
- Used attribute values, categories, and brands are deactivated rather than deleted.
- Historical transaction snapshots are immutable.

### Inventory
- Store-level stock balances are authoritative.
- Available is always `onHand - reserved`.
- Reservations are only at the order's store.
- No negative stock unless authorised override with mandatory reason.
- Adjustment does not change Average Cost.
- Damaged stock only leaves through write-off.
- Returned stock enters Pending Inspection and is not sellable.
- Transfer confirmation deducts source On-hand and creates In Transit; destination receives full sent quantity.
- Every bucket change creates a movement row.

### Costing and purchases
- Purchase creation does not change stock.
- Actual receiving cost is mandatory when receiving a positive quantity.
- Average Cost is recalculated only on purchase receiving.
- Returns, transfers, adjustments, and sales do not change Average Cost.
- Order line cost snapshot is taken on dispatch, or at creation for In-store.
- Receiving batches are immutable.

### Customers and orders
- Phone is not unique.
- Online order needs customer phone/address; in-store walk-in may omit them.
- New customer is committed only if order creation succeeds.
- Same variant cannot appear twice in an order.
- Pending orders do not reserve stock.
- Pre-order cannot be confirmed.
- Confirmed/Ready to Dispatch order edits re-reserve only after validating the complete new lines.
- In-store sale deducts stock and becomes Delivered immediately.
- Order number is generated and never reused.
- Internal/courier/settlement statuses stay independent.

### Returns, exchanges, refunds
- Partial line quantities split before independent statuses/outcomes.
- Inspection quantities must sum to the Pending Inspection quantity.
- Exchange order references original order and covered original lines.
- Exchange new-order amount is not reduced by old goods value.
- Refund total cannot exceed the relevant collected/paid amount without administrator override.
- Refund create/edit/delete actions are permission-controlled and audited.

### Courier and payments
- Webhook signature checked.
- Webhook event ID deduplicated.
- Duplicate events never repeat inventory or financial effects.
- Courier data may update without changing internal status except BP-49 reactions.
- Failed courier operations create persistent warnings.
- One payment may associate with many orders; one order has at most one active payment.
- Replacing payment association requires explicit confirmation.
- Amount discrepancy does not block payment matching.
- Imported payments are upserted, not duplicated.

### Access, reliability, and audit
- Every route checks authenticated user, permission, and store assignment.
- Sensitive cost/profit fields are redacted server-side.
- Writes use idempotency keys.
- Editable resources use version checks.
- Activity and movement rows are immutable.
- Important business effects commit atomically.
- External courier failures are represented honestly; never assume success.

---

## 18. Suggested implementation order

Follow the source UI spec's suggested implementation order, while building the API and domain services in dependency order:

1. **Foundation:** authentication, users, roles, permissions, stores, settings, common errors, idempotency, version checks, activity log.
2. **Catalog:** attributes, values, categories, brands, products, variants, media, snapshots.
3. **Inventory:** balance model, movements, reservations, adjustments, transfers, valuation.
4. **Purchasing and costing:** suppliers, purchases, receipts, Average Cost calculation.
5. **Customers and orders:** customer matching, customer/address snapshots, order create/edit, pricing, reservation, status machine, in-store sale.
6. **Courier:** provider adapter, order submission, cancellation/withdrawal, dispatch, webhooks, conflict handling.
7. **Returns, exchanges, refunds:** line splitting, Pending Inspection, inspection, exchange links, financial effects.
8. **Courier payments:** sync, manual import, matching, replacement, settlement and discrepancy propagation.
9. **Overview and reports:** dashboards, alerts, notifications, reports, exports.
10. **Administration completion:** employee directory, settings screens, activity search, operational hardening.

Do not begin report totals before the underlying realised-sales, stock movement, cost snapshot, courier deduction, and refund rules are implemented and verified.

---

## 19. API acceptance scenarios

These scenarios should be exercised manually or through a small set of focused integration tests. They are intended to validate business outcomes rather than require a large test-script suite.

1. Two staff confirm different orders for the same final unit at the same store. Only one succeeds; no negative stock is created.
2. A user retries the same purchase receipt with the same idempotency key. Only one receipt, movement set, and Average Cost recalculation occur.
3. A purchase is partially received across two stores. Each batch preserves its actual cost and receiving store; Average Cost is business-wide per variant.
4. A Ready to Dispatch order receives a Delivered webhook before staff press Mark Dispatched. Stock is deducted exactly once, cost snapshot is captured, and the order becomes Delivered.
5. The same webhook event is delivered twice. The second event is recorded as Duplicate and has no stock or finance effect.
6. A Partially Delivered webhook arrives. The order is auto-dispatched if needed, Line Resolution Needed is created, and staff must resolve individual lines.
7. A return of one unit from a three-unit line splits the line. The remaining two units keep their former state and the returned unit follows Return Processing.
8. Inspection divides returned units between Restocked and Damaged. Pending Inspection reaches zero, stock buckets change correctly, and cost/profit treatment differs as defined.
9. An exchange is created for selected original lines. The exchange order's customer collectable includes only new products/charges, and delivery completes only the covered original lines.
10. A courier payment is matched to an order already associated with a different payment. Without explicit replacement confirmation it is rejected; with confirmation, the old association is replaced and activity is logged.
11. A user without `costs.view` requests product, inventory, purchase, and order endpoints. Sensitive cost fields are not present in the response.
12. A stale order update submits an old version. The API returns a version conflict and changes nothing.
13. A user attempts to adjust, receive, or transfer out stock from an unassigned store. The API rejects the operation even if the user manually crafts the request.
14. A Ready to Dispatch order edit succeeds in the database but courier sync fails. The API returns the saved order plus a persistent `courier_sync_required` warning; it does not claim courier synchronisation succeeded.
15. An order is refunded up to the permitted collected amount. A further refund is blocked unless the proper administrator override permission, reason, and confirmation are supplied.

---

## 20. Resolved cross-document implementation rules

The following are fixed requirements, not open questions:

1. In-store orders are fully paid. The API calculates `amountPaid` equal to the final customer collectable amount and stores it as a snapshot. No partial payment or outstanding balance is supported.
2. Courier deductions use consignment-level values where available. Aggregate payment deductions remain at payment level until manually allocated; they must never be duplicated across associated orders.
3. Administrators may override any internal order or line status, but must obtain a server-generated preview, acknowledge warnings and supply a reason. Overrides do not mutate courier status, settlement, refund history, physical delivery history, Pending Inspection or Damaged stock.
4. Post-dispatch order edits do not automatically restore removed/reduced quantities to sellable On-hand. Physical returns use return receipt and inspection endpoints.
5. An exchange is created from the original order detail workflow: select eligible Delivered original line quantities, then create a normal new order. The new order stores the original order ID and covered original line quantities, has no old-to-new product mapping, follows the normal order lifecycle and calculates COD from its own new products and charges only.
6. Draft transfers can be cancelled; In Transit transfers cannot be cancelled through the normal workflow.
7. Administrator purchase over-receipt is recorded separately from remaining ordered quantity.
8. Variant low-stock threshold overrides the global threshold; null inherits global.
9. Customer restoration and exchange-goods receipt reversal use dedicated administrator permissions.
10. Courier payment association history is retained.
11. Report date basis is explicit: order creation, delivery/realisation, receiving, refund, settlement paid or stock movement date as appropriate.
12. Partial line splits preserve exact original totals through deterministic two-decimal rounding and remainder assignment.

## 21. Cross-document coverage

| API area | Business policy coverage | UI flow coverage |
|---|---|---|
| Foundation, permissions, activity | Users, permissions, audit, localisation and consistency | Application shell, conventions, administration |
| Overview and notifications | Dashboard and alerts | Overview |
| Catalog | Products, variants, classification and historical integrity | Catalog |
| Inventory and transfers | Stock buckets, movement ledger, adjustments and transfers | Inventory |
| Purchasing and costing | Purchase receiving, over-receipt and weighted average cost | Purchasing |
| Customers | Matching, snapshots, archive and restore | Customers |
| Orders and statuses | Order creation, edits, reservations, overrides and status derivation | Orders |
| Courier | Submission, dispatch, webhook and conflict handling | Courier operations |
| Returns | Return receipt, partial split, inspection and profit treatment | Returns |
| Exchanges | Selected original line quantities, linked new order, independent COD | Exchanges |
| Courier payments | Matching, association history, deduction allocation and settlement | Courier payments |
| Refunds and finance | Refund limits, profitability and financial snapshots | Refunds and reports |
| Reports | Date basis, valuation and profit rules | Reports |

**End of API Contract.**
