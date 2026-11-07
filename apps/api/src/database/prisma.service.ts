import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/client.js';

/**
 * The Prisma query client over the pg driver adapter. Only repositories (and this adapter) may
 * import it (layer rule, .dependency-cruiser.cjs). The connection is opened lazily, so the app
 * and its tests start without a database. The schema itself comes from db/migrations.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(connectionString: string | undefined) {
    super({ adapter: new PrismaPg({ connectionString }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
