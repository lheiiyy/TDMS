import { errors } from '@tdms/shared';
import {
  buildErrorLogEntry,
  MESSAGE_MAX_CHARS,
  PAYLOAD_MAX_CHARS,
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

  it('keeps only field names and field codes from a validation error: values and messages never stored', () => {
    const thrown = errors.validation([
      { path: 'mobile', code: 'FORMAT', message: 'Bad 09171234567', value: '09171234567' },
      { path: 'password', code: 'REQUIRED', message: 'P@ssw0rd-seed' },
      { path: 'position', code: 'UNKNOWN_FIELD', message: 'Unknown field.', token: 'tok-seed' },
    ]);
    const e = buildErrorLogEntry({ ...base, httpStatus: 400, thrown });
    for (const seed of ['P@ssw0rd-seed', 'tok-seed', '09171234567', 'Bad', 'Unknown field.']) {
      expect(e.payload).not.toContain(seed);
    }
    expect(JSON.parse(e.payload!)).toEqual({
      fields: [
        { path: 'mobile', code: 'FORMAT' },
        { path: 'password', code: 'REQUIRED' },
        { path: 'position', code: 'UNKNOWN_FIELD' },
      ],
    });
  });

  it('an object-shaped field list keeps the field names only: password, token and mobile values never stored', () => {
    const thrown = errors.validation({
      password: 'P@ssw0rd-seed',
      token: 'tok-seed',
      mobile: '09171234567',
      position: 'POS-0001',
    });
    const e = buildErrorLogEntry({ ...base, httpStatus: 400, thrown });
    for (const seed of ['P@ssw0rd-seed', 'tok-seed', '09171234567', 'POS-0001']) {
      expect(e.payload).not.toContain(seed);
    }
    expect(JSON.parse(e.payload!)).toEqual({
      fields: [
        { path: 'password', code: null },
        { path: 'token', code: null },
        { path: 'mobile', code: null },
        { path: 'position', code: null },
      ],
    });
  });

  it('drops an unknown detail key: a mobile number under it is not stored', () => {
    const thrown = new errors.AppError('BLOCKED_BY_RULE', 'Blocked.', {
      rule_id: 'RULE-065',
      contact: '09171234567',
      note: { reach_at: '+63 917 123 4567' },
    });
    const e = buildErrorLogEntry({ ...base, httpStatus: 409, thrown });
    expect(e.payload).not.toContain('09171234567');
    expect(e.payload).not.toContain('917 123 4567');
    expect(JSON.parse(e.payload!)).toEqual({ rule_id: 'RULE-065' });
    const onlyUnknown = new errors.AppError('SERVER', 'x', { contact: '09171234567' });
    expect(buildErrorLogEntry({ ...base, thrown: onlyUnknown }).payload).toBeNull();
  });

  it('keeps entity and record IDs only when they are valid registry IDs', () => {
    const thrown = new errors.AppError('NOT_FOUND', 'x', {
      entity_id: 'AUD-000001',
      record_id: 'Juan Luna 09171234567',
    });
    const e = buildErrorLogEntry({ ...base, httpStatus: 409, thrown });
    expect(JSON.parse(e.payload!)).toEqual({ entity_id: 'AUD-000001' });
  });

  it('a CONFLICT current record holding a name, mobile and birth date leaves only its row_version', () => {
    const thrown = errors.conflict({
      id: 'EMP-1',
      full_name: 'Juan Luna',
      first_name: 'Juan',
      mobile: '09171234567',
      birth_date: '1990-05-17',
      remarks: 'free text remark seed',
      row_version: 4,
    });
    const e = buildErrorLogEntry({ ...base, httpStatus: 409, thrown });
    for (const seed of ['Juan', 'Luna', '09171234567', '1990-05-17', 'free text remark seed']) {
      expect(e.payload).not.toContain(seed);
    }
    expect(JSON.parse(e.payload!)).toEqual({ row_version: 4 });
    const bare = errors.conflict({ remarks: 'only remarks seed' });
    expect(buildErrorLogEntry({ ...base, httpStatus: 409, thrown: bare }).payload).toBeNull();
  });

  it('a message line that starts with "at " is not taken as a stack frame', () => {
    const stack = trimStack('Error: x\nat leaked line\n    at fn (/app/a.js:1:2)');
    expect(stack).toBe('at fn (/app/a.js:1:2)');
  });

  it('keeps the payload small: a 60,000-character value is dropped and at most 50 fields are kept', () => {
    const big = buildErrorLogEntry({
      ...base,
      httpStatus: 400,
      thrown: errors.validation({ list: 'v'.repeat(60000) }),
    });
    expect(JSON.parse(big.payload!)).toEqual({ fields: [{ path: 'list', code: null }] });
    const many = Array.from({ length: 80 }, (_, i) => ({ path: `f${i}`, code: 'REQUIRED' }));
    const e = buildErrorLogEntry({ ...base, httpStatus: 400, thrown: errors.validation(many) });
    expect((JSON.parse(e.payload!) as { fields: unknown[] }).fields).toHaveLength(50);
    expect(e.payload!.length).toBeLessThan(PAYLOAD_MAX_CHARS);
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
