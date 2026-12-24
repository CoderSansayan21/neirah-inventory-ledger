import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { assertSafeDatabaseUrl, envSchema } from '../src/config/env';

interface HttpResult {
  status: number;
  body: Record<string, unknown>;
}

const apiRoot = process.cwd();
const repoRoot = resolve(apiRoot, '..', '..');
const envPath = resolve(repoRoot, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^"|"$/g, '');
  }
}

async function request(baseUrl: string, path: string, options: RequestInit = {}): Promise<HttpResult> {
  const response = await fetch(`${baseUrl}${path}`, options);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

function auth(token: string): RequestInit {
  return { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } };
}

async function main(): Promise<void> {
  const env = envSchema.parse(process.env);
  if (env.NODE_ENV !== 'local') throw new Error('Refusing race demo: NODE_ENV must be local.');
  assertSafeDatabaseUrl(env.DATABASE_URL, 'inventory_ledger', 'DATABASE_URL');
  if (env.TEST_DATABASE_URL) {
    assertSafeDatabaseUrl(env.TEST_DATABASE_URL, 'inventory_ledger_test', 'TEST_DATABASE_URL');
    if (env.DATABASE_URL === env.TEST_DATABASE_URL) throw new Error('Refusing race demo: development and test databases must differ.');
  }
  process.env.NODE_ENV = env.NODE_ENV;
  process.env.DATABASE_URL = env.DATABASE_URL;
  process.env.JWT_SECRET = env.JWT_SECRET;
  process.env.JWT_EXPIRES_IN = env.JWT_EXPIRES_IN;
  console.log('This command resets and reseeds the local inventory_ledger database.');

  const tsxCli = resolve(apiRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const reset = spawnSync(process.execPath, [tsxCli, 'prisma/reset.ts'], { cwd: apiRoot, env: process.env, stdio: 'inherit' });
  if (reset.error) throw reset.error;
  if (reset.status !== 0) throw new Error(`Local database reset failed with status ${reset.status ?? 'unknown'}.`);

  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  const server = spawn(process.execPath, [resolve(apiRoot, 'dist', 'src', 'main.js')], { cwd: apiRoot, env: process.env, stdio: 'inherit' });
  try {
    const baseUrl = 'http://127.0.0.1:3000';
    let login: HttpResult | undefined;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      try {
        login = await request(baseUrl, '/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'staff@example.test', password: 'DemoPassword123!' }),
        });
        break;
      } catch {
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 200));
      }
    }
    if (!login || login.status !== 201) throw new Error(`Login failed with HTTP ${login?.status ?? 'unavailable'}.`);
    const token = login.body.accessToken as string;
    const product = await prisma.product.findUniqueOrThrow({ where: { sku: 'SKU-001' } });
    const warehouses = await prisma.warehouse.findMany({ orderBy: { code: 'asc' } });
    const warehouseA = warehouses[0].id;
    const warehouseB = warehouses[1].id;
    const productId = product.id;
    const transfer = await request(baseUrl, '/movements/transfer', {
      ...auth(token), method: 'POST',
      body: JSON.stringify({ requestId: crypto.randomUUID(), productId, sourceWarehouseId: warehouseA, destinationWarehouseId: warehouseB, quantity: 4, reference: 'DEMO-TRANSFER', reason: 'Race demo transfer' }),
    });
    const issue = await request(baseUrl, '/movements/issue', {
      ...auth(token), method: 'POST',
      body: JSON.stringify({ requestId: crypto.randomUUID(), productId, warehouseId: warehouseA, quantity: 2, reference: 'DEMO-ISSUE', reason: 'Race demo issue' }),
    });
    const concurrent = await Promise.all([1, 2].map(() => request(baseUrl, '/movements/issue', {
      ...auth(token), method: 'POST',
      body: JSON.stringify({ requestId: crypto.randomUUID(), productId, warehouseId: warehouseA, quantity: 3, reference: 'DEMO-RACE', reason: 'Competing race demo issue' }),
    })));
    const balances = await prisma.stockBalance.findMany({ where: { productId }, include: { warehouse: true }, orderBy: { warehouse: { code: 'asc' } } });
    console.log(JSON.stringify({ transfer, issue, concurrent, finalBalances: balances.map((balance) => ({ warehouse: balance.warehouse.code, quantity: balance.quantity })) }, null, 2));
    const successful = concurrent.filter((result) => result.status === 201).length;
    const conflicts = concurrent.filter((result) => result.status === 409).length;
    const finalA = balances.find((balance) => balance.warehouse.code === 'A')?.quantity;
    if (successful !== 1 || conflicts !== 1 || finalA !== 1) throw new Error(`Unexpected race outcome: successful=${successful}, conflicts=${conflicts}, finalA=${finalA}.`);
    console.log('Race demo passed: exactly one competing issue succeeded and Warehouse A ended at 1.');
  } finally {
    server.kill();
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
