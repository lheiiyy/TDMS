import { Module } from '@nestjs/common';
import { AuditWriter } from './audit.writer.js';
import { ErrorLogWriter } from './error-log.writer.js';
import { HistoryWriter } from './history.writer.js';
import { IdCounterRepository } from './id-counter.repository.js';
import { IdService } from './id.service.js';
import { PrismaService } from './prisma.service.js';
import { UnitOfWork, UnitOfWorkInterceptor } from './unit-of-work.js';

@Module({
  providers: [
    { provide: PrismaService, useFactory: () => new PrismaService(process.env.DATABASE_URL) },
    AuditWriter,
    ErrorLogWriter,
    HistoryWriter,
    IdCounterRepository,
    IdService,
    UnitOfWork,
    UnitOfWorkInterceptor,
  ],
  exports: [
    PrismaService,
    AuditWriter,
    ErrorLogWriter,
    HistoryWriter,
    IdService,
    UnitOfWork,
    UnitOfWorkInterceptor,
  ],
})
export class DatabaseModule {}
