import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { assertSafeDatabaseUrl, envSchema } from '../src/config/env';
import { seedDatabase } from './seed';
import { PrismaClient } from '@prisma/client';

loadDotenv({ path: resolve(process.cwd(), '../../.env'), quiet: true });
loadDotenv({ quiet: true });

async function main(): Promise<void> {
  const env = envSchema.parse(process.env);
  if (env.NODE_ENV !== 'local') {
    throw new Error('Refusing database reset: NODE_ENV must be local.');
  }
  assertSafeDatabaseUrl(env.DATABASE_URL, 'inventory_ledger', 'DATABASE_URL');

  const prismaCommand = process.platform === 'win32' ? 'prisma.cmd' : 'prisma';
  const reset = spawnSync(prismaCommand, ['migrate', 'reset', '--force'], {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (reset.status !== 0) {
    process.exitCode = reset.status ?? 1;
    return;
  }

  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  try {
    await seedDatabase(prisma);
    console.log('Reset and seed completed.');
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
