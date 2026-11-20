import { loadConfigOrExit, type StartupIo } from './load-config.js';

// Placeholders only: no real host, password or ID.
const SECRET = 'placeholder-secret';
const STAGING = {
  APP_ENV: 'staging',
  DATABASE_URL: `postgresql://app:${SECRET}@ep-example.example.tech/tdms?sslmode=require`,
  WEB_ORIGIN: 'https://tdms-staging.example.dev',
  PORT: '10000',
};

class Exited extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
  }
}

function fakeIo(): StartupIo & { lines: string[] } {
  const lines: string[] = [];
  return {
    lines,
    write: (line) => {
      lines.push(line);
    },
    exit: (code) => {
      throw new Exited(code);
    },
  };
}

function exitCode(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof Exited) return e.code;
    throw e;
  }
  return undefined;
}

describe('loadConfigOrExit (FS-04 startup validation)', () => {
  it('returns the checked configuration when every setting is valid', () => {
    const io = fakeIo();
    expect(loadConfigOrExit(STAGING, io)).toEqual({
      appEnv: 'staging',
      databaseUrl: STAGING.DATABASE_URL,
      webOrigin: STAGING.WEB_ORIGIN,
      port: 10000,
      jobsWorkerEnabled: false,
    });
    expect(io.lines).toEqual([]);
  });

  it('exits 1 and names every missing setting when nothing is set', () => {
    const io = fakeIo();
    expect(exitCode(() => loadConfigOrExit({}, io))).toBe(1);
    const out = io.lines.join('\n');
    for (const name of ['APP_ENV', 'DATABASE_URL', 'WEB_ORIGIN', 'PORT'])
      expect(out).toContain(name);
  });

  it('exits 1 on a mismatch (staging with a pooled database host) and never prints the value', () => {
    const io = fakeIo();
    const env = {
      ...STAGING,
      DATABASE_URL: STAGING.DATABASE_URL.replace('ep-example.', 'ep-example-pooler.'),
    };
    expect(exitCode(() => loadConfigOrExit(env, io))).toBe(1);
    const out = io.lines.join('\n');
    expect(out).toContain('DATABASE_URL');
    expect(out).toContain('POOLED_HOST');
    for (const part of [SECRET, 'ep-example', 'example.tech', 'tdms-staging'])
      expect(out).not.toContain(part);
  });

  it('JOBS_WORKER_ENABLED=on turns the job worker on; a value other than on or off exits 1 without the value (FS-13)', () => {
    expect(
      loadConfigOrExit({ ...STAGING, JOBS_WORKER_ENABLED: 'on' }, fakeIo()).jobsWorkerEnabled,
    ).toBe(true);
    const io = fakeIo();
    expect(exitCode(() => loadConfigOrExit({ ...STAGING, JOBS_WORKER_ENABLED: 'maybe' }, io))).toBe(
      1,
    );
    const out = io.lines.join('\n');
    expect(out).toContain('JOBS_WORKER_ENABLED');
    expect(out).not.toContain('maybe');
  });

  it('exits 1 for production (refused until FS-40)', () => {
    const io = fakeIo();
    expect(exitCode(() => loadConfigOrExit({ ...STAGING, APP_ENV: 'production' }, io))).toBe(1);
    expect(io.lines.join('\n')).toContain('PRODUCTION_REFUSED');
  });
});
