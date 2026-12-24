
import { PrismaClient } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { assertSafeDatabaseUrl } from '../src/config/env';

jest.setTimeout(60000);

if (process.env.NODE_ENV !== 'test') {
  throw new Error('Refusing T3 E2E tests: NODE_ENV must be test.');
}

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL is required for T3 E2E tests.');
}

assertSafeDatabaseUrl(
  testDatabaseUrl,
  'inventory_ledger_test',
  'TEST_DATABASE_URL',
);

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error(
    'JWT_SECRET of at least 32 characters is required for T3 E2E tests.',
  );
}

process.env.DATABASE_URL = testDatabaseUrl;

interface HttpResult {
  status: number;
  body: Record<string, unknown>;
}

function withoutReplayFlag(body: Record<string, unknown>) {
  const movementData = { ...body };
  delete movementData.idempotentReplay;
  return movementData;
}

describe('T3 inventory movement API', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let baseUrl: string;
  let staffToken: string;
  let managerToken: string;
  let viewerToken: string;

  async function request(
    path: string,
    options: RequestInit = {},
  ): Promise<HttpResult> {
    const response = await fetch(`${baseUrl}${path}`, options);

    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    };
  }

  function auth(token: string): RequestInit {
    return {
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
    };
  }

  async function login(email: string): Promise<string> {
    const result = await request('/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'DemoPassword123!',
      }),
    });

    expect(result.status).toBe(201);

    return result.body.accessToken as string;
  }

  async function resetDatabase(): Promise<void> {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "movement_lines", "movements", "stock_balances", "products", "warehouses", "users" CASCADE',
    );

    const { seedDatabase } = await import('../prisma/seed');

    await seedDatabase(prisma);
  }

  async function fixture(): Promise<{
    productId: string;
    warehouseA: string;
    warehouseB: string;
  }> {
    const product = await prisma.product.findUniqueOrThrow({
      where: { sku: 'SKU-001' },
    });

    const warehouses = await prisma.warehouse.findMany({
      orderBy: { code: 'asc' },
    });

    return {
      productId: product.id,
      warehouseA: warehouses[0].id,
      warehouseB: warehouses[1].id,
    };
  }

  function movementBody(
    fixtureData: { productId: string; warehouseA: string },
    quantity = 1,
  ) {
    return {
      requestId: randomUUID(),
      productId: fixtureData.productId,
      warehouseId: fixtureData.warehouseA,
      quantity,
      reference: 'T3-REF',
      reason: 'T3 test movement',
    };
  }

  beforeAll(async () => {
    process.env.JWT_EXPIRES_IN ??= '1h';

    prisma = new PrismaClient({
      datasources: {
        db: { url: testDatabaseUrl },
      },
    });

    await resetDatabase();

    const { Test } = await import('@nestjs/testing');
    const { AppModule } = await import('../src/app.module');

    app = await Test.createTestingModule({
      imports: [AppModule],
    })
      .compile()
      .then((module) => module.createNestApplication());

    await app.init();
    await app.listen(0);

    baseUrl = await app.getUrl();

    staffToken = await login('staff@example.test');
    managerToken = await login('manager@example.test');
    viewerToken = await login('viewer@example.test');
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

  it('receives stock and persists the actor, movement, line and balance', async () => {
    const f = await fixture();
    const body = movementBody(f, 5);

    const result = await request('/movements/receive', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(body),
    });

    expect(result.status).toBe(201);
    expect(result.body.action).toBe('RECEIVE');

    const lines = result.body.lines as Array<Record<string, unknown>>;

    expect(lines[0].signedQuantity).toBe(5);
    expect(lines[0].balanceAfter).toBe(15);

    const movement = await prisma.movement.findUniqueOrThrow({
      where: { requestId: body.requestId },
      include: { lines: true },
    });

    expect(movement.actorId).toBe(
      (
        await prisma.user.findUniqueOrThrow({
          where: { email: 'staff@example.test' },
        })
      ).id,
    );

    expect(movement.action).toBe('RECEIVE');
    expect(movement.lines).toHaveLength(1);

    expect(
      (
        await prisma.stockBalance.findUniqueOrThrow({
          where: {
            warehouseId_productId: {
              warehouseId: f.warehouseA,
              productId: f.productId,
            },
          },
        })
      ).quantity,
    ).toBe(15);
  });

  it('issues stock and rejects invalid quantities and unknown IDs', async () => {
    const f = await fixture();
    const body = movementBody(f, 2);

    const issue = await request('/movements/issue', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(body),
    });

    expect(issue.status).toBe(201);

    const lines = issue.body.lines as Array<Record<string, unknown>>;

    expect(lines[0].signedQuantity).toBe(-2);
    expect(lines[0].balanceAfter).toBe(8);

    for (const quantity of [0, -1, 1.5]) {
      const invalid = await request('/movements/issue', {
        ...auth(staffToken),
        method: 'POST',
        body: JSON.stringify({
          ...movementBody(f),
          quantity,
        }),
      });

      expect(invalid.status).toBe(400);
      expect(invalid.body.code).toBe('VALIDATION_ERROR');
    }

    const unknown = await request('/movements/issue', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify({
        ...movementBody(f),
        productId: randomUUID(),
      }),
    });

    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe('NOT_FOUND');
  });

  it('rejects insufficient stock without changing stock or ledger', async () => {
    const f = await fixture();

    const before = await prisma.stockBalance.findUniqueOrThrow({
      where: {
        warehouseId_productId: {
          warehouseId: f.warehouseA,
          productId: f.productId,
        },
      },
    });

    const body = movementBody(f, 11);

    const result = await request('/movements/issue', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(body),
    });

    expect(result.status).toBe(409);
    expect(result.body.code).toBe('INSUFFICIENT_STOCK');

    expect(
      await prisma.movement.count({
        where: { requestId: body.requestId },
      }),
    ).toBe(0);

    expect(await prisma.movementLine.count()).toBe(2);

    const after = await prisma.stockBalance.findUniqueOrThrow({
      where: {
        warehouseId_productId: {
          warehouseId: f.warehouseA,
          productId: f.productId,
        },
      },
    });

    expect(after.quantity).toBe(before.quantity);
  });

  it('transfers stock with two signed lines and historical balances', async () => {
    const f = await fixture();

    const body = {
      ...movementBody(f, 4),
      sourceWarehouseId: f.warehouseA,
      destinationWarehouseId: f.warehouseB,
    };

    delete (body as { warehouseId?: string }).warehouseId;

    const result = await request('/movements/transfer', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(body),
    });

    expect(result.status).toBe(201);
    expect(result.body.action).toBe('TRANSFER');

    const lines = result.body.lines as Array<Record<string, unknown>>;

    expect(lines).toHaveLength(2);

    expect(
      lines.find((line) => line.warehouseId === f.warehouseA)?.signedQuantity,
    ).toBe(-4);

    expect(
      lines.find((line) => line.warehouseId === f.warehouseA)?.balanceAfter,
    ).toBe(6);

    expect(
      lines.find((line) => line.warehouseId === f.warehouseB)?.signedQuantity,
    ).toBe(4);

    expect(
      lines.find((line) => line.warehouseId === f.warehouseB)?.balanceAfter,
    ).toBe(7);

    expect(
      await prisma.movement.count({
        where: { requestId: body.requestId },
      }),
    ).toBe(1);
  });

  it('rejects same-warehouse transfers and rolls back a failure after the first balance update', async () => {
    const f = await fixture();

    const same = {
      ...movementBody(f, 1),
      sourceWarehouseId: f.warehouseA,
      destinationWarehouseId: f.warehouseA,
    };

    delete (same as { warehouseId?: string }).warehouseId;

    const sameResult = await request('/movements/transfer', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(same),
    });

    expect(sameResult.status).toBe(409);
    expect(sameResult.body.code).toBe('SAME_WAREHOUSE');

    const first =
      f.warehouseA < f.warehouseB ? f.warehouseA : f.warehouseB;

    const second =
      first === f.warehouseA ? f.warehouseB : f.warehouseA;

    await prisma.stockBalance.delete({
      where: {
        warehouseId_productId: {
          warehouseId: second,
          productId: f.productId,
        },
      },
    });

    const before = await prisma.stockBalance.findUniqueOrThrow({
      where: {
        warehouseId_productId: {
          warehouseId: first,
          productId: f.productId,
        },
      },
    });

    const failed = {
      ...movementBody(f, 1),
      sourceWarehouseId: f.warehouseA,
      destinationWarehouseId: f.warehouseB,
    };

    delete (failed as { warehouseId?: string }).warehouseId;

    const failedResult = await request('/movements/transfer', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(failed),
    });

    expect(failedResult.status).toBe(404);

    expect(
      await prisma.movement.count({
        where: { requestId: failed.requestId },
      }),
    ).toBe(0);

    const after = await prisma.stockBalance.findUniqueOrThrow({
      where: {
        warehouseId_productId: {
          warehouseId: first,
          productId: f.productId,
        },
      },
    });

    expect(after.quantity).toBe(before.quantity);
  });

  it('replays idempotently for the same actor and rejects a changed payload', async () => {
    const f = await fixture();
    const body = movementBody(f, 2);

    const first = await request('/movements/receive', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(body),
    });

    const replay = await request('/movements/receive', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(body),
    });

    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);

    expect(first.body.idempotentReplay).toBe(false);
    expect(replay.body.idempotentReplay).toBe(true);

    expect(withoutReplayFlag(replay.body)).toEqual(
      withoutReplayFlag(first.body),
    );

    expect(
      await prisma.movement.count({
        where: { requestId: body.requestId },
      }),
    ).toBe(1);

    const changed = await request('/movements/receive', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify({
        ...body,
        quantity: 3,
      }),
    });

    expect(changed.status).toBe(409);
    expect(changed.body.code).toBe('REQUEST_ID_REUSED');

    expect(
      await prisma.movement.count({
        where: { requestId: body.requestId },
      }),
    ).toBe(1);
  });

  it('rejects the same request ID and payload from a different actor', async () => {
    const f = await fixture();
    const body = movementBody(f, 2);

    const first = await request('/movements/receive', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(body),
    });

    expect(first.status).toBe(201);

    const second = await request('/movements/receive', {
      ...auth(managerToken),
      method: 'POST',
      body: JSON.stringify(body),
    });

    expect(second.status).toBe(409);
    expect(second.body.code).toBe('REQUEST_ID_REUSED');

    expect(
      await prisma.movement.count({
        where: { requestId: body.requestId },
      }),
    ).toBe(1);

    const balance = await prisma.stockBalance.findUniqueOrThrow({
      where: {
        warehouseId_productId: {
          warehouseId: f.warehouseA,
          productId: f.productId,
        },
      },
    });

    expect(balance.quantity).toBe(12);
  });

  it('serializes concurrent duplicate requests and competing issues', async () => {
    const f = await fixture();
    const duplicate = movementBody(f, 7);

    const duplicateResults = await Promise.all([
      request('/movements/issue', {
        ...auth(staffToken),
        method: 'POST',
        body: JSON.stringify(duplicate),
      }),

      request('/movements/issue', {
        ...auth(staffToken),
        method: 'POST',
        body: JSON.stringify(duplicate),
      }),
    ]);

    expect(
      duplicateResults.map((result) => result.status),
    ).toEqual([201, 201]);

    const duplicateBodies = duplicateResults.map(
      (result) => result.body,
    );

    expect(
      duplicateBodies.filter(
        (body) => body.idempotentReplay === false,
      ),
    ).toHaveLength(1);

    expect(
      duplicateBodies.filter(
        (body) => body.idempotentReplay === true,
      ),
    ).toHaveLength(1);

    expect(
      withoutReplayFlag(duplicateBodies[0]),
    ).toEqual(
      withoutReplayFlag(duplicateBodies[1]),
    );

    expect(
      await prisma.movement.count({
        where: { requestId: duplicate.requestId },
      }),
    ).toBe(1);

    await resetDatabase();

    staffToken = await login('staff@example.test');
    managerToken = await login('manager@example.test');
    viewerToken = await login('viewer@example.test');

    const sequence = await fixture();

    const transfer = {
      ...movementBody(sequence, 4),
      sourceWarehouseId: sequence.warehouseA,
      destinationWarehouseId: sequence.warehouseB,
    };

    delete (transfer as { warehouseId?: string }).warehouseId;

    expect(
      (
        await request('/movements/transfer', {
          ...auth(staffToken),
          method: 'POST',
          body: JSON.stringify(transfer),
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await request('/movements/issue', {
          ...auth(staffToken),
          method: 'POST',
          body: JSON.stringify(movementBody(sequence, 2)),
        })
      ).status,
    ).toBe(201);

    const competing = await Promise.all([
      request('/movements/issue', {
        ...auth(staffToken),
        method: 'POST',
        body: JSON.stringify(movementBody(sequence, 3)),
      }),

      request('/movements/issue', {
        ...auth(staffToken),
        method: 'POST',
        body: JSON.stringify(movementBody(sequence, 3)),
      }),
    ]);

    expect(
      competing.map((result) => result.status).sort(),
    ).toEqual([201, 409]);

    const finalBalance = await prisma.stockBalance.findUniqueOrThrow({
      where: {
        warehouseId_productId: {
          warehouseId: sequence.warehouseA,
          productId: sequence.productId,
        },
      },
    });

    expect(finalBalance.quantity).toBe(1);
  });

  it('authorizes only staff and managers and rejects unexpected fields', async () => {
    const f = await fixture();

    const body = {
      ...movementBody(f),
      unexpected: true,
    };

    expect(
      (
        await request('/movements/receive', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      ).status,
    ).toBe(401);

    expect(
      (
        await request('/movements/receive', {
          ...auth(viewerToken),
          method: 'POST',
          body: JSON.stringify(movementBody(f)),
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await request('/movements/receive', {
          ...auth(managerToken),
          method: 'POST',
          body: JSON.stringify(movementBody(f)),
        })
      ).status,
    ).toBe(201);

    const unexpected = await request('/movements/receive', {
      ...auth(staffToken),
      method: 'POST',
      body: JSON.stringify(body),
    });

    expect(unexpected.status).toBe(400);
    expect(unexpected.body.code).toBe('VALIDATION_ERROR');
  });

  it('completes opposite-direction transfers without a database deadlock', async () => {
    const f = await fixture();

    const one = {
      ...movementBody(f, 1),
      sourceWarehouseId: f.warehouseA,
      destinationWarehouseId: f.warehouseB,
    };

    const two = {
      ...movementBody(f, 1),
      sourceWarehouseId: f.warehouseB,
      destinationWarehouseId: f.warehouseA,
    };

    delete (one as { warehouseId?: string }).warehouseId;
    delete (two as { warehouseId?: string }).warehouseId;

    const results = await Promise.all([
      request('/movements/transfer', {
        ...auth(staffToken),
        method: 'POST',
        body: JSON.stringify(one),
      }),

      request('/movements/transfer', {
        ...auth(staffToken),
        method: 'POST',
        body: JSON.stringify(two),
      }),
    ]);

    expect(
      results.every(
        (result) => result.status === 201 || result.status === 409,
      ),
    ).toBe(true);

    expect(
      results.every((result) => result.status !== 500),
    ).toBe(true);
  });
});
