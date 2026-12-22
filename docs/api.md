# API contract

All endpoints use JSON and UTC ISO-8601 timestamps. Protected endpoints require `Authorization: Bearer <JWT>`. Mutation requests require a stable `requestId` (UUID) in the body. Every response includes `requestId` in the body and `X-Request-Id` in the header. Pagination uses `page` (1-based) and `pageSize` (default 25, maximum 100).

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

`direction` is required. A normal adjustment omits `reversalOfMovementId`; providing it classifies the new movement as `REVERSAL`. The referenced history row is never edited.

Inside the transaction, the original movement must exist, be a committed eligible non-`REVERSAL` movement, have no existing reversal, and be fully reversible without making any affected stock balance negative. `reversalOfMovementId` is unique: only one reversal may reference an original movement. This design assumes only full reversals are supported; partial reversals are not supported until a product decision is made. A duplicate reversal attempt returns a conflict and creates no new movement.

## Read endpoints

### `GET /stock?warehouse=&sku=`

Roles: STAFF, MANAGER, VIEWER. Optional filters: `warehouse`, `sku`, `lowStock`, `page`, `pageSize`. The response includes product, warehouse, quantity and `lowStock` (`quantity <= 5`).

```json
{
  "items":[
    {"warehouseId":"wh-a","warehouseCode":"A","productId":"p-1","sku":"SKU-001","quantity":5,"lowStock":true}
  ],
  "page":1,
  "pageSize":25,
  "total":1
}
```

### `GET /movements`

Roles: STAFF, MANAGER, VIEWER. Optional filters: `product`, `warehouse`, `from`, `to`, `action`, `page`, `pageSize`. `from`/`to` are UTC ISO-8601 bounds.

```json
{
  "items":[
    {
      "movementId":"4d2e9ef9-2c84-4df1-94c7-7adf1b1c3c11",
      "actor":"staff@example.test",
      "timestamp":"2026-01-01T10:00:00Z",
      "action":"ISSUE",
      "signedQuantity":-2,
      "balanceAfter":8,
      "reference":"SO-2001",
      "warehouseId":"wh-a",
      "sku":"SKU-001"
    }
  ],
  "page":1,
  "pageSize":25,
  "total":1
}
```

Transfer history exposes the source and destination by retaining both signed lines: the negative line is the source and the positive line is the destination. Each line includes its own immutable `balanceAfter` snapshot.

### `GET /stock/export`

Roles: STAFF, MANAGER, VIEWER. Accepts the same stock filters as `/stock` and returns `text/csv` for the displayed filtered balances. CSV cells are formula-injection safe.

## Planned supporting auth/catalogue endpoints

The brief does not list authentication or catalogue endpoints, but the working prototype needs them. Planned endpoints are `POST /auth/login`, `GET/POST /products`, and `GET/POST /warehouses`; their exact public contract will be finalized in T2 without changing the six mandatory movement/stock endpoints.

## Idempotency result semantics

The server computes `payloadHash` deterministically from the action, authenticated actor ID, and canonical request payload. The canonical representation uses recursively sorted object keys, stable array order and compact UTF-8 JSON before SHA-256 hashing. The same `requestId` with the same hash returns the immutable `responseSnapshot` captured at the original commit, including the originally stored movement lines, transfer locations, resulting balances and `balanceAfter` values. It does not substitute the current `StockBalance` quantity. The same `requestId` with a different hash is rejected with `409 REQUEST_ID_REUSED`.
