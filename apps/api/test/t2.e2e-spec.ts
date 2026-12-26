import { PrismaClient } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import { assertSafeDatabaseUrl } from '../src/config/env';
import { signJwt } from '../src/auth/jwt.util';
import type { JwtClaims } from '../src/auth/auth.types';

jest.setTimeout(30000);

if (process.env.NODE_ENV !== 'test') {
  throw new Error('Refusing T2 E2E tests: NODE_ENV must be test.');
}

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL is required for T2 E2E tests.');
}

assertSafeDatabaseUrl(
  testDatabaseUrl,
  'inventory_ledger_test',
  'TEST_DATABASE_URL',
);

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET of at least 32 characters is required for T2 E2E tests.');
}

process.env.DATABASE_URL = testDatabaseUrl;

interface HttpResult {
  status: number;
  body: Record<string, unknown>;
}

describe('T2 auth and catalogue API', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let baseUrl: string;
  let managerToken: string;
  let staffToken: string;
  let viewerToken: string;

  const sku = `T2-${Date.now()}`;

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

  async function login(
    email: string,
    password = 'DemoPassword123!',
  ): Promise<string> {
    const result = await request('/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    expect(result.status).toBe(201);

    return result.body.accessToken as string;
  }

  function auth(token: string): RequestInit {
    return {
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
    };
  }

  beforeAll(async () => {
    process.env.JWT_EXPIRES_IN ??= '1h';

    const { seedDatabase } = await import('../prisma/seed');

    prisma = new PrismaClient({
      datasources: {
        db: {
          url: testDatabaseUrl,
        },
      },
    });

    await seedDatabase(prisma);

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

    managerToken = await login('manager@example.test');
    staffToken = await login('staff@example.test');
    viewerToken = await login('viewer@example.test');
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('logs in with a hashed password and returns the current user', async () => {
    const result = await request('/auth/me', auth(managerToken));

    expect(result.status).toBe(200);
    expect((result.body.user as Record<string, unknown>).email).toBe(
      'manager@example.test',
    );
    expect((result.body.user as Record<string, unknown>).role).toBe('MANAGER');
    expect(result.body.requestId).toBeTruthy();
  });

  it('rejects a wrong password, missing token, and invalid token', async () => {
    const wrongLogin = await request('/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'manager@example.test',
        password: 'wrong-password',
      }),
    });

    expect(wrongLogin.status).toBe(401);
    expect(wrongLogin.body.code).toBe('UNAUTHENTICATED');

    const missing = await request('/warehouses');

    expect(missing.status).toBe(401);
    expect(missing.body.code).toBe('UNAUTHENTICATED');

    const invalid = await request('/warehouses', {
      headers: {
        authorization: 'Bearer invalid.token.value',
      },
    });

    expect(invalid.status).toBe(401);
    expect(invalid.body.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a correctly signed JWT with an invalid role', async () => {
    const now = Math.floor(Date.now() / 1000);

    const invalidClaims = {
      sub: 'test-user-id',
      email: 'manager@example.test',
      role: 'ADMIN',
      iat: now,
      exp: now + 3600,
    } as unknown as JwtClaims;

    const invalidRoleToken = signJwt(
      invalidClaims,
      process.env.JWT_SECRET!,
    );

    const result = await request('/warehouses', {
      headers: {
        authorization: `Bearer ${invalidRoleToken}`,
      },
    });

    expect(result.status).toBe(401);
    expect(result.body.code).toBe('UNAUTHENTICATED');
  });

  it('allows authenticated users to list warehouses and search products with pagination', async () => {
    const warehouses = await request(
      '/warehouses?page=1&pageSize=2',
      auth(staffToken),
    );

    expect(warehouses.status).toBe(200);
    expect(warehouses.body.items).toHaveLength(2);
    expect(warehouses.body.pageSize).toBe(2);

    const defaults = await request('/warehouses', auth(staffToken));
    expect(defaults.status).toBe(200);
    expect(defaults.body.pageSize).toBe(10);

    expect((await request('/warehouses?page=0', auth(staffToken))).status).toBe(400);
    expect((await request('/warehouses?pageSize=101', auth(staffToken))).status).toBe(400);

    const products = await request(
      '/products?sku=SKU-001&page=1&pageSize=1',
      auth(viewerToken),
    );

    expect(products.status).toBe(200);
    expect(products.body.total).toBeGreaterThanOrEqual(1);

    expect(
      (products.body.items as Array<Record<string, unknown>>)[0].sku,
    ).toBe('SKU-001');
  });

  it('rejects STAFF and VIEWER product creation', async () => {
    const body = JSON.stringify({
      sku: `${sku}-staff`,
      name: 'Forbidden',
      unit: 'each',
    });

    expect(
      (
        await request('/products', {
          ...auth(staffToken),
          method: 'POST',
          body,
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await request('/products', {
          ...auth(viewerToken),
          method: 'POST',
          body,
        })
      ).status,
    ).toBe(403);
  });

  it('rejects unknown fields and creates a manager product with zero balances', async () => {
    const invalid = await request('/products', {
      ...auth(managerToken),
      method: 'POST',
      body: JSON.stringify({
        sku: `${sku}-invalid`,
        name: 'Invalid',
        unit: 'each',
        unexpected: true,
      }),
    });

    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('VALIDATION_ERROR');

    const created = await request('/products', {
      ...auth(managerToken),
      method: 'POST',
      body: JSON.stringify({
        sku,
        name: 'T2 Product',
        unit: 'each',
      }),
    });

    expect(created.status).toBe(201);

    const product = created.body.product as Record<string, unknown>;

    expect(product.sku).toBe(sku);
    expect(product.balances).toHaveLength(2);

    expect(
      (product.balances as Array<Record<string, unknown>>).every(
        (balance) => balance.quantity === 0,
      ),
    ).toBe(true);

    const persisted = await prisma.stockBalance.findMany({
      where: {
        productId: product.id as string,
      },
    });

    expect(persisted).toHaveLength(2);
    expect(
      persisted.every((balance) => balance.quantity === 0),
    ).toBe(true);
  });

  it('returns a conflict for duplicate SKU', async () => {
    const result = await request('/products', {
      ...auth(managerToken),
      method: 'POST',
      body: JSON.stringify({
        sku,
        name: 'Duplicate',
        unit: 'each',
      }),
    });

    expect(result.status).toBe(409);
    expect(result.body.code).toBe('DUPLICATE_SKU');
  });
});
