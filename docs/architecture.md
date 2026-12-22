# Architecture

Design only. Planned stack: Next.js/Tailwind web app, NestJS API, Prisma and PostgreSQL. Controllers handle HTTP and DTO validation; services own business rules; Prisma access stays in services/repositories. All stock mutations use the movement service.

## System diagram

```mermaid
flowchart LR
  U[Browser users] --> W[Next.js web UI]
  W -->|JWT + requestId| API[NestJS API]
  API --> AUTH[Auth module\nJWT and role guards]
  API --> CAT[Products and warehouses modules]
  API --> MOV[Movement module\nreceive issue transfer adjust]
  API --> STOCK[Stock and history module\nfilters pagination CSV reconciliation]
  AUTH --> DB[(PostgreSQL)]
  CAT --> DB
  MOV --> TX[Prisma transaction\nlocks + conditional updates]
  STOCK --> DB
  TX --> DB
  DB --> TRG[Append-only trigger\nconstraints and indexes]
```

## Module responsibilities

| Module | Responsibilities | Does not do |
|---|---|---|
| Auth | Password hashing, login, JWT issuance, authenticated actor, role guards | Stock writes or permission decisions in the UI only |
| Products | Product/SKU CRUD needed for catalogue, SKU uniqueness and unit validation; create zero `StockBalance` rows for every existing warehouse in the same transaction | Direct movement or balance quantity updates outside the catalogue transaction |
| Warehouses | Warehouse records and lookup/validation; create zero `StockBalance` rows for every existing product in the same transaction | Direct movement or balance quantity updates outside the catalogue transaction |
| Movements | DTO validation, request-id idempotency, receive/issue/transfer/adjust/reversal rules, actor/reason/reference, transaction orchestration | HTTP formatting or UI state |
| Stock | Balance reads, low-stock flag, filters, pagination, reconciliation aggregation and CSV escaping | Any second stock-write path |
| Web core | Login, role-aware forms, loading/empty/error/success states, retry with same request ID, responsive layouts | Trusting client-calculated balances or enforcing security alone |
| Web history/export | Movement filters, history display and CSV export controls | Rewriting ledger history |
| Database | Constraints, foreign keys, unique request IDs, nonnegative checks, indexes, append-only trigger | Business workflow orchestration |

## Common mutation pipeline

```mermaid
sequenceDiagram
  participant UI as Web UI
  participant API as Movement controller
  participant S as Movement service
  participant DB as PostgreSQL

  UI->>API: POST movement + stable requestId + JWT
  API->>API: Validate DTO and role
  API->>S: actor, normalized payload
  S->>DB: Begin transaction
  S->>DB: pg_advisory_xact_lock(hash(requestId))
  S->>DB: Find requestId and payload hash
  alt Existing request, same hash
    DB-->>S: Original result
    S-->>API: Original stored response, including balanceAfter snapshots; no writes
  else Existing request, changed hash
    DB-->>S: Hash mismatch
    S-->>API: 409 REQUEST_ID_REUSED
  else New request
    S->>DB: Lock sorted balance rows
    S->>DB: Conditional balance updates
    S->>DB: Insert movement, immutable responseSnapshot and lines with balanceAfter snapshots
    alt Any validation, constraint or write failure
      DB-->>S: Error; rollback all writes
      S-->>API: Error with request ID
    else Success
      DB-->>S: Commit
      S-->>API: Movement result and balances
    end
  end
  API-->>UI: Consistent response with request ID
```

## Receive

1. Authenticate actor and require STAFF or MANAGER.
2. Validate warehouse, product, positive integer quantity, reason and reference.
3. Begin the transaction, take `pg_advisory_xact_lock` on a deterministic hash of `requestId`, and look up the existing movement. Return its `responseSnapshot` for the same hash, or 409 for a different hash; only a new request proceeds.
4. Lock the `(warehouseId, productId)` balance row in canonical order.
5. Increment the balance, then insert the positive receive movement/line with its `responseSnapshot`.
6. Commit both ledger and balance, or roll back both on failure.

## Issue

1. Authenticate actor and require STAFF or MANAGER.
2. Validate positive integer quantity and required metadata.
3. Begin the transaction, take `pg_advisory_xact_lock` on a deterministic hash of `requestId`, and look up the existing movement. Return its `responseSnapshot` for the same hash, or 409 for a different hash; only a new request proceeds.
4. Lock the source balance row in canonical order.
5. Perform a conditional decrement where `quantity >= requestedQuantity`.
6. If no row is updated, return `INSUFFICIENT_STOCK`; insert no movement.
7. If successful, insert a signed negative issue line with the resulting `balanceAfter` and commit the balance and ledger together.

## Transfer

1. Authenticate actor and require STAFF or MANAGER.
2. Validate positive integer quantity and reject equal source/destination warehouses.
3. Begin the transaction, take `pg_advisory_xact_lock` on a deterministic hash of `requestId`, and look up the existing movement. Return its `responseSnapshot` for the same hash, or 409 for a different hash; only a new request proceeds.
4. Sort both `(warehouseId, productId)` keys by `(warehouseId, productId)` and lock in that order.
5. Inside the transaction, validate the transfer shape: exactly two lines, the same product, distinct warehouses, equal absolute quantities and opposite signs. These cross-row rules are service validations or database-trigger validations, not a simple row-level `CHECK`.
6. Conditionally decrement source, then increment destination inside the same transaction.
7. Derive source from the negative line and destination from the positive line; insert the movement, immutable `responseSnapshot` and both lines with `balanceAfter` values atomically after the two balance updates. No later update is made to ledger rows.
8. Commit both sides, or roll back both sides and the ledger if any step fails.

```mermaid
sequenceDiagram
  participant C as Client
  participant M as Movement service
  participant DB as PostgreSQL
  C->>M: transfer(source, destination, quantity, requestId)
  M->>DB: BEGIN; pg_advisory_xact_lock(hash(requestId)); lookup requestId/hash
  M->>DB: lock sorted source/destination balances
  alt source == destination or invalid quantity
    M-->>C: 400 validation error; no transaction writes
  else insufficient source or mid-transfer failure
    DB-->>M: conditional update/failure
    M->>DB: ROLLBACK
    M-->>C: error; unchanged balances and ledger
  else valid
    M->>DB: decrement source and increment destination
    M->>DB: validate two signed lines and insert movement + responseSnapshot + two lines
    M->>DB: COMMIT
      M-->>C: success, both locations, signed lines and stored balanceAfter values
  end
```

## Adjustment and reversal

1. Authenticate and require MANAGER.
2. Validate explicit direction (`INCREASE` or `DECREASE`), positive integer quantity, reason and reference. A request with `reversalOfMovementId` is classified as `REVERSAL`; a normal adjustment must omit it.
3. Only `RECEIVE`, `ISSUE`, `TRANSFER` and `ADJUST` are reversible; `OPENING` and `REVERSAL` are not. For a `REVERSAL`, inside the transaction validate that the original exists, is a committed eligible movement, has no existing reversal, and can be fully negated without making any balance negative. Lock the original and affected balance rows; never mutate the original row.
4. Apply the same conditional nonnegative balance update and transaction pattern as issue/receive.
5. Insert a new `ADJUST` or `REVERSAL` movement with a signed line, immutable `balanceAfter`, response snapshot and audit metadata. The transaction order is lock, lookup, update balances, insert `Movement` with `responseSnapshot` and lines; ledger rows are never updated later.
6. A staff/viewer request is rejected before any database write.

```mermaid
sequenceDiagram
  participant C as Client
  participant G as Role guard
  participant M as Movement service
  participant DB as PostgreSQL
  C->>G: POST /movements/adjust
  alt not MANAGER
    G-->>C: 403 FORBIDDEN; no ledger effect
  else manager
    G->>M: explicit direction + reason + requestId
    M->>DB: BEGIN; pg_advisory_xact_lock(hash(requestId)); lookup requestId/hash
    alt duplicate same payload
      DB-->>M: original result
      M-->>C: original result, no duplicate
    else valid new adjustment/reversal
      M->>DB: conditional balance update
      M->>DB: insert compensating movement/line
      M->>DB: COMMIT
      M-->>C: success
    else failure
      M->>DB: ROLLBACK
      M-->>C: error; no partial change
    end
  end
```

## Read and reconciliation flow

The stock and movement query services apply validated filters, stable ordering and pagination. Reconciliation uses SQL aggregation of opening and signed movement lines grouped by warehouse/product, then compares the result to `StockBalance`; it does not issue one query per row. Tests also assert this invariant after mutations, but mutations do not run a full-history reconciliation check. Because every product/warehouse pair has a `StockBalance` row, including zero rows, low-stock queries include products with no stock. CSV export serializes the displayed balance result and escapes cells beginning with formula characters.
