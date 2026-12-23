import { PrismaClient } from '@prisma/client';
import { assertSafeDatabaseUrl } from '../src/config/env';

jest.setTimeout(30000);

if (process.env.NODE_ENV !== 'test') {
  throw new Error('Refusing database tests: NODE_ENV must be test.');
}

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL is required for database tests.');
}
assertSafeDatabaseUrl(testDatabaseUrl, 'inventory_ledger_test', 'TEST_DATABASE_URL');
process.env.DATABASE_URL = testDatabaseUrl;

const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl } } });

describe('T1 database fixtures and invariants', () => {
  let seedDatabase: (client: PrismaClient) => Promise<void>;

  beforeAll(async () => {
    const seedModule = (await import('../prisma/seed')) as {
      seedDatabase: (client: PrismaClient) => Promise<void>;
    };
    seedDatabase = seedModule.seedDatabase;
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "movement_lines", "movements", "stock_balances", "products", "warehouses", "users" CASCADE',
    );
    await seedDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('seeds twice without duplicate fixtures', async () => {
    await seedDatabase(prisma);
    expect(await prisma.warehouse.count()).toBe(2);
    expect(await prisma.product.count()).toBe(5);
    expect(await prisma.user.count()).toBe(3);
    expect(await prisma.stockBalance.count()).toBe(10);
    expect(await prisma.movement.count()).toBe(2);
    expect(await prisma.movementLine.count()).toBe(2);

    const balances = await prisma.stockBalance.findMany({
      where: { product: { sku: 'SKU-001' } },
      include: { warehouse: true },
      orderBy: { warehouse: { code: 'asc' } },
    });
    expect(balances.map((balance) => [balance.warehouse.code, balance.quantity])).toEqual([
      ['A', 10],
      ['B', 3],
    ]);
  });

  it('rejects a negative stock balance', async () => {
    const balance = await prisma.stockBalance.findFirstOrThrow({
      where: { product: { sku: 'SKU-001' }, warehouse: { code: 'A' } },
    });
    await expect(
      prisma.stockBalance.update({
        where: { warehouseId_productId: { warehouseId: balance.warehouseId, productId: balance.productId } },
        data: { quantity: -1 },
      }),
    ).rejects.toThrow();
  });

  it('rejects ledger updates and deletes', async () => {
    const movement = await prisma.movement.findFirstOrThrow();
    const line = await prisma.movementLine.findFirstOrThrow({ where: { movementId: movement.id } });
    await expect(
      prisma.movement.update({ where: { id: movement.id }, data: { reason: 'tampered' } }),
    ).rejects.toThrow(/append-only/);
    await expect(prisma.movementLine.delete({ where: { id: line.id } })).rejects.toThrow(/append-only/);
  });

  it('matches balances to the signed movement ledger', async () => {
    const rows = await prisma.$queryRaw<
      Array<{ warehouseId: string; productId: string; quantity: number; ledgerQuantity: number }>
    >`
      SELECT sb."warehouseId", sb."productId", sb.quantity,
             COALESCE(SUM(ml."signedQuantity"), 0)::int AS "ledgerQuantity"
      FROM "stock_balances" sb
      LEFT JOIN "movement_lines" ml
        ON ml."warehouseId" = sb."warehouseId" AND ml."productId" = sb."productId"
      GROUP BY sb."warehouseId", sb."productId", sb.quantity
      ORDER BY sb."warehouseId", sb."productId"
    `;
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      expect(row.quantity).toBe(row.ledgerQuantity);
    }
  });
});
