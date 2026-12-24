# Data model

PostgreSQL/Prisma design. Timestamps are UTC. Quantities are integer values. Opening stock is represented as `OPENING` movements so the ledger is the source of reconciliation.

## ER diagram

```mermaid
erDiagram
  User ||--o{ Movement : creates
  Movement ||--o| Movement : reverses
  Product ||--o{ StockBalance : has
  Warehouse ||--o{ StockBalance : contains
  Movement ||--|{ MovementLine : contains
  Product ||--o{ MovementLine : identifies
  Warehouse ||--o{ MovementLine : source_or_destination

  User {
    uuid id PK
    string email UK
    string passwordHash
    enum role "STAFF|MANAGER|VIEWER"
    timestamptz createdAt
  }
  Product {
    uuid id PK
    string sku UK
    string name
    string unit
    timestamptz createdAt
    timestamptz updatedAt
  }
  Warehouse {
    uuid id PK
    string code UK
    string name
    timestamptz createdAt
  }
  StockBalance {
    uuid warehouseId PK,FK
    uuid productId PK,FK
    int quantity
    timestamptz updatedAt
  }
  Movement {
    uuid id PK
    enum action "OPENING|RECEIVE|ISSUE|TRANSFER|ADJUST|REVERSAL"
    uuid actorId FK
    string requestId UK
    string payloadHash
    string reference
    string reason
    uuid reversalOfId FK,UK
    jsonb responseSnapshot
    timestamptz createdAt
  }
  MovementLine {
    uuid id PK
    uuid movementId FK
    uuid productId FK
    uuid warehouseId FK
    int signedQuantity
    int balanceAfter
  }
```

## Constraints

- `User.email`, `Product.sku`, `Warehouse.code` and `Movement.requestId` are unique and non-null.
- `StockBalance` has a composite primary key `(warehouseId, productId)` and quantity `CHECK (quantity >= 0)`.
- `StockBalance` is mutable operational state. Its quantity may change only inside the same database transaction that inserts the corresponding `Movement` and `MovementLine` rows. `Movement` and `MovementLine` are append-only historical records; their fields, including `balanceAfter` and `responseSnapshot`, never change after commit.
- `MovementLine.balanceAfter` stores the resulting `StockBalance.quantity` for that line's `(warehouseId, productId)` immediately after the movement commits. It is an immutable historical snapshot; later movements never change it. For a transfer, each line stores the post-transfer balance at its own location.
- `MovementLine.signedQuantity` determines direction: positive increases stock and negative decreases stock. There is no separate direction column.
- Product SKU, name, unit, warehouse code/name, movement action, reference, reason, actor, request ID and timestamps are required according to the operation. `reversalOfId` is nullable except when the operation is a reversal.
- `MovementLine.signedQuantity <> 0`; standard actions use positive input, with service-generated signs. Opening/receive/adjust-increase are positive; issue/adjust-decrease/transfer-source are negative; transfer-destination is positive.
- Reversible actions are `RECEIVE`, `ISSUE`, `TRANSFER` and `ADJUST`. `OPENING` and `REVERSAL` are not reversible.
- Foreign keys reference existing users, products, warehouses and movements. Deleting referenced catalogue, warehouse or user records is restricted to preserve history.
- A movement must have at least one line. A transfer must have exactly two lines, both for the same product, in distinct warehouses, with equal absolute quantities and opposite signs. These cross-row rules are validated inside the movement transaction by service logic or an appropriate PostgreSQL trigger; they cannot be enforced by a simple row-level `CHECK` constraint.
- `Movement.reversalOfId` is a nullable self-referencing foreign key with a unique constraint, so one original movement can have at most one reversal. Only `REVERSAL` movements may set it, and a `REVERSAL` must set it. A reversal is assumed to be a full reversal of the referenced movement; partial reversals are not supported in this design and require a product decision before implementation.
- A reversal validates inside the same transaction that the original movement exists, is a committed eligible non-`REVERSAL` movement, has not already been reversed, and can be fully negated without making any affected `StockBalance` negative. The original movement and affected balance rows are locked before validation and update. The unique `reversalOfId` constraint is the final database guarantee that only one reversal can reference an original movement.
- The source and destination of a transfer are derived from its two signed lines: the negative line is the source and the positive line is the destination. The API exposes both locations explicitly in transfer responses and movement-history projections.
- No HTTP update/delete routes exist for movements. A PostgreSQL trigger rejects `UPDATE` and `DELETE` on `Movement` and `MovementLine`.
- `MovementLine` has a unique constraint on `(movementId, warehouseId, productId)`, preventing duplicate lines for one movement/location/product and covering movement-line lookup. No separate standalone `MovementLine(movementId)` index is needed.
- `payloadHash` stores SHA-256 over deterministic UTF-8 canonical JSON containing `action`, authenticated `actorId`, and the canonical request payload, including adjustment direction and optional `reversalOfMovementId`. Canonical JSON uses recursively sorted object keys, preserves array order, omits no defined business fields, and has no insignificant whitespace. The same request ID plus the same hash returns the original stored result; the same request ID plus a different hash returns 409.
- Every mutation transaction first takes `pg_advisory_xact_lock` on a deterministic hash of `requestId`, then looks up the existing `Movement` by `requestId`. The same `payloadHash` returns the stored `responseSnapshot`; a different hash returns 409. Only a new request may lock or update balances and insert ledger rows.
- `responseSnapshot` stores the complete successful API response body produced at commit time, including movement ID, action, request ID, all line fields, all resulting balances, transfer locations and any response metadata. On an idempotent replay, the service returns this immutable snapshot (with `X-Request-Id` deterministically recreated from `requestId`) rather than reconstructing from current `StockBalance`. `balanceAfter` preserves per-line historical balances, while `responseSnapshot` preserves the complete response shape and values.
- Every product/warehouse pair has a `StockBalance` row, including zero quantity. Product creation inserts zero rows for all existing warehouses; warehouse creation inserts zero rows for all existing products. Each operation is in the same transaction as the catalogue/warehouse creation, and seed/reset creates the full Cartesian set. This ensures zero-stock products appear in ordinary and low-stock queries.
- `createdAt` values are generated by the database in UTC; `updatedAt` applies to mutable catalogue and balance rows only.

## Prisma migration requirements

The nonnegative `CHECK` constraints, the append-only `UPDATE`/`DELETE` triggers, and any cross-column invariants that Prisma schema syntax cannot express must be installed with custom SQL in Prisma migration files. They must not be assumed to exist merely because the Prisma model describes the fields. The unique constraints and foreign keys should also be verified in the generated migration and database inspection.

## Indexes

- `Product(sku)` unique index for lookup and uniqueness.
- `StockBalance(productId, warehouseId)` B-tree index for product-centric stock filters.
- `Movement(requestId)` unique B-tree index for idempotency.
- `Movement(createdAt DESC, id DESC)` B-tree index for stable history pagination.
- `Movement(actorId, createdAt DESC)` B-tree index for actor history.
- `MovementLine(productId, warehouseId, movementId)` B-tree index for reconciliation and product/location filters.
- `MovementLine(warehouseId, productId)` B-tree index for location stock/history queries.
- The unique B-tree index on `MovementLine(movementId, warehouseId, productId)` covers movement-line lookup; no redundant standalone `MovementLine(movementId)` index is planned.

## Balance invariant

For every `(warehouse, product)`, mutable `StockBalance.quantity` must equal the seeded opening movement total plus the sum of all subsequent signed movement lines for that warehouse/product. The reconciliation query independently verifies this invariant with SQL aggregation across all rows, and tests cover it after mutations. Transfer conservation is checked as one negative source line and one equal positive destination line. A movement/line insert without its corresponding balance update, or a balance update without its ledger rows, is invalid because both are committed in one transaction.
