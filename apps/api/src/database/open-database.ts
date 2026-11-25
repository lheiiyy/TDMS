import { AuditWriter } from './audit.writer.js';
import { IdCounterRepository } from './id-counter.repository.js';
import { IdService } from './id.service.js';
import { PrismaService } from './prisma.service.js';
import { UnitOfWork } from './unit-of-work.js';

/** The database services for a script that runs outside Nest (FS-14, the owner-run bootstrap). */
export interface OpenDatabase {
  uow: UnitOfWork;
  ids: IdService;
  audit: AuditWriter;
  close(): Promise<void>;
}

/** One connection and the services over it. Only this folder may touch the database adapter. */
export function openDatabase(databaseUrl: string): OpenDatabase {
  const prisma = new PrismaService(databaseUrl);
  return {
    uow: new UnitOfWork(prisma),
    ids: new IdService(new IdCounterRepository()),
    audit: new AuditWriter(),
    close: () => prisma.$disconnect(),
  };
}
