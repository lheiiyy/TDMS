import { errors } from '@tdms/shared';
import {
  buildErrorLogEntry,
  MESSAGE_MAX_CHARS,
  STACK_MAX_CHARS,
  STACK_MAX_FRAMES,
  trimStack,
} from './error-log-entry.js';

const base = {
  httpStatus: 500,
  requestId: 'req-entry-0001',
  method: 'POST',
  url: '/probe/fail?token=query-seed&mobile=09171234567',
  durationMs: 12,
  environment: 'test',
};

function stackOf(message: string, frames: number, frameWidth = 40): string {
  const lines = [`Error: ${message}`];
  for (let i = 0; i < frames; i++)
    lines.push(`    at fn${i} (/app/${'x'.repeat(frameWidth)}.js:1:1)`);
  return lines.join('\n');
}

describe('error_log entry (privacy rules)', () => {
  it('keeps the request id, method, status and environment; the route has no query string', () => {
    const e = buildErrorLogEntry({ ...base, thrown: new Error('x') });
    expect(e).toMatchObject({
      requestId: 'req-entry-0001',
      method: 'POST',
      httpStatus: 500,
      environment: 'test',
      durationMs: 12,
      route: '/probe/fail',
      userId: null,
      entityRef: null,
    });
    expect(JSON.stringify(e)).not.toContain('query-seed');
    expect(JSON.stringify(e)).not.toContain('09171234567');
  });

  it('stores no message for an error that is not an AppError (driver text can echo row values)', () => {
    const e = buildErrorLogEntry({
      ...base,
      thrown: new Error('duplicate key value (mobile)=(09171234567) for Juan Luna'),
    });
    expect(e.message).toBeNull();
    expect(e.errorClass).toBe('Error');
    expect(e.code).toBe('SERVER');
    expect(e.payload).toBeNull();
    expect(JSON.stringify(e)).not.toContain('09171234567');
    expect(JSON.stringify(e)).not.toContain('Juan Luna');
  });

  it('stores the AppError message, cut to 500 characters, and its code', () => {
    const e = buildErrorLogEntry({
      ...base,
      httpStatus: 409,
      thrown: errors.make('CONFLICT', 'm'.repeat(800)),
    });
    expect(e.message).toHaveLength(MESSAGE_MAX_CHARS);
    expect(e.code).toBe('CONFLICT');
    expect(e.errorClass).toBe('AppError');
  });

  it('a non-AppError 4xx has no code; the status and the error class tell what it was', () => {
    const notFound = Object.assign(new Error('Cannot GET /x'), {});
    expect(buildErrorLogEntry({ ...base, httpStatus: 404, thrown: notFound }).code).toBeNull();
  });

  it('redacts the AppError details with the FS-05 redact(): password, token and mobile never stored', () => {
    const thrown = errors.validation({
      password: 'P@ssw0rd-seed',
      token: 'tok-seed',
      mobile: '09171234567',
      position: 'POS-0001',
    });
    const e = buildErrorLogEntry({ ...base, httpStatus: 400, thrown });
    expect(e.payload).not.toBeNull();
    for (const seed of ['P@ssw0rd-seed', 'tok-seed', '09171234567']) {
      expect(e.payload).not.toContain(seed);
    }
    expect(JSON.parse(e.payload!)).toEqual({
      fields: {
        password: '[REDACTED]',
        token: '[REDACTED]',
        mobile: '[REDACTED]',
        position: 'POS-0001',
      },
    });
  });

  it('never stores a CONFLICT current record: free text such as remarks is dropped, row_version kept', () => {
    const thrown = errors.conflict({
      id: 'EMP-1',
      remarks: 'free text remark seed',
      row_version: 4,
    });
    const e = buildErrorLogEntry({ ...base, httpStatus: 409, thrown });
    expect(e.payload).not.toContain('free text remark seed');
    expect(JSON.parse(e.payload!)).toEqual({ row_version: 4 });
    const bare = errors.conflict({ remarks: 'only remarks seed' });
    expect(buildErrorLogEntry({ ...base, httpStatus: 409, thrown: bare }).payload).toBeNull();
  });

  it('a message line that starts with "at " is not taken as a stack frame', () => {
    const stack = trimStack('Error: x\nat leaked line\n    at fn (/app/a.js:1:2)');
    expect(stack).toBe('at fn (/app/a.js:1:2)');
  });

  it('caps the payload at 50,000 characters', () => {
    const thrown = errors.validation({ list: 'v'.repeat(60000) });
    const e = buildErrorLogEntry({ ...base, httpStatus: 400, thrown });
    expect(JSON.parse(e.payload!)).toEqual({ truncated: true });
  });
});

describe('error_log stack (frames only)', () => {
  it('drops the first line, which repeats the message, even when it spans several lines', () => {
    const stack = trimStack(stackOf('secret 09171234567\nsecond line Juan', 3));
    expect(stack).not.toContain('09171234567');
    expect(stack).not.toContain('Juan');
    expect(stack!.split('\n')).toHaveLength(3);
    expect(stack!.split('\n').every((l) => l.startsWith('at '))).toBe(true);
  });

  it('keeps at most 20 frames', () => {
    const stack = trimStack(stackOf('m', 50, 5));
    expect(stack!.split('\n')).toHaveLength(STACK_MAX_FRAMES);
  });

  it('keeps at most 2,000 characters, cut at a whole frame', () => {
    const stack = trimStack(stackOf('m', 20, 200));
    expect(stack!.length).toBeLessThanOrEqual(STACK_MAX_CHARS);
    expect(stack!.split('\n').every((l) => l.startsWith('at ') && l.endsWith('.js:1:1)'))).toBe(
      true,
    );
  });

  it('cuts a single frame longer than 2,000 characters; null when there is no stack', () => {
    expect(trimStack(stackOf('m', 1, 5000))).toHaveLength(STACK_MAX_CHARS);
    expect(trimStack(undefined)).toBeNull();
    expect(trimStack('Error: only a message')).toBeNull();
  });
});
