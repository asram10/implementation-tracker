import 'dotenv/config';
import { defineConfig } from 'vitest/config';

// API tests run against TEST_DATABASE_URL, never the real database.
const testDb = process.env.TEST_DATABASE_URL;

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
    env: { NODE_ENV: 'test', ...(testDb ? { DATABASE_URL: testDb } : {}), UPLOAD_DIR: '../uploads-test' },
  },
});
