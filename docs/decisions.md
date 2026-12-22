# Architecture and business decisions

This document records the P0 design choices. Each decision includes one rejected alternative.

## D-01: PostgreSQL and one movement service

Use PostgreSQL with Prisma and route every stock mutation through one NestJS movement service. Controllers validate/dispatch; services apply rules; Prisma calls remain out of controllers.

Rejected alternative: allow receive, issue and transfer controllers to update balances independently. That creates multiple write paths and makes atomicity and reconciliation harder to guarantee.

## D-02: Transaction strategy

Each movement and all affected `StockBalance` rows are written in one database transaction. Transfer creates the two signed lines and updates both balances in that transaction. Issue and decrease operations use a conditional `UPDATE ... WHERE quantity >= requested` and treat zero affected rows as insufficient stock. Database checks provide a final nonnegative invariant.

Rejected alternative: update the balance first and write the ledger asynchronously. A process failure could leave stock and history inconsistent.

## D-03: Lock ordering

Before changing balances, identify all `(warehouseId, productId)` keys and sort lexicographically by `warehouseId`, then `productId`. Lock rows in that order. This prevents two transfers from locking the same rows in opposite orders. Complexity is `O(k log k)` for `k` affected balance keys; the normal receive/issue case has `k=1`.

Rejected alternative: lock rows in request order. It permits avoidable deadlocks for opposing transfers.

## D-04: Idempotency

Require a client-generated stable UUID `requestId` on every mutation. Persist it uniquely with a SHA-256 hash of a canonical JSON payload containing operation and business fields (excluding volatile headers). The same request ID and hash returns the original committed result; the same ID with a different hash returns HTTP 409. The UI retains the ID for timeout retries.

Rejected alternative: use a client-generated movement ID without storing the canonical payload. A reused ID with changed business data could be silently misinterpreted.

## D-05: Append-only enforcement

Expose no movement update/delete routes, make movement tables immutable to the application role, and add a PostgreSQL trigger rejecting `UPDATE` and `DELETE` on `Movement` and `MovementLine`. Corrections are new `ADJUST` or `REVERSAL` movements with a reason and optional source movement reference.

Rejected alternative: rely only on the UI hiding edit/delete buttons. Direct API or database access could still rewrite history.

## D-06: Opening stock

Seed opening stock as `OPENING` movements with normal movement lines and resulting balances. This makes reconciliation complete from the ledger and makes the initial quantities explainable.

Rejected alternative: insert unexplained `StockBalance` numbers. That would make the required reconciliation incomplete.

## D-07: Low-stock threshold

Use `quantity <= 5` as the low-stock condition, consistently in API and UI. The threshold is a documented configuration constant for the prototype.

Rejected alternative: let each UI page choose its own threshold. That would produce inconsistent stock warnings.

## D-08: Adjustment direction

Adjustment requests require explicit `INCREASE` or `DECREASE` direction plus a positive quantity. A reversal is an adjustment that references the movement being compensated and writes the opposite signed effect as a new row.

Rejected alternative: accept signed user-entered quantities. It is easier to submit an accidental double-negative and makes authorization/audit intent less clear.

## D-09: Roles

Use `STAFF`, `MANAGER` and `VIEWER`. MANAGER inherits STAFF actions because the project instructions explicitly say managers have staff actions plus adjust/reversal. VIEWER is the name chosen for the brief's read-only user.

Rejected alternative: add separate `ADMIN` and `AUDITOR` roles. The brief does not require them and extra roles would expand scope.

## D-10: Authentication

Use hashed passwords, JWT bearer authentication and API role guards. Sample credentials are fictional and documented outside committed secrets; `.env.example` contains names only.

Rejected alternative: trust a role supplied by the browser. It would not authenticate the actor or protect mutation routes.

## D-11: Reconciliation

Compute expected balances using a SQL aggregation of opening and signed movement lines grouped by product and warehouse, then compare with `StockBalance`. Use pagination for list endpoints and composite B-tree indexes for stock/history filters.

Rejected alternative: query and sum one movement row at a time in application code. That is an N+1 pattern and becomes slower as history grows.

## D-12: CSV safety

Export the currently filtered/displayed balances. Escape text cells beginning with `=`, `+`, `-` or `@` to prevent spreadsheet formula injection.

Rejected alternative: emit raw CSV values. SKU, reference or product text could be interpreted as a spreadsheet formula.

## D-13: Request and response errors

Use one JSON error shape containing `requestId`, stable machine-readable `code`, human-readable `message` and optional `details`. Include the same request ID in the response header. HTTP status conveys broad class; code conveys the business error.

Rejected alternative: return framework-specific validation shapes from different controllers. Clients and tests would need endpoint-specific parsing.

## D-14: Pagination and ordering

All stock and movement lists accept `page`/`pageSize`, cap page size at 100, and use stable ordering (`createdAt DESC, id DESC` for history). The brief requires pagination but does not specify its parameters; these defaults are a prototype assumption.

Rejected alternative: return unbounded lists. History size would eventually affect response time and memory.

## D-15: API details not specified in the brief

Use `requestId` in mutation JSON bodies, UUID identifiers, ISO-8601 UTC dates, `warehouseId`/`productId` filters, and `GET /stock/export` for CSV in addition to the required `GET /stock`. The required six endpoints remain the core contract.

Rejected alternative: infer IDs from SKU/name or put mutation idempotency only in a custom header. Explicit identifiers in the body make examples and replay tests self-contained.

## D-16: Catalogue ownership

The brief requires a catalogue and two warehouses but does not define catalogue CRUD permissions. T2 will seed the required records and keep catalogue/warehouse administration outside the core staff/viewer workflow unless the assessment adds a rule.

Rejected alternative: grant all authenticated roles catalogue write access. That would be an unrequested permission expansion.

## D-17: References and reasons

Every receive, issue, transfer and adjustment requires a nonblank reason and reference because the brief explicitly requires both for movement forms/actions. References are not assumed globally unique because the brief does not state that constraint.

Rejected alternative: make reference numbers globally unique. That could reject legitimate references from different business processes without a stated requirement.

## D-18: Failure and concurrency test database

Use a separate real PostgreSQL test database for transaction, rollback and concurrency tests. Run two independent requests/sessions for competing issue tests and assert both HTTP results and persisted database state.

Rejected alternative: use only mocked repositories or an in-memory database. Those cannot prove PostgreSQL locking, conditional updates or transaction behavior.

## D-19: UI states and responsiveness

Core and history pages show loading, empty, error and success states; mutation retries reuse the same request ID. Layouts are planned for 360px, 768px and 1280px widths per project instructions.

Rejected alternative: treat the API as sufficient and omit failure/retry states. The brief requires an independently demonstrable workflow through the UI as well as API authorization tests.

## D-20: Contradictions and unresolved ambiguities

- The brief says adjustment and compensating reversal but lists only `/movements/adjust`; this design uses that endpoint with optional `reversalOfMovementId`.
- The brief says read-only users but does not name a role; this design uses `VIEWER`.
- The brief does not specify a low-stock threshold; the project instruction sets it to `<= 5`.
- The brief does not specify the request-ID field location/format, error format, pagination parameters, date bounds, CSV columns, auth endpoints, or reference uniqueness; the assumptions above define a provisional contract.
- The brief permits either seeded opening movements or documented starting balances; this design chooses opening movements.
- The brief's receive/issue form has one warehouse, while transfer requires source and destination; the API separates those shapes as described in `docs/api.md`.
