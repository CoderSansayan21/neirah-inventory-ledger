import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { PrismaClient, MovementAction, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { envSchema } from '../src/config/env';

loadDotenv({ path: resolve(process.cwd(), '../../.env'), quiet: true });
loadDotenv({ quiet: true });

const DEMO_PASSWORD = 'DemoPassword123!';

const warehouses = [
  { code: 'A', name: 'Warehouse A' },
  { code: 'B', name: 'Warehouse B' },
] as const;

const products = [1, 2, 3, 4, 5].map((number) => ({
  sku: `SKU-${String(number).padStart(3, '0')}`,
  name: `Demo Product ${number}`,
  unit: 'each',
}));

const users = [
  { email: 'staff@example.test', role: UserRole.STAFF },
  { email: 'manager@example.test', role: UserRole.MANAGER },
  { email: 'viewer@example.test', role: UserRole.VIEWER },
] as const;

function payloadHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export async function seedDatabase(client: PrismaClient): Promise<void> {
  await client.$transaction(async (tx) => {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
    const createdUsers = new Map<string, string>();
    for (const user of users) {
      const record = await tx.user.upsert({
        where: { email: user.email },
        update: { role: user.role },
        create: { ...user, passwordHash },
      });
      createdUsers.set(user.email, record.id);
    }

    const createdWarehouses = new Map<string, string>();
    for (const warehouse of warehouses) {
      const record = await tx.warehouse.upsert({
        where: { code: warehouse.code },
        update: { name: warehouse.name },
        create: warehouse,
      });
      createdWarehouses.set(warehouse.code, record.id);
    }

    const createdProducts = new Map<string, string>();
    for (const product of products) {
      const record = await tx.product.upsert({
        where: { sku: product.sku },
        update: { name: product.name, unit: product.unit },
        create: product,
      });
      createdProducts.set(product.sku, record.id);
    }

    for (const warehouseId of createdWarehouses.values()) {
      for (const productId of createdProducts.values()) {
        await tx.stockBalance.upsert({
          where: { warehouseId_productId: { warehouseId, productId } },
          update: {},
          create: { warehouseId, productId, quantity: 0 },
        });
      }
    }

    const managerId = createdUsers.get('manager@example.test');
    if (!managerId) throw new Error('manager seed user was not created');
    const productId = createdProducts.get('SKU-001');
    if (!productId) throw new Error('SKU-001 was not created');

    const openings = [
      { warehouseCode: 'A', quantity: 10, requestId: 'seed-opening-sku-001-a' },
      { warehouseCode: 'B', quantity: 3, requestId: 'seed-opening-sku-001-b' },
    ] as const;
    for (const opening of openings) {
      const warehouseId = createdWarehouses.get(opening.warehouseCode);
      if (!warehouseId) throw new Error(`warehouse ${opening.warehouseCode} was not created`);
      const existing = await tx.movement.findUnique({ where: { requestId: opening.requestId } });
      if (existing) continue;

      const balance = await tx.stockBalance.update({
        where: { warehouseId_productId: { warehouseId, productId } },
        data: { quantity: { increment: opening.quantity } },
      });
      const action = MovementAction.OPENING;
      const payload = { action, actorId: managerId, productId, warehouseId, quantity: opening.quantity };
      const movement = await tx.movement.create({
        data: {
          action,
          actorId: managerId,
          requestId: opening.requestId,
          payloadHash: payloadHash(payload),
          reference: opening.requestId,
          reason: 'Initial demonstration stock',
          responseSnapshot: {
            action,
            requestId: opening.requestId,
            warehouseId,
            productId,
            quantity: opening.quantity,
            balance: balance.quantity,
          },
        },
      });
      await tx.movementLine.create({
        data: {
          movementId: movement.id,
          productId,
          warehouseId,
          signedQuantity: opening.quantity,
          balanceAfter: balance.quantity,
        },
      });
    }
  });
}

async function main(): Promise<void> {
  const env = envSchema.parse(process.env);
  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  try {
    await seedDatabase(prisma);
    console.log('Seed completed. Demo password:', DEMO_PASSWORD);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  void main();
}
