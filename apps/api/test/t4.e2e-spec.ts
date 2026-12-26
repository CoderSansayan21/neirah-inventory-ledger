import { PrismaClient } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { assertSafeDatabaseUrl } from '../src/config/env';

jest.setTimeout(90000);

if (process.env.NODE_ENV !== 'test') throw new Error('Refusing T4 E2E tests: NODE_ENV must be test.');
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('TEST_DATABASE_URL is required for T4 E2E tests.');
assertSafeDatabaseUrl(testDatabaseUrl, 'inventory_ledger_test', 'TEST_DATABASE_URL');
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET of at least 32 characters is required for T4 E2E tests.');
process.env.DATABASE_URL = testDatabaseUrl;

interface HttpResult { status: number; body: Record<string, unknown>; }

describe('T4 adjustments, reversals, stock, history, CSV and reconciliation', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let baseUrl: string;
  let staffToken: string;
  let managerToken: string;
  let viewerToken: string;

  async function request(path: string, options: RequestInit = {}): Promise<HttpResult> {
    const response = await fetch(`${baseUrl}${path}`, options);
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  }

  async function rawRequest(path: string, options: RequestInit = {}): Promise<{ status: number; text: string; contentType: string | null }> {
    const response = await fetch(`${baseUrl}${path}`, options);
    return { status: response.status, text: await response.text(), contentType: response.headers.get('content-type') };
  }

  function auth(token: string): RequestInit {
    return { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } };
  }

  async function login(email: string): Promise<string> {
    const result = await request('/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: 'DemoPassword123!' }),
    });
    expect(result.status).toBe(201);
    return result.body.accessToken as string;
  }

  async function resetDatabase(): Promise<void> {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "movement_lines", "movements", "stock_balances", "products", "warehouses", "users" CASCADE');
    const { seedDatabase } = await import('../prisma/seed');
    await seedDatabase(prisma);
  }

  async function fixture() {
    const product = await prisma.product.findUniqueOrThrow({ where: { sku: 'SKU-001' } });
    const warehouses = await prisma.warehouse.findMany({ orderBy: { code: 'asc' } });
    return { productId: product.id, warehouseA: warehouses[0].id, warehouseB: warehouses[1].id };
  }

  function adjustmentBody(f: { productId: string; warehouseA: string }, direction: 'INCREASE' | 'DECREASE', quantity = 1) {
    return {
      requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity,
      direction, reference: 'T4-ADJUST', reason: 'T4 test adjustment',
    };
  }

  function reversalBody(f: { productId: string; warehouseA: string }, movementId: string, quantity: number) {
    const body = { ...adjustmentBody(f, 'INCREASE', quantity), reversalOfMovementId: movementId };
    delete (body as { warehouseId?: string }).warehouseId;
    delete (body as { direction?: string }).direction;
    return body;
  }

  beforeAll(async () => {
    process.env.JWT_EXPIRES_IN ??= '1h';
    prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl } } });
    await resetDatabase();
    const { Test } = await import('@nestjs/testing');
    const { AppModule } = await import('../src/app.module');
    app = await Test.createTestingModule({ imports: [AppModule] }).compile().then((module) => module.createNestApplication());
    await app.init();
    await app.listen(0);
    baseUrl = await app.getUrl();
  });

  beforeEach(async () => {
    await resetDatabase();
    staffToken = await login('staff@example.test');
    managerToken = await login('manager@example.test');
    viewerToken = await login('viewer@example.test');
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('enforces adjustment authorization and leaves unauthorized state unchanged', async () => {
    const f = await fixture();
    const body = adjustmentBody(f, 'INCREASE', 2);
    const before = await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } });
    for (const token of [staffToken, viewerToken]) {
      const result = await request('/movements/adjust', { ...auth(token), method: 'POST', body: JSON.stringify(body) });
      expect(result.status).toBe(403);
    }
    expect(await prisma.movement.count({ where: { requestId: body.requestId } })).toBe(0);
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } })).quantity).toBe(before.quantity);
  });

  it('allows manager increases and decreases with JWT actor attribution', async () => {
    const f = await fixture();
    const increase = adjustmentBody(f, 'INCREASE', 4);
    const increased = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(increase) });
    expect(increased.status).toBe(201);
    expect(increased.body.action).toBe('ADJUST');
    expect((increased.body.lines as Array<Record<string, unknown>>)[0].signedQuantity).toBe(4);
    const decrease = adjustmentBody(f, 'DECREASE', 2);
    const decreased = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(decrease) });
    expect(decreased.status).toBe(201);
    expect((decreased.body.lines as Array<Record<string, unknown>>)[0].signedQuantity).toBe(-2);
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } })).quantity).toBe(12);
    const movement = await prisma.movement.findUniqueOrThrow({ where: { requestId: increase.requestId } });
    expect(movement.actorId).toBe((await prisma.user.findUniqueOrThrow({ where: { email: 'manager@example.test' } })).id);
  });

  it('validates adjustment fields, IDs and nonnegative stock', async () => {
    const f = await fixture();
    const base = adjustmentBody(f, 'INCREASE');
    for (const invalid of [
      { ...base, reason: '' },
      (() => { const copy = { ...base }; delete (copy as { direction?: string }).direction; return copy; })(),
      { ...base, quantity: 0 }, { ...base, quantity: -1 }, { ...base, quantity: 1.5 },
      { ...base, productId: randomUUID() }, { ...base, warehouseId: randomUUID() },
    ]) {
      const result = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(invalid) });
      expect([400, 404]).toContain(result.status);
    }
    const negative = adjustmentBody(f, 'DECREASE', 11);
    const beforeCount = await prisma.movement.count();
    const result = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(negative) });
    expect(result.status).toBe(409);
    expect(result.body.code).toBe('INSUFFICIENT_STOCK');
    expect(await prisma.movement.count()).toBe(beforeCount);
  });

  it('rejects missing normal-adjustment direction or warehouseId with unchanged state', async () => {
    const f = await fixture();
    const beforeBalance = await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } });
    const beforeMovements = await prisma.movement.count();
    const missingDirection = adjustmentBody(f, 'INCREASE');
    delete (missingDirection as { direction?: string }).direction;
    const missingWarehouse = adjustmentBody(f, 'INCREASE');
    delete (missingWarehouse as { warehouseId?: string }).warehouseId;
    for (const body of [missingDirection, missingWarehouse]) {
      const result = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(body) });
      expect(result.status).toBe(400);
    }
    expect(await prisma.movement.count()).toBe(beforeMovements);
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } })).quantity).toBe(beforeBalance.quantity);
  });

  it('rejects reversal direction, warehouse and quantity mismatches without changing state', async () => {
    const f = await fixture();
    const issue = await request('/movements/issue', { ...auth(staffToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: 2, reference: 'T4-REV-VALIDATION', reason: 'Issue for validation' }) });
    const target = issue.body.movementId as string;
    const validBase = { ...adjustmentBody(f, 'INCREASE', 2), reversalOfMovementId: target };
    const withWarehouse = { ...validBase };
    delete (withWarehouse as { direction?: string }).direction;
    const withDirection = { ...validBase };
    delete (withDirection as { warehouseId?: string }).warehouseId;
    const wrongQuantity = { ...validBase, quantity: 1 };
    for (const body of [withWarehouse, withDirection, wrongQuantity]) {
      const result = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify({ ...body, requestId: randomUUID() }) });
      expect(result.status).toBe(400);
    }
    expect(await prisma.movement.count({ where: { action: 'REVERSAL' } })).toBe(0);
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } })).quantity).toBe(8);

    const validReversal = { ...validBase };
    delete (validReversal as { warehouseId?: string }).warehouseId;
    delete (validReversal as { direction?: string }).direction;
    const valid = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(validReversal) });
    expect(valid.status).toBe(201);
    const replayWithReversalField = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify({ ...validReversal, warehouseId: f.warehouseA }) });
    expect(replayWithReversalField.status).toBe(409);
    expect(replayWithReversalField.body.code).toBe('REQUEST_ID_REUSED');
    expect(await prisma.movement.count({ where: { action: 'REVERSAL' } })).toBe(1);
  });

  it('rejects quantities above the PostgreSQL integer limit for every movement endpoint', async () => {
    const f = await fixture();
    const tooLarge = 2_147_483_648;
    const beforeMovements = await prisma.movement.count();
    const beforeBalances = await prisma.stockBalance.findMany({ where: { productId: f.productId }, orderBy: { warehouseId: 'asc' } });
    const requests: Array<[string, Record<string, unknown>]> = [
      ['/movements/receive', { requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: tooLarge, reference: 'T4-OVERFLOW-RECEIVE', reason: 'Invalid quantity' }],
      ['/movements/issue', { requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: tooLarge, reference: 'T4-OVERFLOW-ISSUE', reason: 'Invalid quantity' }],
      ['/movements/transfer', { requestId: randomUUID(), productId: f.productId, sourceWarehouseId: f.warehouseA, destinationWarehouseId: f.warehouseB, quantity: tooLarge, reference: 'T4-OVERFLOW-TRANSFER', reason: 'Invalid quantity' }],
      ['/movements/adjust', { requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: tooLarge, direction: 'INCREASE', reference: 'T4-OVERFLOW-ADJUST', reason: 'Invalid quantity' }],
    ];
    for (const [path, body] of requests) {
      const result = await request(path, { ...auth(managerToken), method: 'POST', body: JSON.stringify(body) });
      expect(result.status).toBe(400);
    }
    expect(await prisma.movement.count()).toBe(beforeMovements);
    expect(await prisma.stockBalance.findMany({ where: { productId: f.productId }, orderBy: { warehouseId: 'asc' } })).toEqual(beforeBalances);
  });

  it('rejects an increase that would overflow the PostgreSQL integer balance', async () => {
    const f = await fixture();
    await prisma.stockBalance.update({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } }, data: { quantity: 2_147_483_647 } });
    const beforeMovements = await prisma.movement.count();
    const result = await request('/movements/receive', { ...auth(staffToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: 1, reference: 'T4-BALANCE-OVERFLOW', reason: 'Should be rejected' }) });
    expect(result.status).toBe(400);
    expect(await prisma.movement.count()).toBe(beforeMovements);
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } })).quantity).toBe(2_147_483_647);
  });

  it('atomically rejects the concurrent positive increment that would overflow the balance', async () => {
    const f = await fixture();
    await prisma.stockBalance.update({
      where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } },
      data: { quantity: 2_147_483_646 },
    });
    const beforeMovements = await prisma.movement.count();
    const beforeMovementLines = await prisma.movementLine.count();
    const body = (reference: string) => ({
      requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: 1,
      reference, reason: 'Concurrent integer-boundary receive',
    });

    const results = await Promise.all([
      request('/movements/receive', { ...auth(staffToken), method: 'POST', body: JSON.stringify(body('T4-CONCURRENT-OVERFLOW-A')) }),
      request('/movements/receive', { ...auth(staffToken), method: 'POST', body: JSON.stringify(body('T4-CONCURRENT-OVERFLOW-B')) }),
    ]);

    expect(results.filter((result) => result.status === 201)).toHaveLength(1);
    expect(results.filter((result) => result.status === 400)).toHaveLength(1);
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } })).quantity).toBe(2_147_483_647);
    expect(await prisma.movement.count()).toBe(beforeMovements + 1);
    expect(await prisma.movementLine.count()).toBe(beforeMovementLines + 1);
  });

  it('reverses issue and receive movements once without editing originals', async () => {
    const f = await fixture();
    const issueBody = { requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: 2, reference: 'T4-ISSUE', reason: 'Issue before reversal' };
    const issue = await request('/movements/issue', { ...auth(staffToken), method: 'POST', body: JSON.stringify(issueBody) });
    const original = await prisma.movement.findUniqueOrThrow({ where: { id: issue.body.movementId as string }, include: { lines: true } });
    const originalLine = original.lines[0];
    const reverseBody = { ...reversalBody(f, original.id, 2), reference: 'T4-REVERSE-ISSUE', reason: 'Restore issued stock' };
    const reversed = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(reverseBody) });
    expect(reversed.status).toBe(201);
    expect(reversed.body.action).toBe('REVERSAL');
    expect((reversed.body.lines as Array<Record<string, unknown>>)[0].signedQuantity).toBe(2);
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } })).quantity).toBe(10);
    const unchanged = await prisma.movementLine.findUniqueOrThrow({ where: { id: originalLine.id } });
    expect(unchanged.signedQuantity).toBe(originalLine.signedQuantity);
    expect(await prisma.movement.findUniqueOrThrow({ where: { id: original.id } })).toMatchObject({ action: 'ISSUE', reversalOfId: null });
    expect((await prisma.movement.findUniqueOrThrow({ where: { id: reversed.body.movementId as string } })).reversalOfId).toBe(original.id);

    const duplicate = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify({ ...reverseBody, requestId: randomUUID() }) });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('DUPLICATE_REVERSAL');

    const receiveBody = { ...adjustmentBody(f, 'INCREASE', 3), reference: 'T4-RECEIVE-REVERSAL', reason: 'Receive before reversal' };
    const received = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(receiveBody) });
    const receivedReversal = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify({ ...reversalBody(f, received.body.movementId as string, 3), reference: 'T4-REVERSE-RECEIVE', reason: 'Undo received stock' }) });
    expect(receivedReversal.status).toBe(201);
    expect((receivedReversal.body.lines as Array<Record<string, unknown>>)[0].signedQuantity).toBe(-3);
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } })).quantity).toBe(10);
  });

  it('reverses a transfer and rolls back a reversal that would go negative', async () => {
    const f = await fixture();
    const transferBody = { requestId: randomUUID(), productId: f.productId, sourceWarehouseId: f.warehouseA, destinationWarehouseId: f.warehouseB, quantity: 4, reference: 'T4-TRANSFER', reason: 'Transfer before reversal' };
    const transfer = await request('/movements/transfer', { ...auth(staffToken), method: 'POST', body: JSON.stringify(transferBody) });
    const transferId = transfer.body.movementId as string;
    const reversal = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify({ ...reversalBody(f, transferId, 4), reference: 'T4-REVERSE-TRANSFER', reason: 'Restore transfer balances' }) });
    expect(reversal.status).toBe(201);
    const balances = await prisma.stockBalance.findMany({ where: { productId: f.productId }, orderBy: { warehouseId: 'asc' } });
    expect(balances.map((row) => row.quantity).sort((left, right) => left - right)).toEqual([3, 10]);

    await resetDatabase();
    staffToken = await login('staff@example.test'); managerToken = await login('manager@example.test'); viewerToken = await login('viewer@example.test');
    const second = await fixture();
    const receive = await request('/movements/receive', { ...auth(staffToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: second.productId, warehouseId: second.warehouseA, quantity: 5, reference: 'T4-RECEIVE', reason: 'Receive before failed reversal' }) });
    await request('/movements/issue', { ...auth(staffToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: second.productId, warehouseId: second.warehouseA, quantity: 13, reference: 'T4-CONSUME', reason: 'Consume received stock' }) });
    const before = await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: second.warehouseA, productId: second.productId } } });
    const failed = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify({ ...reversalBody(second, receive.body.movementId as string, 5), reference: 'T4-FAILED-REVERSAL', reason: 'Should fail' }) });
    expect(failed.status).toBe(409);
    expect(failed.body.code).toBe('INSUFFICIENT_STOCK');
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: second.warehouseA, productId: second.productId } } })).quantity).toBe(before.quantity);
    expect(await prisma.movement.count({ where: { action: 'REVERSAL' } })).toBe(0);
  });

  it('replays reversals idempotently', async () => {
    const f = await fixture();
    const issue = await request('/movements/issue', { ...auth(staffToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: 1, reference: 'T4-ISSUE', reason: 'Issue for replay' }) });
    const body = { ...reversalBody(f, issue.body.movementId as string, 1), reference: 'T4-REPLAY', reason: 'Replay reversal' };
    const first = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(body) });
    const second = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify(body) });
    expect(first.status).toBe(201); expect(second.status).toBe(201);
    expect(second.body.idempotentReplay).toBe(true);
    expect(await prisma.movement.count({ where: { action: 'REVERSAL' } })).toBe(1);
  });

  it('queries stock by warehouse, SKU and low-stock threshold with pagination for all roles', async () => {
    const responses = await Promise.all([staffToken, managerToken, viewerToken].map((token) => request('/stock?warehouse=A&sku=SKU-001&lowStock=false&page=1&pageSize=1', { headers: { authorization: `Bearer ${token}` } })));
    expect(responses.every((result) => result.status === 200)).toBe(true);
    expect(responses[0].body.total).toBe(1);
    expect(responses[0].body.pageSize).toBe(1);
    const low = await request('/stock?warehouse=A&lowStock=true&pageSize=100', { headers: { authorization: `Bearer ${staffToken}` } });
    expect(low.status).toBe(200);
    expect((low.body.items as Array<Record<string, unknown>>).every((item) => (item.quantity as number) <= 5)).toBe(true);
    const invalid = await request('/stock?pageSize=101', { headers: { authorization: `Bearer ${staffToken}` } });
    expect(invalid.status).toBe(400);
  });

  it('filters movement history by product, warehouse and date with signed effects', async () => {
    const f = await fixture();
    const receive = await request('/movements/receive', { ...auth(staffToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: 2, reference: 'H-RECEIVE', reason: 'History receive' }) });
    const issue = await request('/movements/issue', { ...auth(staffToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: 1, reference: 'H-ISSUE', reason: 'History issue' }) });
    const transfer = await request('/movements/transfer', { ...auth(staffToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: f.productId, sourceWarehouseId: f.warehouseA, destinationWarehouseId: f.warehouseB, quantity: 1, reference: 'H-TRANSFER', reason: 'History transfer' }) });
    expect([receive, issue, transfer].every((result) => result.status === 201)).toBe(true);
    const adjustment = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: 2, direction: 'INCREASE', reference: 'H-ADJUST', reason: 'History adjustment' }) });
    const adjustmentReversal = await request('/movements/adjust', { ...auth(managerToken), method: 'POST', body: JSON.stringify({ ...reversalBody(f, adjustment.body.movementId as string, 2), reference: 'H-REVERSAL', reason: 'History reversal' }) });
    expect(adjustment.status).toBe(201); expect(adjustmentReversal.status).toBe(201);
    const historyResults = await Promise.all([staffToken, managerToken, viewerToken].map((token) => request('/movements?product=SKU-001&warehouse=A&pageSize=100', { headers: { authorization: `Bearer ${token}` } })));
    expect(historyResults.every((result) => result.status === 200)).toBe(true);
    const history = historyResults[0];
    const items = history.body.items as Array<Record<string, unknown>>;
    expect(items.some((item) => item.action === 'RECEIVE' && item.signedQuantity === 2)).toBe(true);
    expect(items.some((item) => item.action === 'ISSUE' && item.signedQuantity === -1)).toBe(true);
    expect(items.some((item) => item.action === 'TRANSFER' && item.signedQuantity === -1)).toBe(true);
    expect(items.some((item) => item.action === 'ADJUST' && item.signedQuantity === 2)).toBe(true);
    expect(items.some((item) => item.action === 'REVERSAL' && item.signedQuantity === -2)).toBe(true);
    const firstTimestamp = items[0].timestamp as string;
    const boundary = await request(`/movements?product=SKU-001&from=${encodeURIComponent(firstTimestamp)}&to=${encodeURIComponent(firstTimestamp)}&pageSize=100`, { headers: { authorization: `Bearer ${staffToken}` } });
    expect(boundary.status).toBe(200);
    expect((boundary.body.items as unknown[]).length).toBe(0);
  });

  it('exports all filtered stock rows with escaping and formula protection for every role', async () => {
    const f = await fixture();
    await prisma.product.update({ where: { id: f.productId }, data: { name: '=SUM("bad"),line\nnext' } });
    for (const token of [staffToken, managerToken, viewerToken]) {
      const csv = await rawRequest('/stock/export?warehouse=A&pageSize=1', { headers: { authorization: `Bearer ${token}` } });
      expect(csv.status).toBe(200);
      expect(csv.contentType).toContain('text/csv');
      expect(csv.text.split(/\r\n/).length).toBeGreaterThan(2);
      expect(csv.text).toContain("'=SUM(\"\"bad\"\"),line");
    }
  });

  it('reconciles SQL ledger totals and reports discrepancies without changing balances', async () => {
    const f = await fixture();
    const receive = await request('/movements/receive', { ...auth(staffToken), method: 'POST', body: JSON.stringify({ requestId: randomUUID(), productId: f.productId, warehouseId: f.warehouseA, quantity: 2, reference: 'R-RECEIVE', reason: 'Reconcile receive' }) });
    expect(receive.status).toBe(201);
    const clean = await request('/stock/reconciliation?page=1&pageSize=1', { headers: { authorization: `Bearer ${viewerToken}` } });
    expect(clean.status).toBe(200);
    expect(clean.body.pageSize).toBe(1);
    expect(clean.body.items).toHaveLength(1);
    expect(clean.body.totalRows).toBe(clean.body.total);
    expect(clean.body.mismatchCount).toBe(clean.body.discrepancyCount);
    expect(clean.body.reconciled).toBe(true);
    await prisma.stockBalance.update({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } }, data: { quantity: { increment: 1 } } });
    const before = await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } });
    const discrepancy = await request('/stock/reconciliation?page=2&pageSize=1', { headers: { authorization: `Bearer ${staffToken}` } });
    expect(discrepancy.body.reconciled).toBe(false);
    expect(discrepancy.body.discrepancyCount).toBeGreaterThan(0);
    expect(discrepancy.body.mismatchCount).toBe(discrepancy.body.discrepancyCount);
    expect((await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_productId: { warehouseId: f.warehouseA, productId: f.productId } } })).quantity).toBe(before.quantity);
  });
});
