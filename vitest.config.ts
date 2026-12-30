import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { migrate } from './scripts/migrate';
// Integration tests use their own database and file storage, recreated at the start of every run.
// Set TEST_DIR to run parts of the suite at the same time, each in a folder of its own.
const testDirectory = resolve(process.env.TEST_DIR ?? '.local/test');
const databasePath = resolve(testDirectory, 'cosec-test.db');
const storagePath = resolve(testDirectory, 'storage');
export default defineConfig(async () => {
  for (const suffix of ['', '-wal', '-shm']) await rm(databasePath + suffix, { force: true });
  await rm(storagePath, { recursive: true, force: true });
  await migrate(databasePath);
  return {
    test: {
      fileParallelism: false,
      include: ['tests/**/*.test.ts'],
      testTimeout: 30000,
      env: { DATABASE_PATH: databasePath, STORAGE_DIR: storagePath },
    },
    // fileURLToPath decodes the path, so folders with spaces resolve correctly.
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  };
});
