# AGENTS.md: Inventory and Stock Movement Ledger (SE-05)

## Project
Stack: Next.js + Tailwind, NestJS, Prisma, PostgreSQL, Jest + Supertest. TypeScript strict. Monorepo: `apps/api`, `apps/web`, `docs/`.

## Scope
- Implement only what the brief and the current task ask. No extra features, speculative abstractions, dead code or unused dependencies.
- Every requirement has an ID in `docs/requirements.md`, mapped to code and a test. A task is done only when its rows are filled and its tests pass.
- Never claim a test passed unless you ran it. Report failed or unfinished work.

## Architecture
- Modules: auth, products, warehouses, movements, stock.
- Controllers handle HTTP only; services hold business rules; Prisma calls stay out of controllers.
- All stock changes go through one movement service. No second write path.
- Validate every input with DTOs. One consistent error format with a request ID.

## Data integrity
- Movement, lines and balances are written in one DB transaction.
- Decrease stock with a conditional atomic update; DB `CHECK (quantity >= 0)`.
- The ledger is append-only: no update/delete routes, and a DB trigger blocks both.
- `requestId` is unique. Same payload returns the original result; changed payload returns 409.
- Quantities are integers. Standard actions require positive values; adjustments state a direction.
- Foreign keys, unique constraints and UTC timestamps everywhere relevant.

## Data structures and algorithms (only where they solve a real problem)
- Sort balance rows by (warehouseId, productId) before locking, to prevent deadlocks.
- SHA-256 of a canonical payload for idempotency checks.
- Composite B-tree indexes for stock and movement filters; paginate all lists.
- Reconcile with SQL aggregation, not per-row queries.
- Note the reason and complexity in `docs/decisions.md`.

## Security
- Hashed passwords, JWT, role guards enforced in the API.
- STAFF: receive, issue, transfer. MANAGER: staff actions (documented assumption) plus adjust/reversal. VIEWER: read and export.
- Secrets only in `.env`; commit `.env.example`.
- Escape CSV text fields against formula injection.

## UI
- Responsive at 360px, 768px and 1280px. Show loading, empty, error and success states.
- Reuse the same request ID when retrying a submission.

## Testing
- Use a separate real PostgreSQL test database for transaction and concurrency tests.
- Cover: success, insufficient stock, invalid quantity, same source and destination, duplicate request, changed payload, wrong role, mid-transfer failure, competing issues.
- Assert both the API response and the database state.

## Before finishing a task
Run lint, type check, tests and build. Summarise changed files, decisions, and anything not done.
