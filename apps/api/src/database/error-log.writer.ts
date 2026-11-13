import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/**
 * One error_log row. Built by observability/error-log-entry.ts, which applies the privacy rules
 * (route without query string, message only from the app's own typed errors, stack frames only,
 * payload through the FS-05 redact()). The database CHECKs repeat the size limits.
 */
export interface ErrorLogEntry {
  requestId: string | null;
  environment: string;
  method: string | null;
  route: string | null;
  httpStatus: number | null;
  code: string | null;
  errorClass: string;
  message: string | null;
  stack: string | null;
  durationMs: number | null;
  userId: string | null;
  entityRef: string | null;
  payload: string | null; // JSON text, already redacted
}

/** Inserts error_log rows. Its own statement, outside any business transaction. */
@Injectable()
export class ErrorLogWriter {
  constructor(private readonly prisma: PrismaService) {}

  async write(e: ErrorLogEntry): Promise<void> {
    await this.prisma.$executeRaw`
      insert into error_log
        (request_id, environment, method, route, http_status, code, error_class, message, stack,
         duration_ms, user_id, entity_ref, payload)
      values (
        ${e.requestId}, ${e.environment}, ${e.method}, ${e.route}, ${e.httpStatus}::integer,
        ${e.code}, ${e.errorClass}, ${e.message}, ${e.stack}, ${e.durationMs}::integer,
        ${e.userId}, ${e.entityRef}, ${e.payload}::jsonb
      )`;
  }
}
