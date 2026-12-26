# Inventory and Stock Movement Ledger

SE-05 inventory ledger prototype built with Next.js, NestJS, Prisma and PostgreSQL.

## Stack and Pinned Versions

- Node.js `>=20.0.0`
- PostgreSQL (a separate database is required for integration tests)
- Next.js `15.5.0`
- React `19.1.0`
- TypeScript `5.9.2`
- NestJS `11.1.6`
- Prisma `6.19.0`
- Jest `30.1.3`
- Tailwind CSS `3.4.17`
- ESLint `9.35.0`

The exact dependency tree is pinned in `package-lock.json`.

## Setup

1. Install Node.js 20 or newer and PostgreSQL.
2. Create two local databases:
   - `inventory_ledger`
   - `inventory_ledger_test`
3. Copy `.env.example` to `.env`.
4. Configure the database connection strings and JWT secret. The JWT secret must be at least 32 characters.
5. Install dependencies and generate the Prisma client:

```powershell
npm install
npm run db:generate
```

The root `.env` contains API configuration and `NEXT_PUBLIC_API_BASE_URL` for the web client.

`WEB_ORIGIN` must match the exact browser origin. CORS is not configured with a wildcard.

## Migrate and Reset

Apply pending migrations:

```powershell
npm run db:migrate
```

Reset the local database and seed demo data:

```powershell
npm run db:reset
```

**Warning:** `db:reset` is destructive. It is restricted to `NODE_ENV=local` and targets only the local `inventory_ledger` database. Existing data in that database will be removed.

The seed creates:

- Two warehouses: `A` and `B`
- Five products: `SKU-001` through `SKU-005`
- Three demo users
- Opening stock of 10 for `SKU-001` at Warehouse A
- Opening stock of 3 for `SKU-001` at Warehouse B

## Run the Application

Start the API and web application in separate terminals.

### API

```powershell
npm --workspace apps/api run start
```

The API runs at:

`http://localhost:3000`

### Web Application

```powershell
npm --workspace apps/web run dev -- --port 3001
```

Open:

`http://localhost:3001`

The web client uses `http://localhost:3000` as the default API URL.

## Demo Credentials

All demo accounts use the same local development password.

| Role | Email | Password |
|---|---|---|
| STAFF | `staff@example.test` | `DemoPassword123!` |
| MANAGER | `manager@example.test` | `DemoPassword123!` |
| VIEWER | `viewer@example.test` | `DemoPassword123!` |

These credentials are for local demonstration only.

## Real API Example

The following PowerShell example:

1. Logs in using the seeded STAFF account.
2. Retrieves the actual product UUID for `SKU-001`.
3. Retrieves Warehouse A using its warehouse code.
4. Submits a receive request with a newly generated request ID.

```powershell
$login = Invoke-RestMethod `
  -Uri "http://localhost:3000/auth/login" `
  -Method Post `
  -ContentType "application/json" `
  -Body (@{
    email = 'staff@example.test'
    password = 'DemoPassword123!'
  } | ConvertTo-Json)

$headers = @{
  Authorization = "Bearer $($login.accessToken)"
}

$product = (Invoke-RestMethod `
  'http://localhost:3000/products?sku=SKU-001&page=1&pageSize=1' `
  -Headers $headers).items[0]

$warehouse = (Invoke-RestMethod `
  'http://localhost:3000/warehouses?page=1&pageSize=100' `
  -Headers $headers).items |
  Where-Object { $_.code -eq 'A' } |
  Select-Object -First 1

$body = @{
  requestId = [guid]::NewGuid().ToString()
  productId = $product.id
  warehouseId = $warehouse.id
  quantity = 1
  reference = 'README-RECEIVE'
  reason = 'Executable documentation example'
} | ConvertTo-Json

Invoke-RestMethod `
  'http://localhost:3000/movements/receive' `
  -Method Post `
  -Headers $headers `
  -ContentType "application/json" `
  -Body $body
```

More request and response examples are available in:

- [API Documentation](docs/api.md)
- [Permission Matrix](docs/permissions.md)
- [ER Diagram](docs/data-model.md)
- [Architecture](docs/architecture.md)

## Tests, Lint, Type Checks and Builds

### Web Checks

```powershell
npm run web:lint
npm run web:typecheck
npm run web:test
npm run web:build
```

### API Checks

```powershell
npm run api:lint
npm run api:typecheck
npm run api:test
npm run api:build
```

### API E2E Test Database

API E2E tests require:

- `NODE_ENV=test`
- A separate `TEST_DATABASE_URL`
- A test database named `inventory_ledger_test`
- Applied database migrations

PowerShell configuration:

```powershell
$env:NODE_ENV = 'test'

$env:TEST_DATABASE_URL = 'postgresql://postgres:<password>@localhost:5432/inventory_ledger_test'

$env:DATABASE_URL = $env:TEST_DATABASE_URL

npm run db:migrate
npm run api:test
```

Replace `<password>` with the PostgreSQL password configured on your machine.

The test suite resets and reseeds the test database between cases.

**Never point the test database configuration at your development database.**

## Race Demonstration

Run:

```powershell
npm run demo:race
```

This demonstration resets and reseeds the local database, then performs:

1. Transfer 4 units from Warehouse A to Warehouse B.
2. Issue 2 units from Warehouse A.
3. Submit two concurrent issue requests for 3 units each against Warehouse A.

Expected result:

- Exactly one competing issue succeeds.
- The other request returns `409 INSUFFICIENT_STOCK`.
- Warehouse A finishes with quantity 1.
- Warehouse B finishes with quantity 7.

The script requires the local API database and builds the API before running the demonstration.

**Warning:** This demonstration resets the local `inventory_ledger` database.

## Reconciliation Example

For the seeded `SKU-001`, the expected demonstration sequence is:

```text
Warehouse A:
10 opening - 4 transfer - 2 issue - 3 successful competing issue = 1

Warehouse B:
3 opening + 4 transfer = 7
```

The API reconciliation query compares the sum of signed ledger lines with each current `StockBalance`.

The current API returns:

- Combined ledger total
- Current stock quantity
- Difference
- Reconciliation status

It does not return separate opening-stock and subsequent-movement subtotals.

The race demonstration and reconciliation endpoint were verified against PostgreSQL.

## Assumptions and Known Limitations

- `MANAGER` inherits STAFF receive, issue and transfer permissions.
- Reversals are full compensating movements only. Partial reversals are not supported.
- The API exposes aggregate reconciliation totals rather than separate opening and subsequent movement totals.
- Movement history is projected from immutable movement lines. Transfers appear as one negative source row and one positive destination row.
- JWT sessions use browser `sessionStorage`. Closing the tab ends the session. This storage approach is not an XSS defense.
- The web Jest suite covers request-ID/access policy and pagination helpers.
- Browser-level visual and interaction tests are documented as manual checks.
- API integration and concurrency tests require PostgreSQL.
- Current verification results are recorded in `docs/test-evidence.md`.

## AI Assistance

Codex and Claude were used as development assistants.

Generated code and documentation were reviewed against the assignment brief, API contracts, tests and local verification results.

No secrets or customer data were used.

## Documentation and Evidence

| Document | Description |
|---|---|
| [Requirements](docs/requirements.md) | Requirement-to-code and test mapping |
| [Test Evidence](docs/test-evidence.md) | Acceptance evidence, verification commands and limitations |
| [Architecture](docs/architecture.md) | System architecture and implementation design |
| [API Documentation](docs/api.md) | API endpoints, request and response details |
| [Permission Matrix](docs/permissions.md) | Role-based access permissions |
| [Data Model](docs/data-model.md) | Database entities and ER diagram |
| [Decisions](docs/decisions.md) | Architecture and business decisions |
