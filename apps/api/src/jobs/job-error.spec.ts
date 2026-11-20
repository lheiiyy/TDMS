import { errors } from '@tdms/shared';
import { buildJobErrorLogEntry, lastErrorOf } from './job-error.js';
import { JobHandlerRegistry } from './job-handler.registry.js';

describe('job error text (FS-13)', () => {
  it('last_error keeps the class only for an untyped error (its message may echo data)', () => {
    expect(lastErrorOf(new TypeError('value Juan 0917'))).toBe('TypeError');
    expect(lastErrorOf('a string')).toBe('String');
  });

  it('last_error keeps a typed AppError message, cut to 500 characters', () => {
    expect(lastErrorOf(errors.make('BUSY', 'Try later.'))).toBe('AppError: Try later.');
    expect(lastErrorOf(errors.make('BUSY', 'x'.repeat(900)))).toHaveLength(500);
  });

  it('the error_log row names the job, never copies its payload, and redacts', () => {
    const e = new Error('secret row value');
    const entry = buildJobErrorLogEntry({
      id: '42',
      type: 'test.echo',
      attempts: 3,
      thrown: e,
      environment: 'test',
    });
    expect(entry).toMatchObject({
      requestId: null,
      method: null,
      route: null,
      httpStatus: null,
      code: 'JOB_FAILED',
      errorClass: 'Error',
      message: null,
      entityRef: 'job:42',
      userId: null,
      payload: JSON.stringify({ job_type: 'test.echo', attempts: 3 }),
    });
    expect(JSON.stringify(entry)).not.toContain('secret row value');
  });

  it('a lease that ran out has no thrown error: class LeaseExpired, no message or stack', () => {
    expect(
      buildJobErrorLogEntry({
        id: '7',
        type: 'test.echo',
        attempts: 1,
        errorClass: 'LeaseExpired',
        environment: 'test',
      }),
    ).toMatchObject({ errorClass: 'LeaseExpired', message: null, stack: null });
  });
});

describe('JobHandlerRegistry', () => {
  it('refuses a bad type name and a second handler for the same type', () => {
    const r = new JobHandlerRegistry();
    const h = async (): Promise<void> => {};
    r.register('test.echo', h);
    expect(r.get('test.echo')).toBe(h);
    expect(r.get('test.none')).toBeUndefined();
    expect(() => r.register('test.echo', h)).toThrow(/already/);
    for (const bad of ['', 'Test', '1abc', 'a b', 'x'.repeat(65)])
      expect(() => r.register(bad, h)).toThrow(/Invalid/);
  });
});
