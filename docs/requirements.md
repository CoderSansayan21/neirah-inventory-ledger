# Requirements traceability

Source of truth: `docs/brief.md`. T1 setup, schema, migration, seed and reset work is implemented and verified. T2 implementation and automated E2E verification are complete; manual API verification and final code review/commit remain pending. Statuses distinguish implementation completion from acceptance verification completion.

## T1 completion mapping

| T1 deliverable | Evidence | Status |
|---|---|---|
| Pinned NestJS/Prisma API setup with strict TypeScript; no web app | `package.json`, `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/src/` | Implemented |
| Prisma schema and PostgreSQL migration constraints/triggers | `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/202512220001_init/migration.sql` | Implemented |
| Validated environment and example file | `apps/api/src/config/env.ts`, `.env.example` | Implemented |
| Idempotent warehouses/products/users/balances/opening seed | `apps/api/prisma/seed.ts` | Implemented; verified by T1 database tests (4/4 passed) |
| Local-only reset command | `apps/api/prisma/reset.ts`, `db:reset` script | Implemented |
| Test-database seed, CHECK, append-only and reconciliation tests | `apps/api/test/database.spec.ts` | Implemented and verified (4/4 T1 database tests passed) |

Planned task locations:

- T1: setup, Prisma schema, migrations, seed and reset fixtures.
- T2: authentication, catalogue and warehouse APIs.
- T3: receive, issue and transfer service/controller plus concurrency tests.
- T4: adjustment/reversal, stock and movement queries, reconciliation and CSV.
- T5: core UI forms and stock views.
- T6: UI movement history, filters, export and retry handling.
- T7: final review, acceptance evidence and documentation.

## T2 completion mapping

| T2 deliverable | Evidence | Status |
|---|---|---|
| Hashed-password login and current-user JWT endpoints | `apps/api/src/auth/`, `apps/api/test/t2.e2e-spec.ts` | Implemented; verified by T2 E2E tests (6/6 passed across T2) |
| Global JWT and role guards with explicit public login route | `apps/api/src/auth/jwt-auth.guard.ts`, `roles.guard.ts`, `auth.decorator.ts` | Implemented |
| Warehouse/product catalogue endpoints and manager-only product creation | `apps/api/src/catalogue/`, `apps/api/test/t2.e2e-spec.ts` | Implemented; verified by T2 E2E tests (6/6 passed across T2) |
| Strict DTO validation, request IDs, error envelope and structured logs | `apps/api/src/common/`, `apps/api/src/app.module.ts` | Implemented |
| T2 API contract and permission documentation | `docs/api.md`, `docs/permissions.md` | Implemented |

## T4 completion mapping

| T4 deliverable | Evidence | Status |
|---|---|---|
| Manager adjustments and full reversals through the existing movement transaction | `apps/api/src/movements/movement.service.ts`, `apps/api/test/t4.e2e-spec.ts` | Implemented; 10/10 T4 E2E tests passed |
| Stock query API with warehouse/SKU/low-stock filters and pagination | `apps/api/src/stock/`, `apps/api/test/t4.e2e-spec.ts` | Implemented; T4 E2E verified for all roles |
| Movement history API with signed line projections and date filters | `apps/api/src/movements/movement-query.service.ts`, `apps/api/test/t4.e2e-spec.ts` | Implemented; T4 E2E verified |
| Filtered all-rows CSV export with formula-injection protection | `apps/api/src/stock/stock.service.ts`, `apps/api/test/t4.e2e-spec.ts` | Implemented; T4 E2E verified |
| SQL movement-ledger reconciliation and discrepancy reporting | `apps/api/src/stock/stock.service.ts`, `apps/api/test/t4.e2e-spec.ts` | Implemented; T4 E2E verified |

## T6 completion mapping

| T6 deliverable | Evidence | Status |
|---|---|---|
| Movement history with actor, timestamp, signed quantity, reference, filters and pagination | `apps/web/app/(protected)/history/page.tsx`, `apps/web/lib/api.ts` | Implemented; web role-control tests pass |
| Manager-only adjustment form and eligible-movement reversal confirmation | `apps/web/app/(protected)/movements/adjust/page.tsx`, `apps/web/components/adjustment-form.tsx` | Implemented; STAFF and VIEWER controls are hidden |
| Authenticated filtered stock CSV download | `apps/web/app/(protected)/stock/page.tsx`, `apps/web/lib/api.ts` | Implemented against the existing export API |
| Reconciliation view | `apps/web/app/(protected)/reconciliation/page.tsx`, `apps/web/lib/api.ts` | Implemented with the API's ledger total/current/match fields; separate opening and movement totals are not exposed by the existing API |

## Functional and technical requirements

| ID | Brief section | Requirement | Planned task | Planned code location | Planned test | Status |
|---|---|---|---|---|---|---|
| FR-01 | 1 | Provide a working, independently demonstrable inventory ledger prototype. | T1-T7 | `apps/api`, `apps/web`, `docs/` | Fresh setup smoke test and demo script | Planned |
| FR-02 | 1 | Support reliable receipt, issue and transfer stock counts across locations. | T3 | `apps/api/src/movements/` | Receive, issue and transfer integration tests | Implemented; T3 E2E verified (8/8 passed) |
| FR-03 | 1 | Prevent staff from creating negative inventory. | T3 | `movement.service.ts`, Prisma schema/migration | Insufficient-stock and concurrent-issue tests | Implemented; insufficient-stock and competing-issue tests verified in T3 E2E |
| FR-04 | 1 | Recover safely from an operation failure without partial state. | T3 | Movement transaction service | Mid-transfer failure rollback test | Implemented; transactional rollback verified in T3 E2E |
| FR-05 | 2.1 | Maintain products with unique SKU, name and unit. | T1-T2 | `prisma/schema.prisma`, `apps/api/src/catalogue/` | Product uniqueness and catalogue E2E tests | Implemented; automated verification complete (T2 suite: 6/6 passed) |
| FR-06 | 2.1 | Maintain two warehouse records for the demonstration. | T1-T2 | `apps/api/src/catalogue/`, seed | Seed/reset fixture test | Implemented; automated verification complete (T1 database: 4/4 passed; T2 suite: 6/6 passed) |
| FR-07 | 2.1 | Display current stock by product for each warehouse. | T4-T5 | `stock/`, web stock page | Stock query/UI test | API implemented and T4 E2E verified; web stock page remains T5 |
| FR-08 | 2.1 | Search stock by SKU. | T4-T5 | Stock query DTO/service and stock UI | SKU filter test | API SKU filter implemented and T4 E2E verified; UI remains T5 |
| FR-09 | 2.1 | Flag low stock using a documented threshold. | T4-T5 | Stock service/UI; `docs/decisions.md` | Quantity 5 and 6 boundary tests | API low-stock filter implemented and T4 E2E verified; UI remains T5 |
| FR-10 | 2.1 | Represent opening stock with seeded opening movements or documented starting balances. | T1 | Seed and migration | Seed reconciliation test | Implemented; seed and reconciliation verified (T1 database: 4/4 passed) |
| FR-11 | 2.2 | Provide separate receive and issue forms with warehouse, product, quantity, reference and reason. | T3, T5 | Movement DTOs/controllers and web forms | API validation and UI form tests | Planned |
| FR-12 | 2.2 | Validate positive whole quantities. | T3 | DTO validation | Zero, negative, fractional and nonnumeric quantity tests | Implemented; T3 validation E2E verified |
| FR-13 | 2.2 | Validate sufficient stock for issues. | T3 | Movement service | Insufficient issue test | Implemented; T3 insufficient-stock E2E verified |
| FR-14 | 2.2 | Calculate new balances on the server. | T3 | Movement service | Ignore client balance and assert persisted balance | Implemented; persisted balanceAfter and balances verified in T3 E2E |
| FR-15 | 2.2 | Write movement and balance in one transaction. | T3 | Prisma transaction in movement service | Commit and rollback integration tests | Implemented; commit and rollback behavior verified in T3 E2E |
| FR-16 | 2.2 | Failed movements change neither stock nor ledger. | T3 | Movement service | Failed issue and injected mid-operation failure tests | Implemented; failed issue and mid-transfer rollback verified in T3 E2E |
| FR-17 | 2.3 | Transfer only between distinct warehouses. | T3 | Transfer DTO/service | Same-source/destination rejection test | Implemented; same-warehouse rejection verified in T3 E2E |
| FR-18 | 2.3 | Transfer equal quantity out of source and into destination atomically. | T3 | Transfer transaction | Transfer conservation and rollback tests | Implemented; two-line conservation and rollback verified in T3 E2E |
| FR-19 | 2.3 | Allow managers to create reasoned adjustments. | T4 | Adjustment DTO/service and role guard | Manager success; staff/viewer rejection tests | Implemented; adjustment authorization, validation, atomicity and actor tests passed in T4 E2E |
| FR-20 | 2.3 | Allow compensating reversals without editing historical entries. | T4 | Adjustment/reversal service | Reversal creates new movement test | Implemented; issue, receive and transfer reversals plus duplicate/rollback tests passed in T4 E2E |
| FR-21 | 2.3 | Use stable request IDs to make duplicate clicks/retries safe. | T3 | Idempotency guard/repository logic; web mutation client | Same request twice returns original result | API implementation complete; duplicate/replay and changed-payload verification complete in T3 E2E; web retry client remains T6 |
| FR-22 | 2.4 | Show movement actor, timestamp, action, signed quantity and reference. | T4, T6 | Movement query/API and history page | Movement projection test and history UI role test | Implemented; API projection and web history view complete |
| FR-23 | 2.4 | Filter movements by product, warehouse and date. | T4, T6 | Movement query DTO/service/UI | Combined filter and pagination tests | Implemented; API filters and paginated responsive history UI complete |
| FR-24 | 2.4 | Export displayed balances. | T4, T6 | CSV service/controller and export UI | Filtered CSV response test and authenticated download UI | Implemented; API export and stock-filtered CSV download complete |
| FR-25 | 2.4 | Reconcile opening balance plus signed movements to current balance. | T4, T6 | Reconciliation query/service and reconciliation UI | SQL aggregation reconciliation test and reconciliation UI | Partially implemented; responsive UI shows the API ledger total, current balance and match status. The existing API does not expose separate opening and movement totals, so the UI does not fabricate them |
| FR-26 | 2.4 | Demonstrate competing issues where only one can succeed and the rejected request has no ledger effect. | T3, T7 | Concurrency test suite and demo instructions | Two independent concurrent requests | Planned |
| IMP-01 | 3.01 | Implement products/SKUs, warehouses and opening stock via ledger movements; use integer quantities and unique SKUs. | T1-T2 | Prisma schema, seed, `apps/api/src/catalogue/` | Schema, seed and catalogue E2E tests | Implemented; automated verification complete (T1 database 4/4 and T2 E2E 6/6 passed) |
| IMP-02 | 3.02 | Implement receive, issue and transfer with reasons, references and authenticated actors. | T2-T3 | Auth and movement modules | Authenticated mutation integration tests | Implemented; T3 movement E2E verified (8/8 passed) |
| IMP-03 | 3.03 | Use an append-only ledger, atomic balance updates, negative-stock prevention and duplicate prevention. | T3-T4 | Movement service, DB trigger, idempotency repository | Append-only, rollback, duplicate and race tests | Implemented through T4; adjustment/reversal rollback and idempotency tests pass, with existing T1-T3 protections preserved |
| IMP-04 | 3.04 | Provide current stock and low-stock views by location with filters, pagination and CSV export. | T4-T6 | Stock/movement query modules and web views | API pagination/filter/export tests and UI smoke tests | Implemented; API verified and web stock/history/export views complete |
| IMP-05 | 3.05 | Implement manager-only adjustment as a new compensating movement. | T4 | Adjustment service/role guard | Role and ledger-history tests | Implemented; manager-only adjustment/reversal and immutable-history tests passed in T4 E2E |
| RULE-01 | 4 | Model Product, Warehouse, StockBalance, Movement and MovementLine with SKU, quantity, locations, reason, reference, request ID, actor and timestamps. | T1 | Prisma schema/migrations | Migration schema test | Implemented; schema exercised by verified T1 database tests (4/4 passed) |
| RULE-02 | 4 | Staff receives/issues/transfers; managers adjust with reason; read-only users view/export. | T2-T6 | `apps/api/src/auth/` guards and route/UI permissions | API and UI role matrix tests | Implemented; API permissions and UI manager-only controls complete |
| RULE-03 | 4 | No actor may edit a committed ledger entry. | T3-T4 | No mutation routes plus DB trigger | Direct DB and HTTP update/delete rejection tests | Implemented; append-only DB trigger verified by T1 database tests (HTTP acceptance remains pending with movement APIs) |
| RULE-04 | 4 | Expose the six specified endpoints. | T2-T4 | Controllers in auth/catalogue/movements/stock | Supertest route contract tests | Planned |
| RULE-05 | 4 | Standard quantities are positive integers; adjustment direction is explicit. | T3-T4 | DTO validation | Validation matrix tests | T3 standard-quantity validation implemented and verified; adjustment direction remains T4 |
| RULE-06 | 4 | One transaction updates both transfer sides and balance never goes below zero. | T3 | Transfer/stock transaction service | Transfer rollback and check-constraint tests | Implemented; transfer transaction and nonnegative behavior verified in T3 E2E |
| RULE-07 | 4 | Stable request IDs return the original result for the same payload and reject changed-payload reuse. | T3 | Idempotency persistence/service | Duplicate and 409 changed-payload tests | Implemented; duplicate replay and changed-payload 409 verified in T3 E2E |
| RULE-08 | 4 | Store immutable `balanceAfter` on every movement line as the resulting balance immediately after that movement; duplicate replay returns the stored result, not current stock. | T3-T4 | Prisma schema/migration, movement service and response mapper | Historical snapshot and duplicate-replay tests | Implemented; adjustment/reversal snapshots and replay behavior verified in T4 E2E |
| RULE-09 | 4 | Use signed quantity as the only movement direction: positive increases stock and negative decreases stock. | T1, T3 | Prisma schema/migration and movement service | Signed-line validation and transfer-direction tests | Implemented; receive/issue/transfer signed-line behavior verified in T3 E2E |
| RULE-10 | 4 | Make `Movement.reversalOfId` unique and self-referencing; only REVERSAL movements may populate it; prevent duplicate reversal attempts. | T4 | Prisma schema/migration and adjustment service | Full duplicate-reversal and role tests | Implemented; eligible full reversals, unique reversal relationship and duplicate rejection verified in T4 E2E |
| RULE-11 | 4 | Initialize a zero StockBalance row for every product/warehouse pair and maintain rows when products or warehouses are created, so zero stock appears in low-stock queries. | T1-T2, T4 | `apps/api/src/catalogue/catalogue.service.ts`, seed and stock query | Cartesian initialization and zero-stock catalogue E2E test | Stock-query and low-stock behavior implemented and T4 E2E verified; warehouse-creation maintenance remains outside T4 |
| RULE-12 | 4 | Derive transfer source/destination from signed movement lines and expose both locations clearly in API responses. | T3-T4 | Transfer response mapper and movement query | Transfer response projection test | Implemented; transfer signed source/destination projections verified in T4 E2E |
| RULE-13 | 4 | Compute deterministic payload hashes from action, authenticated actor ID and canonical request payload; same ID/hash replays the original stored result, different hash returns 409. | T3 | Idempotency service | Same request replay and changed payload tests | Implemented for T3 business payloads; SHA-256 replay/conflict behavior verified in T3 E2E |
| RULE-14 | 4 | Implement nonnegative CHECK constraints, append-only triggers and unsupported cross-column invariants using custom SQL in Prisma migrations. | T1, T7 | Prisma migration SQL and migration review | Migration/trigger/check integration tests | Implemented; nonnegative and append-only protections verified by T1 database tests (4/4 passed); final migration review remains pending |

## Test data, acceptance and demonstration

| ID | Brief section | Requirement | Planned task | Planned code location | Planned test | Status |
|---|---|---|---|---|---|---|
| TEST-01 | 5 | Seed two warehouses, five SKUs, and one SKU with opening stock 10 at A and 3 at B. | T1 | `apps/api/prisma/seed.ts`, fixtures | Seed verification test | Implemented and verified (T1 database tests: 4/4 passed) |
| TEST-02 | 5 | Demonstration sequence: transfer 4, issue 2, then two competing issues of 3 at A. | T3, T7 | Integration fixtures and demo guide | End-to-end scenario test | Implemented and verified in T3 E2E; formal demonstration evidence remains T7 |
| TEST-03 | 5 | Provide reset instructions and deterministic failure fixtures. | T1, T7 | README/setup docs and test fixtures | Reset/reseed smoke test | Planned |
| AC-01 | 6.01 | Transfer decreases source and increases destination equally, or changes neither. | T3 | Transfer integration test | Assert response and both balances/ledger rows | Implemented and verified in T3 E2E; formal acceptance evidence remains T7 |
| AC-02 | 6.02 | Concurrent issues exceeding available stock cannot both succeed. | T3 | PostgreSQL concurrency suite | Two independent sessions and final DB state | Implemented and verified in T3 E2E; formal acceptance evidence remains T7 |
| AC-03 | 6.03 | Repeated movement ID returns original result without double-counting. | T3 | Idempotency integration test | Same request ID twice | Implemented and verified in T3 E2E; formal acceptance evidence remains T7 |
| AC-04 | 6.04 | CSV balances reconcile to movement history and unauthorized adjustment is refused. | T4, T7 | Export/reconciliation and auth tests | Compare CSV totals; test non-manager adjustment | API behavior implemented and T4 E2E verified; formal T7 acceptance evidence remains |
| DEMO-01 | 7 | Demonstrate transfer conservation and ledger reconciliation. | T7 | Demo checklist and evidence | Manual/automated evidence record | Planned |
| DEMO-02 | 7 | Demonstrate failed issue leaves no movement. | T3, T7 | Integration test and demo | Before/after stock and ledger assertions | API behavior implemented and T3 E2E verified; demonstration evidence remains T7 |
| DEMO-03 | 7 | Demonstrate retry does not duplicate. | T3, T7 | Idempotency test and UI retry path | Original result and one ledger effect | API idempotency implemented and T3 E2E verified; UI retry path and demonstration evidence remain T6-T7 |
| DEMO-04 | 7 | Demonstrate unauthorized manager adjustment and export totals. | T4, T7 | Role/export tests and demo | API/UI authorization plus CSV assertion | API authorization/export implemented and T4 E2E verified; UI/demo evidence remains T7 |
| DEMO-05 | 7 | Mutation tests assert response and persisted state before/after. | T3-T4 | Supertest integration suite | Response/database paired assertions | T3 and T4 API mutation coverage implemented and verified; formal demo evidence remains T7 |
| DEMO-06 | 7 | Concurrency tests use two independent requests/sessions and assert no partial rejected change. | T3 | PostgreSQL test suite | Race-condition integration test | Implemented and verified in T3 E2E; formal demo evidence remains T7 |
| EVID-01 | 8 | Record test ID, preconditions, input, expected/actual result and pass/fail for each acceptance criterion. | T7 | `docs/test-evidence.md` (planned) | Evidence review checklist | Planned |
| EVID-02 | 8 | Include automated test commands and explain manual-only checks. | T7 | README and evidence docs | Documentation review | Planned |
| EVID-03 | 8 | Report failed or unfinished tests. | T7 | Evidence/status docs | Final review checklist | Planned |

## Submission, boundaries and evaluation

| ID | Brief section | Requirement | Planned task | Planned code location | Planned test | Status |
|---|---|---|---|---|---|---|
| SUB-01 | 9 | Use React/Next.js or equivalent frontend and Node/NestJS or equivalent backend; justify alternatives. | T1, T7 | `apps/web`, `apps/api`, README | Build and setup smoke tests | Planned |
| SUB-02 | 9 | Use PostgreSQL/MySQL or justify an alternative. | T1, T7 | Prisma datasource and README | Database migration test | Planned |
| SUB-03 | 9 | Use fictional data, own repository, local runnable setup, and prioritize core workflow. | T1, T7 | Seed, README, demo | Fresh local setup test | Planned |
| SUB-04 | 10 | Submit repository setup instructions, dependency versions, sample credentials, seed/fixtures, assumptions, limitations and test instructions. | T7 | README and `docs/` | Documentation completeness review | Planned |
| SUB-05 | 10 | Provide a 3-5 minute recording of the main workflow and one failure scenario. | T7 | Submission artifact/instructions | Manual recording review | Planned |
| SUB-06 | 10 | Provide reconciliation example, transaction strategy, ER diagram and race-condition test. | T7 | `docs/data-model.md`, `docs/architecture.md`, evidence | Documentation/evidence review | Planned |
| SUB-07 | 10 | Provide ER diagram, permission matrix, API examples, migrations/seed commands and requirement-to-test mapping. | T1, T7 | `docs/*.md`, README | Documentation review | Planned |
| REVIEW-01 | 12 | Be ready to explain design choices, demonstrate fresh setup and make a small interview change. | T7 | README/demo notes | Fresh setup and change rehearsal | Planned |
| REVIEW-02 | 12 | Disclose AI/tool assistance and verify generated code. | T7 | README/submission notes | Disclosure checklist | Planned |
| REVIEW-03 | 12 | Do not commit secrets. | T1, T7 | `.env.example`, `.gitignore`, README | Secret scan/review | Planned |
| REVIEW-04 | 12 | Document incomplete items rather than hiding them. | T7 | Status/evidence docs | Final status review | Planned |

## Contradictions and ambiguities

- The task says the brief is the source of truth, while `AGENTS.md` adds implementation rules not stated in the brief, including JWT, hashed passwords, a request-ID error format, lock ordering, SHA-256 canonical payload hashing, DB triggers, formula-injection-safe CSV, and responsive breakpoints. These are treated as project constraints and are called out in `docs/decisions.md`.
- The brief says managers may make a “compensating reversal” but does not define whether reversal has a separate endpoint or is represented by `POST /movements/adjust`; this design uses the adjustment endpoint with explicit direction and an optional source movement reference.
- The brief requires “read-only users” but names no role; this design names that role `VIEWER` to align with `AGENTS.md`.
- The brief specifies a low-stock flag but no threshold; the project instruction supplies `quantity <= 5`.
- The brief requires a stable request ID but does not define its transport or format; this design uses a required `requestId` in each mutation body and persists a canonical-payload hash.
- The brief does not define authentication endpoints, user provisioning, pagination parameters, date format, CSV schema, error schema, or whether an issue/transfer reference must be unique; these are design assumptions documented in `docs/decisions.md` and `docs/api.md`.
- The brief says opening stock may be a seeded movement or documented starting balance; this design chooses seeded opening movements so reconciliation is ledger-complete.
- The brief says the receiver/issuer form includes a warehouse, while transfer needs source and destination; the design uses one warehouse for receive/issue and two distinct warehouses for transfer.
- The supplied text contains encoding artifacts in the copied bullet/dash characters; the meaning is still unambiguous.
