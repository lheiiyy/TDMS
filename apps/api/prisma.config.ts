import { defineConfig } from 'prisma/config';

// DATABASE_URL is only needed by commands that connect (db:pull). `prisma generate` works without it.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: process.env.DATABASE_URL },
});
