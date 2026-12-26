# Test Evidence

This document records automated test results, database-backed verification, and browser-based manual QA for the Neirah Inventory Ledger project.

## AC-01 — Transfer Conservation and Rollback

- **Test ID:** `T3 inventory movement API - transfers stock with two signed lines and historical balances`
- **Test ID:** `T3 inventory movement API - rejects same-warehouse transfers and rolls back a failure after the first balance update`
- **Preconditions:** PostgreSQL running at `localhost:5432`; migrated and seeded test database; authenticated STAFF token.
- **Input:** Transfer SKU-001 from Warehouse A to Warehouse B with a positive quantity and valid request ID.
- **Expected:** Transfer creates equal and opposite signed ledger lines. Source and destination balances update atomically. Invalid transfers or transaction failures must not leave partial changes.
- **Actual:** API E2E tests passed. The test suite verifies successful transfer, same-warehouse rejection and rollback behaviour.
- **Result:** **Passed**
- **Command:** `npm run api:test`

## AC-02 — Competing Issues

- **Test ID:** `T3 inventory movement API - serializes concurrent duplicate requests and competing issues`
- **Preconditions:** PostgreSQL running, seeded stock and two independent issue requests with different request IDs.
- **Input:** Two concurrent issue requests for quantity 3 against Warehouse A SKU-001.
- **Expected:** Exactly one request succeeds. The other returns insufficient stock. No negative balance or partial ledger entry is allowed.
- **Actual:** Race demonstration:
  - Initial Warehouse A quantity: 10.
  - Transfer 4 to Warehouse B: A = 6, B = 7.
  - Issue 2 from A: A = 4.
  - Two concurrent issues of 3: one succeeds and one returns `409 INSUFFICIENT_STOCK`.
  - Final balances: A = 1, B = 7.
- **Result:** **Passed**
- **Command:** `npm run demo:race`

## AC-03 — Idempotent Replay

- **Test ID:** `T3 inventory movement API - replays idempotently for the same actor and rejects a changed payload`
- **Test ID:** `T3 inventory movement API - serializes concurrent duplicate requests and competing issues`
- **Preconditions:** Migrated PostgreSQL test database and authenticated actor.
- **Input:** Repeat a committed movement request with the same request ID and payload, then reuse that request ID with a changed payload.
- **Expected:** Identical requests replay the original response without creating another movement. Changed payloads return `409 REQUEST_ID_REUSED`.
- **Actual:** API E2E test suite passed, including idempotency and concurrent request scenarios.
- **Result:** **Passed**
- **Command:** `npm run api:test`

## AC-04 — CSV, Reconciliation and Authorization

- **Test ID:** `T4 adjustments, reversals, stock, history, CSV and reconciliation - exports all filtered stock rows with escaping and formula protection for every role`
- **Test ID:** `T4 adjustments, reversals, stock, history, CSV and reconciliation - enforces adjustment authorization and leaves unauthorized state unchanged`
- **Test ID:** `T4 adjustments, reversals, stock, history, CSV and reconciliation - reconciles SQL ledger totals and reports discrepancies without changing balances`
- **Preconditions:** Migrated PostgreSQL test database, seeded users and authenticated tokens.
- **Input:** CSV export requests, unauthorized STAFF adjustment attempt and stock reconciliation requests.
- **Expected:** CSV exports filtered data safely. Unauthorized adjustment attempts are rejected. Reconciliation reports ledger and stock balance differences without modifying balances.
- **Actual:** API E2E tests passed. A separate authenticated reconciliation request returned:
  - Total records: 10
  - Discrepancy count: 0
  - All records reconciled: `true`
  - Overall reconciliation: `true`
- **Result:** **Passed**
- **Commands:** `npm run api:test`, `GET /stock/reconciliation`

## Additional Automated Verification

| Check | Actual result | Command |
|---|---|---|
| Web lint | Passed | `npm run web:lint` |
| Web typecheck | Passed | `npm run web:typecheck` |
| Web unit tests | Passed, 2 suites / 17 tests | `npm run web:test` |
| Web production build | Passed | `npm run web:build` |
| API lint | Passed | `npm run api:lint` |
| API typecheck | Passed | `npm run api:typecheck` |
| API E2E tests | Passed, 4 suites / 36 tests | `npm run api:test` |
| API production build | Passed | `npm run api:build` |
| Race demonstration | Passed | `npm run demo:race` |
| Stock reconciliation | Passed, 10 records / 0 discrepancies | `GET /stock/reconciliation` |

## Browser Manual QA

The following features were manually tested in the browser.

| Test | Expected behaviour | Actual result |
|---|---|---|
| Manager login | Manager can log in | Passed |
| Stock dashboard | Stock balances and low-stock indicators display correctly | Passed |
| Increase adjustment | SKU-001 Warehouse A quantity changes from 1 to 3 | Passed |
| Decrease adjustment | Quantity changes from 3 to 2 | Passed |
| Insufficient stock | Decrease of 5 with available stock 2 is rejected | Passed |
| Movement reversal | Original adjustment can be reversed | Passed |
| Duplicate reversal | Reverse action is unavailable after reversal | Passed |
| Final stock verification | Warehouse A SKU-001 quantity becomes 0 | Passed |
| STAFF permissions | Manager-only adjustment and reversal controls are hidden | Passed |
| VIEWER permissions | Read-only access and role restrictions work | Passed |
| Movement history filters | Product, warehouse and date filters work | Passed |
| Pagination | Page size 5, Next and Previous navigation work | Passed |
| CSV export | CSV file downloads successfully | Passed |
| Reconciliation page | Ledger and current stock values display correctly | Passed |

## Responsive QA

| Screen width | Device category | Actual result |
|---|---|---|
| 360px | Mobile | Passed |
| 768px | Tablet | Passed |
| 1280px | Desktop | Passed |

Additional mobile verification:

- Stock table supports horizontal scrolling.
- Table scrolling does not require the entire page to scroll horizontally.
- No visible layout overlap or clipped controls was observed during the manual checks.

## Remaining Submission Tasks

| Task | Status |
|---|---|
| Fresh clone setup verification | Pending |
| 3–5 minute project demonstration video | Pending |
| Final Git review and commit/push | Pending |

**Note:** Automated test results and browser manual test results are documented separately. Manual checks represent the user-observed browser behaviour and are not additional automated test counts.