import { z } from 'zod';

const postgresUrlSchema = z.string().trim().superRefine((value, context) => {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: 'custom', message: 'Must be a valid PostgreSQL URL.' });
    return;
  }

  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    context.addIssue({ code: 'custom', message: 'Must be a valid PostgreSQL URL.' });
  }
});

export const envSchema = z.object({
  NODE_ENV: z.enum(['local', 'test', 'production']).default('local'),
  DATABASE_URL: postgresUrlSchema,
  TEST_DATABASE_URL: postgresUrlSchema.optional(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters.'),
  JWT_EXPIRES_IN: z.string().regex(/^\d+[smhd]$/, 'JWT_EXPIRES_IN must use a duration such as 1h or 30m.').default('1h'),
  WEB_ORIGIN: z.string().url().default('http://localhost:3001'),
});

export type AppEnv = z.infer<typeof envSchema>;

export function assertSafeDatabaseUrl(value: string, expectedDatabaseName: string, variableName: string): void {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variableName} must be a valid PostgreSQL URL.`);
  }

  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error(`${variableName} must be a valid PostgreSQL URL.`);
  }

  if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new Error(`${variableName} must use localhost or 127.0.0.1.`);
  }

  if (url.pathname.slice(1) !== expectedDatabaseName) {
    throw new Error(`${variableName} must target the ${expectedDatabaseName} database.`);
  }
}

export function loadEnv(): AppEnv {
  return envSchema.parse(process.env);
}
