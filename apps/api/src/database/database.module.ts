import { Module } from '@nestjs/common';
import { AuditWriter } from './audit.writer.js';
import { ErrorLogWriter } from './error-log.writer.js';
import { HistoryWriter } from './history.writer.js';
import { PrismaService } from './prisma.service.js';

@Module({
  providers: [
    { provide: PrismaService, useFactory: () => new PrismaService(process.env.DATABASE_URL) },
    AuditWriter,
    ErrorLogWriter,
    HistoryWriter,
  ],
  exports: [PrismaService, AuditWriter, ErrorLogWriter, HistoryWriter],
})
export class DatabaseModule {}
