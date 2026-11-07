import { fileURLToPath } from 'node:url';
import { createTestDatabase, requireAdminUrl } from '../../../../tools/lib/test-database.mjs';
import { PrismaService } from '../database/prisma.service.js';

/** The sample migrations used by the tests (not real schema). */
export const FIXTURE_MIGRATIONS = fileURLToPath(
  new URL('../../../../tools/fixtures/migrations', import.meta.url),
);

export interface TestDatabase {
  url: string;
  prisma: PrismaService;
  drop: () => Promise<void>;
}

/**
 * One temporary database per test file, migrated with the in-repo runner (default: db/migrations,
 * so the tests see the real schema as it grows). Always call drop() in afterAll.
 */
export async function setUpTestDatabase(migrationsDir?: string): Promise<TestDatabase> {
  const adminUrl = requireAdminUrl(process.env.TEST_DATABASE_URL);
  const db = await createTestDatabase({ adminUrl, migrationsDir });
  const prisma = new PrismaService(db.url);
  return {
    url: db.url,
    prisma,
    drop: async () => {
      await prisma.$disconnect();
      await db.drop();
    },
  };
}
