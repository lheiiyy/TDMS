import { Module } from '@nestjs/common';
import { AuditWriter } from './audit.writer.js';
import { ErrorLogWriter } from './error-log.writer.js';
import { PrismaService } from './prisma.service.js';

@Module({
  providers: [
    { provide: PrismaService, useFactory: () => new PrismaService(process.env.DATABASE_URL) },
    AuditWriter,
    ErrorLogWriter,
  ],
  exports: [PrismaService, AuditWriter, ErrorLogWriter],
})
export class DatabaseModule {}
