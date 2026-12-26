# Architecture and business decisions

This document records the P0 design choices. Each decision includes one rejected alternative.

## D-01: PostgreSQL and one movement service

Use PostgreSQL with Prisma and route every stock mutation through one NestJS movement service. T3 implements receive, issue and transfer through this single service. Controllers validate/dispatch; services apply rules; Prisma calls remain out of controllers.

Rejected alternative: allow receive, issue and transfer controllers to update balances independently. That creates multiple write paths and makes atomicity and reconciliation harder to guarantee.

## D-02: Transaction strategy

Each T3 mutation begins one database transaction by taking `pg_advisory_xact_lock` on a deterministic hash of `requestId`, then looking up an existing `Movement`. A matching `payloadHash` returns its immutable `responseSnapshot`; a different hash returns HTTP 409. T3 hashes the action, authenticated actor ID and normalized business payload, excluding timestamps and requestId. Only a new request proceeds to lock balances, update them, and insert the `Movement` with its `responseSnapshot` and lines. Transfer creates the two signed lines and updates both balances in that transaction. Issue and decrease operations use a conditional `UPDATE ... WHERE quantity >= requested` and treat zero affected rows as insufficient stock. Database checks provide a final nonnegative invariant. Ledger rows are never updated after insertion.

Rejected alternative: update the balance first and write the ledger asynchronously. A process failure could leave stock and history inconsistent.

## D-03: Lock ordering

Before changing balances, identify all `(warehouseId, productId)` keys and sort lexicographically by `warehouseId`, then `productId`. Lock rows in that order. This prevents two transfers from locking the same rows in opposite orders. Complexity is `O(k log k)` for `k` affected balance keys; the normal receive/issue case has `k=1`.

Rejected alternative: lock rows in request order. It permits avoidable deadlocks for opposing transfers.

## D-04: Idempotency

Require a client-generated stable UUID `requestId` on every mutation. Inside the transaction, first take `pg_advisory_xact_lock` on a deterministic hash of the request ID, then look up the unique `Movement.requestId`.

Persist the request ID with a SHA-256 hash over deterministic UTF-8 canonical JSON containing the action, authenticated actor ID and canonical business request payload. Timestamps and requestId are excluded. Canonical JSON recursively sorts object keys, preserves array order and uses no insignificant whitespace.

On commit, store the complete successful response body in an immutable `responseSnapshot`. The same request ID with the same actor, action and payload returns that snapshot with `idempotentReplay: true`, including the originally stored `MovementLine.balanceAfter` values; it never substitutes the current stock balance.

The same request ID with a different actor, action or business payload returns HTTP 409 `REQUEST_ID_REUSED`. Only new requests touch balances or insert ledger rows. The UI retains the ID for timeout retries.

Rejected alternative: hash only the request body without action or authenticated actor context. A reused ID across different actors or actions could otherwise be treated as the original request, potentially returning another actor's response instead of rejecting the reuse.

## D-05: Append-only enforcement

Expose no movement update/delete routes, make movement tables immutable to the application role, and add a PostgreSQL trigger rejecting `UPDATE` and `DELETE` on `Movement` and `MovementLine`. Corrections are new `ADJUST` or `REVERSAL` movements with a reason and optional source movement reference. `MovementLine.balanceAfter` is written at commit time and never changes when later movements occur.

Rejected alternative: rely only on the UI hiding edit/delete buttons. Direct API or database access could still rewrite history.

## D-06: Opening stock and zero balance rows

Seed opening stock as `OPENING` movements with normal movement lines and resulting balances. Also create a zero `StockBalance` row for every product/warehouse pair. Creating a product inserts zero rows for all existing warehouses; creating a warehouse inserts zero rows for all existing products. These inserts occur transactionally with catalogue/warehouse creation, and seed/reset creates the full Cartesian set. This makes reconciliation complete from the ledger, makes initial quantities explainable, and ensures zero-stock products appear in low-stock results.

Rejected alternative: create balance rows only after the first movement, or insert unexplained nonzero `StockBalance` numbers. The former hides zero-stock products from low-stock queries; the latter makes reconciliation incomplete.

## D-07: Low-stock threshold

Use `quantity <= 5` as the low-stock condition, consistently in API and UI. The threshold is a documented configuration constant for the prototype.

Rejected alternative: let each UI page choose its own threshold. That would produce inconsistent stock warnings.

## D-08: Adjustment direction

Adjustment requests require explicit `INCREASE` or `DECREASE` direction plus a positive quantity. `RECEIVE`, `ISSUE`, `TRANSFER` and `ADJUST` are reversible; `OPENING` and `REVERSAL` are not. A reversal is a new movement with action `REVERSAL` that references the movement being compensated and writes the opposite signed effect as a new row. `reversalOfId` is unique, so one original movement can have at most one reversal. This design assumes a reversal is full and exact; partial reversals are not supported. Because the brief does not specify partial reversal behavior, that is an unresolved product decision before implementation.

Rejected alternative: accept signed user-entered quantities. It is easier to submit an accidental double-negative and makes authorization/audit intent less clear.

## D-09: Roles

Use `STAFF`, `MANAGER` and `VIEWER`. MANAGER inherits STAFF actions because the project instructions explicitly say managers have staff actions plus adjust/reversal. VIEWER is the name chosen for the brief's read-only user.

Rejected alternative: add separate `ADMIN` and `AUDITOR` roles. The brief does not require them and extra roles would expand scope.

## D-10: Authentication

Use hashed passwords, JWT bearer authentication and API role guards. Sample credentials are fictional and documented outside committed secrets; `.env.example` contains names only.

Rejected alternative: trust a role supplied by the browser. It would not authenticate the actor or protect mutation routes.

## D-11: Reconciliation

Compute expected balances using a SQL aggregation of opening and signed movement lines grouped by product and warehouse, then compare with mutable `StockBalance`. Do not run a full-history reconciliation check in every mutation; retain reconciliation coverage in tests and the standalone reconciliation query. Use pagination for list endpoints and composite B-tree indexes for stock/history filters.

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

- The brief says adjustment and compensating reversal but lists only `/movements/adjust`; this design uses that endpoint, with `reversalOfMovementId` optional for normal adjustments and classifying the movement as `REVERSAL` when present.
- The brief says read-only users but does not name a role; this design uses `VIEWER`.
- The brief does not specify a low-stock threshold; the project instruction sets it to `<= 5`.
- The brief does not specify the request-ID field location/format, error format, pagination parameters, date bounds, CSV columns, auth endpoints, or reference uniqueness; the assumptions above define a provisional contract.
- The brief permits either seeded opening movements or documented starting balances; this design chooses opening movements.
- The brief's receive/issue form has one warehouse, while transfer requires source and destination; the API separates those shapes as described in `docs/api.md`.

## D-21: Historical balance snapshots

Each `MovementLine` stores `balanceAfter`, the resulting balance for its warehouse/product immediately after that movement commits. It is immutable historical data. Duplicate request replay returns the original stored line and `balanceAfter`, not the current `StockBalance` after later movements. Signed quantity is the sole direction indicator: positive increases stock and negative decreases stock.

Rejected alternative: calculate `balanceAfter` at read time from the current balance or keep a separate direction column. Read-time calculation would corrupt historical results after later movements; a direction column would duplicate the sign and permit contradictory data.

## D-22: Transfer location derivation

Transfer source and destination are derived from the signed movement lines: the negative line is the source and the positive line is the destination. API transfer responses and movement-history projections expose both locations explicitly so consumers do not need to infer them from an opaque movement ID.

Rejected alternative: store independent source/destination columns as another source of truth. That could disagree with the signed lines used for reconciliation.

## D-23: Reversal uniqueness and partial reversal assumption

Make `Movement.reversalOfId` unique and self-referencing. Only `REVERSAL` movements may populate it, and a `REVERSAL` must populate it. The unique constraint rejects a second reversal of the same original movement before a second ledger effect can be committed. Partial reversals are not supported by this design; the brief is silent, so this full-reversal-only rule requires product confirmation.

Rejected alternative: allow multiple partial reversal rows without a defined allocation/remaining-quantity rule. That would make duplicate and over-reversal prevention ambiguous.

## D-24: Database-only invariants in Prisma migrations

Implement the `CHECK (quantity >= 0)` constraints, append-only triggers, and any cross-column invariants that Prisma schema syntax cannot express through custom SQL in Prisma migration files. The Prisma schema is not treated as proof that these database protections exist; migrations and database inspection must establish them.

Rejected alternative: rely on application validation or assume Prisma generates unsupported checks/triggers. Either leaves direct database writes or migration behavior insufficiently protected.

## D-25: T4 adjustment and reversal path

Use the existing `MovementService` transaction for normal adjustments and full reversals. A normal adjustment converts explicit `INCREASE`/`DECREASE` direction into a signed line. A reversal locks the original movement row with `FOR UPDATE`, validates eligibility and uniqueness, derives the exact opposite of every original line, and writes a new `REVERSAL` movement with `reversalOfId`; the original rows are never edited. The same conditional balance update prevents a reversal from creating negative stock.

Rejected alternative: update the original movement or add a separate reversal writer. Both would violate append-only history or create a second stock mutation path.

## D-26: T4 query and export strategy

Stock and movement history use database-side filters, counts and pagination. Movement history is projected from immutable movement lines, preserving one signed row per affected warehouse. CSV export reuses stock filters but deliberately omits pagination so every matching balance is exported; cells beginning with `=`, `+`, `-` or `@` receive a leading apostrophe before CSV quoting.

Rejected alternative: load all stock/history rows into memory and paginate or export in application code. That would make response memory and latency scale with the entire ledger rather than the requested page.

## D-27: SQL reconciliation

Reconciliation aggregates `MovementLine.signedQuantity` in PostgreSQL by warehouse and product, joins that result to mutable `StockBalance`, and reports differences without correcting them. This is `O(n)` in movement lines at the database level and preserves an auditable discrepancy instead of hiding it.

Rejected alternative: trust current balances or run one query per product/warehouse. The former cannot detect drift and the latter creates an N+1 reconciliation path.

## D-28: Web session storage for JWT sessions

The web client stores the authenticated JWT and safe user projection in `sessionStorage`, never `localStorage`. This keeps the session scoped to the browser tab and clears it when the tab/session ends, reducing persistence on shared devices. The trade-off is that closing the tab loses the session and sessionStorage does not protect against an XSS vulnerability; the API remains the security boundary and all protected requests still require backend JWT and role guards.

Rejected alternative: store the bearer token in localStorage for persistence across browser restarts. That improves convenience but leaves a long-lived token available to scripts in the origin and was not necessary for this assessment UI.
