import 'dotenv/config';
import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

/**
 * Prepares the throwaway test database before the API tests:
 * applies migrations (non-destructive), empties every table, then seeds sample data.
 * Refuses to run unless the database name ends in "_test".
 */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.warn('TEST_DATABASE_URL not set: API tests will be skipped.');
    return;
  }
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test') || url === process.env.DATABASE_URL) {
    throw new Error(`Refusing to use "${dbName}" for tests: TEST_DATABASE_URL must point at a separate database whose name ends in _test`);
  }
  const env = { ...process.env, DATABASE_URL: url, SEED_ADMIN_PASSWORD: 'Admin@12345', SEED_USER_PASSWORD: 'Welcome@123' };
  execSync('npx prisma migrate deploy', { env, stdio: 'inherit' });
  const prisma = new PrismaClient({ datasourceUrl: url });
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await prisma.$disconnect();
  execSync('npx tsx prisma/seed.ts', { env, stdio: 'inherit' });
}
