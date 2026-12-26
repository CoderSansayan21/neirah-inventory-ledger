# API contract

All endpoints use JSON and UTC ISO-8601 timestamps. Protected endpoints require `Authorization: Bearer <JWT>`. Mutation requests require a stable `requestId` (UUID) in the body. Every response includes `requestId` in the body and `X-Request-Id` in the header. Paginated endpoints use `page` (1-based) and `pageSize` (default 10, maximum 100), from one shared API pagination contract. Invalid page or pageSize values return `400 VALIDATION_ERROR`.

## Roles

- `STAFF`: receive, issue and transfer.
- `MANAGER`: staff mutations plus adjustment/reversal.
- `VIEWER`: read stock/history and export.

## Common response and errors

Success example:

```json
{
  "requestId": "0d7f3c80-31dd-4e0b-9d1d-2f9d6c3c28d1",
  "movementId": "4d2e9ef9-2c84-4df1-94c7-7adf1b1c3c11",
  "action": "RECEIVE",
  "lines": [{"warehouseId":"wh-a","productId":"p-1","signedQuantity":5,"balanceAfter":12}],
  "balances": [{"warehouseId":"wh-a","productId":"p-1","quantity":12}],
  "idempotentReplay": false
}
```

Error example:

```json
{
  "requestId": "0d7f3c80-31dd-4e0b-9d1d-2f9d6c3c28d1",
  "code": "INSUFFICIENT_STOCK",
  "message": "Available quantity is less than requested quantity",
  "details": {"available": 2, "requested": 3}
}
```

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Malformed input, missing field, nonpositive/noninteger quantity, or invalid direction |
| 401 | `UNAUTHENTICATED` | Missing or invalid JWT |
| 403 | `FORBIDDEN` | Authenticated role cannot perform the operation |
| 404 | `NOT_FOUND` | Product, warehouse, movement or user not found |
| 409 | `REQUEST_ID_REUSED` | Request ID exists but canonical payload differs |
| 409 | `DUPLICATE_SKU` | SKU already exists |
| 409 | `SAME_WAREHOUSE` | Transfer source and destination are equal |
| 409 | `INSUFFICIENT_STOCK` | Conditional decrement found insufficient stock |
| 409 | `LEDGER_IMMUTABLE` | Attempt to update/delete a committed movement |
| 409 | `CONFLICT` | Other uniqueness or state conflict |
| 500 | `INTERNAL_ERROR` | Unexpected failure; transaction is rolled back |

## Mutation endpoints

### `POST /movements/receive`

Roles: STAFF, MANAGER.

Request:

```json
{
  "requestId":"0d7f3c80-31dd-4e0b-9d1d-2f9d6c3c28d1",
  "warehouseId":"wh-a",
  "productId":"p-1",
  "quantity":5,
  "reference":"PO-1001",
  "reason":"Supplier delivery"
}
```

The quantity is added to the selected warehouse. The response line's `balanceAfter` is the stored balance immediately after this movement.

### `POST /movements/issue`

Roles: STAFF, MANAGER.

Request:

```json
{
  "requestId":"1a2b3c80-31dd-4e0b-9d1d-2f9d6c3c28d1",
  "warehouseId":"wh-a",
  "productId":"p-1",
  "quantity":2,
  "reference":"SO-2001",
  "reason":"Customer order"
}
```

The server conditionally decrements stock and refuses the operation if it would go below zero. The response line's negative `signedQuantity` and `balanceAfter` are the historical result of the issue.

### `POST /movements/transfer`

Roles: STAFF, MANAGER.

Request:

```json
{
  "requestId":"2a2b3c80-31dd-4e0b-9d1d-2f9d6c3c28d1",
  "sourceWarehouseId":"wh-a",
  "destinationWarehouseId":"wh-b",
  "productId":"p-1",
  "quantity":4,
  "reference":"TR-3001",
  "reason":"Rebalance stock"
}
```

Source and destination must differ. The transaction validates exactly two lines for the same product, in distinct warehouses, with equal absolute quantities and opposite signs. The response exposes the source as the negative signed line and the destination as the positive signed line, with both locations and each stored `balanceAfter`. Both `balanceAfter` values and both balance updates commit atomically with the ledger; a retry returns the stored response snapshot rather than recalculating from current stock.

### `POST /movements/adjust`

Roles: MANAGER only.

Request:

```json
{
  "requestId":"3a2b3c80-31dd-4e0b-9d1d-2f9d6c3c28d1",
  "warehouseId":"wh-a",
  "productId":"p-1",
  "quantity":1,
  "direction":"DECREASE",
  "reference":"COUNT-4001",
  "reason":"Cycle count correction",
  "reversalOfMovementId":null
}
```

Normal adjustments require `warehouseId`, `quantity`, `direction`, `reference` and `reason`; `direction` is required and is either `INCREASE` or `DECREASE`. A normal adjustment omits `reversalOfMovementId`. For a reversal, provide `reversalOfMovementId`, `productId`, `quantity`, `reference` and `reason` (plus `requestId`), but omit both `warehouseId` and `direction`. Supplying either of those reversal-forbidden fields is a `400 VALIDATION_ERROR`; fields are never silently ignored. The reversal quantity must equal the absolute quantity of the original movement line. The server derives the exact opposite signed lines from the referenced movement; the original quantity and lines are never edited.

Inside the transaction, the idempotent request lookup/replay check occurs before reversal-specific field validation. The original movement must exist, be a committed eligible `RECEIVE`, `ISSUE`, `TRANSFER` or `ADJUST` movement, have no existing reversal, and be fully reversible without making any affected stock balance negative. The original movement row is locked before validation. `reversalOfMovementId` is unique: only one reversal may reference an original movement. This design supports full reversals only; partial reversals are not supported. A duplicate reversal attempt returns `409 DUPLICATE_REVERSAL` and creates no new movement.

## Read endpoints

### `GET /stock?warehouse=&sku=&lowStock=&page=&pageSize=`

Roles: STAFF, MANAGER, VIEWER. Optional filters are `warehouse` (warehouse ID or code), `sku` (case-insensitive contains), `lowStock=true|false`, `page` and `pageSize`. `lowStock=true` selects quantity `<= 5`; `lowStock=false` selects quantity `> 5`. Results are database-paginated and include product, warehouse, quantity, unit and `lowStock`.

```json
{
  "items":[
    {"warehouseId":"wh-a","warehouseCode":"A","productId":"p-1","sku":"SKU-001","quantity":5,"lowStock":true}
  ],
  "page":1,
  "pageSize":10,
  "total":1,
  "totalPages":1,
  "hasNext":false,
  "hasPrevious":false
}
```

### `GET /movements?product=&sku=&warehouse=&from=&to=&page=&pageSize=`

Roles: STAFF, MANAGER, VIEWER. Optional filters are `product` (product ID or SKU), `sku`, `warehouse` (warehouse ID or code), `from`, `to`, `page` and `pageSize`. Dates are UTC ISO-8601; `from` is inclusive and `to` is exclusive. Results are movement-line projections, so a transfer has one negative source row and one positive destination row.

```json
{
  "items":[
    {
      "movementId":"4d2e9ef9-2c84-4df1-94c7-7adf1b1c3c11",
      "actor":{"id":"<user-uuid>","email":"staff@example.test","role":"STAFF"},
      "timestamp":"2026-01-01T10:00:00Z",
      "action":"ISSUE",
      "signedQuantity":-2,
      "balanceAfter":8,
      "reference":"SO-2001",
      "warehouseId":"wh-a",
      "warehouseCode":"A",
      "sku":"SKU-001"
    }
  ],
  "page":1,
  "pageSize":10,
  "total":1,
  "totalPages":1,
  "hasNext":false,
  "hasPrevious":false
}
```

Each history row includes actor ID/email/role, timestamp, action, product/SKU/name, warehouse ID/code/name, signed quantity, balanceAfter, reference, reason, `reversalOfMovementId` and `reversalMovementId`. Transfer history exposes the source and destination by retaining both signed lines: the negative line is the source and the positive line is the destination. Each line includes its own immutable `balanceAfter` snapshot.

### `GET /stock/export?warehouse=&sku=&lowStock=`

Roles: STAFF, MANAGER, VIEWER. Accepts the same warehouse, SKU and low-stock filters as `/stock`, ignores pagination and returns every matching balance as `text/csv`. Columns are SKU, product name, warehouse code, warehouse name, current quantity and low-stock status. Fields containing commas, quotes or newlines are RFC-style escaped; values beginning with `=`, `+`, `-` or `@` receive a leading apostrophe before CSV escaping to prevent spreadsheet formula execution.

### `GET /stock/reconciliation?page=1&pageSize=10`

Roles: STAFF, MANAGER, VIEWER. Uses SQL aggregation of all signed movement lines grouped by product and warehouse, including opening, transfer, adjustment and reversal lines, then compares the expected quantity with `StockBalance.quantity`. `page` is 1-based and `pageSize` defaults to 10 with a maximum of 100. Rows are paginated in stable `warehouseCode`, then `sku` order. It returns `totalRows` and `mismatchCount` across the complete reconciliation result, not only the current page, alongside each page's rows and pagination metadata. It never changes balances.

`expectedQuantity` is the combined opening-plus-movement ledger total. The endpoint does not currently split that value into separate opening and subsequent movement subtotals.

## Authentication and catalogue endpoints (T2)

All routes below except `POST /auth/login` require `Authorization: Bearer <JWT>`. JWTs are HS256-signed with `JWT_SECRET` and include an expiry from `JWT_EXPIRES_IN` (for example, `1h`). Passwords and tokens are never written to logs.

### `POST /auth/login`

Public route. Verifies the bcrypt password hash and returns a token and safe user projection:

```json
{
  "requestId":"0d7f3c80-31dd-4e0b-9d1d-2f9d6c3c28d1",
  "accessToken":"<JWT>",
  "expiresIn":3600,
  "user":{"sub":"<uuid>","email":"manager@example.test","role":"MANAGER"}
}
```

Invalid credentials return `401 UNAUTHENTICATED`.

### `GET /auth/me`

Returns the authenticated user projection. Invalid or expired tokens return `401 UNAUTHENTICATED`.

### `GET /warehouses?page=1&pageSize=10`

Roles: STAFF, MANAGER, VIEWER. Returns `{ requestId, items, page, pageSize, total }`, ordered by warehouse code.

### `GET /products?sku=SKU-001&page=1&pageSize=10`

Roles: STAFF, MANAGER, VIEWER. `sku` is an optional case-insensitive contains search. Returns `{ requestId, items, page, pageSize, total }`.

### `POST /products`

Role: MANAGER only. Request:

```json
{"sku":"SKU-NEW","name":"New Product","unit":"each"}
```

The product and one zero-quantity `StockBalance` row for every warehouse are created in one transaction. Unknown fields and invalid values return `400 VALIDATION_ERROR`; a duplicate SKU returns `409 DUPLICATE_SKU`.

The T3 movement endpoints and T4 adjustment, reversal, stock query, movement history, CSV export and reconciliation APIs are implemented. T5 provides the web UI core for login, stock viewing, and receive/issue/transfer submissions. T6 adds movement history, manager adjustments/reversals, CSV download and reconciliation screens.

## T3 validation and transaction behavior

`requestId`, `productId`, `warehouseId`, `sourceWarehouseId` and `destinationWarehouseId` are UUIDs. Every movement quantity, including adjustment and reversal quantity, must be a positive integer no greater than `2,147,483,647`; zero, negative, decimal, non-integer and larger values are rejected with `400 VALIDATION_ERROR`. An increase that would make a PostgreSQL integer stock balance exceed `2,147,483,647` is also rejected with `400 VALIDATION_ERROR`. Normal adjustments require both `warehouseId` and `direction`; reversal requests must omit both. Reversal quantities must exactly match the original movement line quantity. `reference` and `reason` are required nonblank strings, and unexpected fields are rejected. Unknown products or warehouses return `404 NOT_FOUND`; a same-warehouse transfer returns `409 SAME_WAREHOUSE`.

Each receive, issue or transfer runs in one Prisma interactive transaction. The transaction first takes `pg_advisory_xact_lock` using a deterministic PostgreSQL hash of `requestId`, then checks idempotency, updates balances, creates the movement and lines, and stores the response snapshot. Issues and transfer source lines use conditional atomic decrements (`quantity >= requestedQuantity`); an unsuccessful decrement returns `409 INSUFFICIENT_STOCK` and rolls back all writes. Transfer balance keys are sorted by `(warehouseId, productId)` before updates, so opposite-direction transfers use the same lock order. Any later failure rolls back every balance and ledger write.

Only STAFF and MANAGER may call these endpoints. The actor is taken from the authenticated JWT and is never accepted in the request body. VIEWER requests return `403 FORBIDDEN`; missing or invalid tokens return `401 UNAUTHENTICATED`.

The exact local race demonstration command is `npm run demo:race`. It resets and reseeds the local `inventory_ledger` database, runs the transfer/issue/competing-issue sequence, prints both concurrent results and final balances, and exits nonzero unless exactly one competing issue succeeds and Warehouse A ends at 1.

## Idempotency result semantics

For T3 movement requests, the server computes `payloadHash` deterministically from the action, authenticated actor ID and normalized business payload: product, warehouse(s), quantity, reference and reason. Timestamps and `requestId` are excluded.

The canonical representation uses recursively sorted object keys, stable array order and compact UTF-8 JSON before SHA-256 hashing.

After taking the request advisory lock, the server checks whether the `requestId` already exists:

- **Same request ID + same actor + same action and payload:** returns the original immutable `responseSnapshot` with `idempotentReplay: true`.
- **Same request ID + different actor, action or payload:** rejected with `409 REQUEST_ID_REUSED`.

The original response snapshot preserves the movement lines, transfer locations, resulting balances and `balanceAfter` values captured at the original commit. It does not substitute the current `StockBalance` quantity.

The request ID itself is always compared as well as the hash, so a hash collision cannot alias a different request.
