import type { LoggerService } from '@nestjs/common';
import { currentRequestId } from './request-context.js';
import { redact } from './redact.js';

type Level = 'log' | 'error' | 'warn' | 'debug' | 'verbose' | 'fatal';

const LEVEL_NAME: Record<Level, string> = {
  log: 'info',
  error: 'error',
  warn: 'warn',
  debug: 'debug',
  verbose: 'verbose',
  fatal: 'fatal',
};

/**
 * Writes one JSON line per call to stdout: { ts, level, msg, requestId, ...fields }.
 * Fields are redacted by key name before writing. Stack traces and free-text from the framework's
 * extra arguments are not written; only a string context and object fields are kept.
 */
export class JsonLogger implements LoggerService {
  write(level: Level, fields: Record<string, unknown>): void {
    const safe = redact(fields) as Record<string, unknown>;
    const requestId = (fields.requestId as string | undefined) ?? currentRequestId();
    const line: Record<string, unknown> = {
      ...safe,
      ts: new Date().toISOString(),
      level: LEVEL_NAME[level],
    };
    if (requestId !== undefined) line.requestId = requestId;
    process.stdout.write(`${JSON.stringify(line)}\n`);
  }

  private emit(level: Level, message: unknown, params: unknown[]): void {
    const fields: Record<string, unknown> = {};
    if (message !== null && typeof message === 'object' && !(message instanceof Error)) {
      Object.assign(fields, message);
    } else if (message instanceof Error) {
      fields.msg = 'error';
      fields.errorClass = message.constructor.name;
    } else {
      // Callers must pass constant messages: a plain string msg is NOT redacted (only keys are).
      fields.msg = String(message);
    }
    for (const p of params) {
      if (p !== null && typeof p === 'object' && !Array.isArray(p)) Object.assign(fields, p);
    }
    const context = [...params]
      .reverse()
      .find((p): p is string => typeof p === 'string' && !p.includes('\n'));
    if (context !== undefined && fields.context === undefined) fields.context = context;
    if (fields.msg === undefined) fields.msg = 'log';
    this.write(level, fields);
  }

  log(message: unknown, ...params: unknown[]): void {
    this.emit('log', message, params);
  }
  error(message: unknown, ...params: unknown[]): void {
    this.emit('error', message, params);
  }
  warn(message: unknown, ...params: unknown[]): void {
    this.emit('warn', message, params);
  }
  debug(message: unknown, ...params: unknown[]): void {
    this.emit('debug', message, params);
  }
  verbose(message: unknown, ...params: unknown[]): void {
    this.emit('verbose', message, params);
  }
  fatal(message: unknown, ...params: unknown[]): void {
    this.emit('fatal', message, params);
  }
}
