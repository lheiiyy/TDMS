// FS-04 PR 1: startup configuration rule (plan decisions 1 and 3, Leo's "-pooler" correction).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  API_SETTINGS,
  MAIL_SETTINGS,
  OPTIONAL_API_SETTINGS,
  readMailConfig,
  validateConfig,
  type ConfigProblem,
} from './config-rules.js';

// Placeholders only: no real host, password or ID.
const STAGING_DB =
  'postgresql://app:placeholder-secret@ep-example.ap-southeast-1.example.tech/tdms?sslmode=require';
const STAGING: Record<string, string> = {
  APP_ENV: 'staging',
  DATABASE_URL: STAGING_DB,
  WEB_ORIGIN: 'https://tdms-staging.example.dev',
  PORT: '10000',
};
const DEV: Record<string, string> = {
  APP_ENV: 'development',
  DATABASE_URL: 'postgresql://tdms:placeholder-local@localhost:5432/tdms',
  WEB_ORIGIN: 'http://localhost:5173',
  PORT: '3000',
};

function problems(env: Record<string, string | undefined>): ConfigProblem[] {
  const r = validateConfig(env);
  return r.ok ? [] : r.problems;
}
function codes(env: Record<string, string | undefined>): string[] {
  return problems(env).map((p) => `${p.name}:${p.code}`);
}

test('the list of settings is defined once: APP_ENV, DATABASE_URL, WEB_ORIGIN, PORT', () => {
  assert.deepEqual(
    API_SETTINGS.map((s) => s.name),
    ['APP_ENV', 'DATABASE_URL', 'WEB_ORIGIN', 'PORT'],
  );
  assert.equal(API_SETTINGS.find((s) => s.name === 'DATABASE_URL')?.secret, true);
});

test('a valid staging and a valid development configuration are accepted', () => {
  const s = validateConfig(STAGING);
  assert.equal(s.ok, true);
  if (s.ok)
    assert.deepEqual(s.config, {
      appEnv: 'staging',
      databaseUrl: STAGING_DB,
      webOrigin: 'https://tdms-staging.example.dev',
      port: 10000,
      jobsWorkerEnabled: false,
      trustedProxyHops: 0,
      mail: {
        provider: 'off',
        sendEnabled: false,
        fromAddress: null,
        fromName: null,
        appBaseUrl: null,
        smtp: null,
      },
    });
  assert.equal(validateConfig(DEV).ok, true);
  assert.equal(validateConfig({ ...DEV, APP_ENV: 'test' }).ok, true);
});

test('every missing setting is named, with no default', () => {
  assert.deepEqual(codes({}), [
    'APP_ENV:MISSING',
    'DATABASE_URL:MISSING',
    'WEB_ORIGIN:MISSING',
    'PORT:MISSING',
  ]);
});

test('a blank setting counts as missing', () => {
  for (const name of ['APP_ENV', 'DATABASE_URL', 'WEB_ORIGIN', 'PORT'])
    assert.deepEqual(codes({ ...STAGING, [name]: '   ' }), [`${name}:MISSING`]);
});

test('APP_ENV must be one of development, test, staging, production', () => {
  for (const bad of ['Staging', 'prod', 'dev', 'local'])
    assert.deepEqual(codes({ ...STAGING, APP_ENV: bad }), ['APP_ENV:NOT_ALLOWED']);
});

test('APP_ENV=production is refused in this slice (no production until FS-40)', () => {
  assert.deepEqual(codes({ ...STAGING, APP_ENV: 'production' }), ['APP_ENV:PRODUCTION_REFUSED']);
});

test('NODE_ENV=production (set by the image) refuses APP_ENV=development or test', () => {
  for (const appEnv of ['development', 'test']) {
    const ps = problems({ ...DEV, APP_ENV: appEnv, NODE_ENV: 'production' });
    assert.equal(ps[0]?.name, 'APP_ENV');
    assert.equal(ps[0]?.code, 'ENV_MISMATCH');
    // The relaxed checks no longer apply, so the local database and http origin are refused too.
    assert.deepEqual(
      ps.map((p) => `${p.name}:${p.code}`),
      [
        'APP_ENV:ENV_MISMATCH',
        'DATABASE_URL:SSL_REQUIRED',
        'DATABASE_URL:LOCALHOST',
        'WEB_ORIGIN:NOT_HTTPS',
      ],
    );
  }
  assert.equal(validateConfig({ ...STAGING, NODE_ENV: 'production' }).ok, true);
  assert.equal(validateConfig({ ...DEV, NODE_ENV: 'development' }).ok, true);
  assert.equal(validateConfig({ ...DEV, APP_ENV: 'test', NODE_ENV: 'test' }).ok, true);
});

test('DATABASE_URL must be a postgres URL', () => {
  for (const bad of ['not a url', 'mysql://u:p@db.example.tech/x?sslmode=require', 'http://x'])
    assert.deepEqual(codes({ ...STAGING, DATABASE_URL: bad }), ['DATABASE_URL:FORMAT']);
  assert.equal(
    validateConfig({ ...STAGING, DATABASE_URL: STAGING_DB.replace('postgresql:', 'postgres:') }).ok,
    true,
  );
});

test('outside development and test, DATABASE_URL needs sslmode=require or sslmode=verify-full (FS-04-SSL)', () => {
  assert.equal(
    validateConfig({
      ...STAGING,
      DATABASE_URL: STAGING_DB.replace('sslmode=require', 'sslmode=verify-full'),
    }).ok,
    true,
  );
  for (const url of [
    STAGING_DB.replace('?sslmode=require', ''),
    STAGING_DB.replace('sslmode=require', 'sslmode=prefer'),
    STAGING_DB.replace('sslmode=require', 'sslmode=disable'),
    STAGING_DB.replace('sslmode=require', 'sslmode=allow'),
    STAGING_DB.replace('sslmode=require', 'sslmode=verify-ca'),
    STAGING_DB.replace('sslmode=require', 'sslmode=VERIFY-FULL'),
  ])
    assert.deepEqual(codes({ ...STAGING, DATABASE_URL: url }), ['DATABASE_URL:SSL_REQUIRED']);
  // verify-full does not relax the other DATABASE_URL rules.
  const full = STAGING_DB.replace('sslmode=require', 'sslmode=verify-full');
  assert.deepEqual(
    codes({ ...STAGING, DATABASE_URL: full.replace('ep-example.', 'ep-example-pooler.') }),
    ['DATABASE_URL:POOLED_HOST'],
  );
  assert.deepEqual(
    codes({
      ...STAGING,
      DATABASE_URL: 'postgresql://u:p@localhost:5432/tdms?sslmode=verify-full',
    }),
    ['DATABASE_URL:LOCALHOST'],
  );
  assert.deepEqual(
    codes({ ...STAGING, DATABASE_URL: 'mysql://u:p@db.example.tech/x?sslmode=verify-full' }),
    ['DATABASE_URL:FORMAT'],
  );
  // Development and test may use a local database without TLS.
  assert.equal(validateConfig(DEV).ok, true);
});

test('outside development and test, DATABASE_URL must not point at localhost', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]'])
    assert.deepEqual(
      codes({
        ...STAGING,
        DATABASE_URL: `postgresql://u:p@${host}:5432/tdms?sslmode=require`,
      }),
      ['DATABASE_URL:LOCALHOST'],
    );
});

test('outside development and test, DATABASE_URL must be the direct (not pooled) host', () => {
  // tools/migrate.mjs takes a session advisory lock, which a transaction-mode pooler does not keep.
  assert.deepEqual(
    codes({
      ...STAGING,
      DATABASE_URL: STAGING_DB.replace('ep-example.', 'ep-example-pooler.'),
    }),
    ['DATABASE_URL:POOLED_HOST'],
  );
  assert.equal(
    validateConfig({
      ...DEV,
      DATABASE_URL: 'postgresql://u:p@db-pooler.local.test:5432/tdms',
    }).ok,
    true,
  );
});

test('WEB_ORIGIN must be a bare origin (no path, query or trailing slash)', () => {
  for (const bad of [
    'tdms-staging.example.dev',
    'https://tdms-staging.example.dev/',
    'https://tdms-staging.example.dev/app',
    'https://tdms-staging.example.dev?x=1',
    'ftp://tdms-staging.example.dev',
    'https://user@tdms-staging.example.dev',
  ])
    assert.deepEqual(codes({ ...STAGING, WEB_ORIGIN: bad }), ['WEB_ORIGIN:FORMAT'], bad);
});

test('outside development and test, WEB_ORIGIN must be https and not localhost', () => {
  assert.deepEqual(codes({ ...STAGING, WEB_ORIGIN: 'http://tdms-staging.example.dev' }), [
    'WEB_ORIGIN:NOT_HTTPS',
  ]);
  assert.deepEqual(codes({ ...STAGING, WEB_ORIGIN: 'https://localhost:5173' }), [
    'WEB_ORIGIN:LOCALHOST',
  ]);
  assert.equal(validateConfig({ ...DEV, WEB_ORIGIN: 'http://localhost:5173' }).ok, true);
});

test('PORT must be a whole number from 1 to 65535', () => {
  for (const bad of ['0', '65536', '-1', '3000.5', '3e3', 'abc', '08080x'])
    assert.deepEqual(codes({ ...STAGING, PORT: bad }), ['PORT:NOT_ALLOWED'], bad);
  for (const ok of ['1', '80', '65535'])
    assert.equal(validateConfig({ ...STAGING, PORT: ok }).ok, true, ok);
});

test('several problems are all reported, in the order of the settings list', () => {
  assert.deepEqual(
    codes({ APP_ENV: 'staging', DATABASE_URL: 'postgresql://u:p@localhost/x', PORT: 'x' }),
    [
      'DATABASE_URL:SSL_REQUIRED',
      'DATABASE_URL:LOCALHOST',
      'WEB_ORIGIN:MISSING',
      'PORT:NOT_ALLOWED',
    ],
  );
});

test('no message ever contains a value (secret or not)', () => {
  const secretParts = ['placeholder-secret', 'ep-example', 'example.tech', 'app:', 'tdms-staging'];
  const cases: Record<string, string | undefined>[] = [
    { ...STAGING, APP_ENV: 'placeholder-secret' },
    { ...STAGING, DATABASE_URL: 'placeholder-secret' },
    { ...STAGING, DATABASE_URL: STAGING_DB.replace('?sslmode=require', '') },
    { ...STAGING, DATABASE_URL: STAGING_DB.replace('ep-example.', 'ep-example-pooler.') },
    { ...STAGING, DATABASE_URL: 'postgresql://app:placeholder-secret@localhost/x?sslmode=require' },
    { ...STAGING, WEB_ORIGIN: 'https://tdms-staging.example.dev/placeholder-secret' },
    { ...STAGING, WEB_ORIGIN: 'http://tdms-staging.example.dev' },
    { ...STAGING, PORT: 'placeholder-secret' },
  ];
  for (const env of cases) {
    const ps = problems(env);
    assert.ok(ps.length > 0);
    for (const p of ps) {
      const text = JSON.stringify(p);
      for (const part of secretParts) assert.ok(!text.includes(part), `${text} leaks ${part}`);
    }
  }
});

// FS-13: the job worker switch (plan task 4, decision 3).
test('JOBS_WORKER_ENABLED is optional: unset, blank or off is off; on is on', () => {
  assert.equal(OPTIONAL_API_SETTINGS[0]?.name, 'JOBS_WORKER_ENABLED');
  const enabled = (value: string | undefined): boolean | null => {
    const r = validateConfig({ ...STAGING, JOBS_WORKER_ENABLED: value });
    return r.ok ? r.config.jobsWorkerEnabled : null;
  };
  assert.equal(enabled(undefined), false);
  assert.equal(enabled(''), false);
  assert.equal(enabled('off'), false);
  assert.equal(enabled(' off '), false);
  assert.equal(enabled('on'), true);
  assert.equal(enabled(' on '), true);
});

test('any other JOBS_WORKER_ENABLED value refuses the start, naming the setting but never the value', () => {
  for (const bad of ['true', 'ON', 'yes', '1', 'enabled', 'placeholder-secret']) {
    const ps = problems({ ...STAGING, JOBS_WORKER_ENABLED: bad });
    assert.deepEqual(
      ps.map((p) => `${p.name}:${p.code}`),
      ['JOBS_WORKER_ENABLED:NOT_ALLOWED'],
      bad,
    );
    assert.ok(!JSON.stringify(ps).includes(bad), `leaks ${bad}`);
  }
});

// FS-17 PR 1: the mail settings (plan task 3). Placeholders only: no real address or host.
const OFF = {
  provider: 'off',
  sendEnabled: false,
  fromAddress: null,
  fromName: null,
  appBaseUrl: null,
  smtp: null,
};

test('mail settings are named once; only the SMTP password is secret; every one is optional', () => {
  assert.deepEqual(
    MAIL_SETTINGS.map((s) => s.name),
    [
      'MAIL_PROVIDER',
      'MAIL_SEND_ENABLED',
      'MAIL_FROM_ADDRESS',
      'MAIL_FROM_NAME',
      'MAIL_SMTP_HOST',
      'MAIL_SMTP_PORT',
      'MAIL_SMTP_USER',
      'MAIL_SMTP_PASSWORD',
      'MAIL_SMTP_SECURE',
      'APP_BASE_URL',
    ],
  );
  assert.deepEqual(
    MAIL_SETTINGS.filter((s) => s.secret).map((s) => s.name),
    ['MAIL_SMTP_PASSWORD'],
  );
  assert.deepEqual(
    OPTIONAL_API_SETTINGS.map((s) => s.name),
    ['JOBS_WORKER_ENABLED', 'TRUSTED_PROXY_HOPS', ...MAIL_SETTINGS.map((s) => s.name)],
  );
});

test('MAIL_PROVIDER unset, blank or off is off: a send is refused and nothing else is needed', () => {
  for (const value of [undefined, '', ' off ', 'off']) {
    const r = validateConfig({ ...STAGING, MAIL_PROVIDER: value });
    assert.ok(r.ok, String(value));
    if (r.ok) assert.deepEqual(r.config.mail, OFF);
  }
  assert.deepEqual(readMailConfig({}, 'test'), { ok: true, config: OFF });
});

test('MAIL_PROVIDER=fake needs APP_BASE_URL (a bare origin); it opens no connection', () => {
  assert.deepEqual(codes({ ...DEV, MAIL_PROVIDER: 'fake' }), ['APP_BASE_URL:MISSING']);
  const r = validateConfig({
    ...DEV,
    MAIL_PROVIDER: 'fake',
    APP_BASE_URL: 'http://localhost:5173',
    MAIL_FROM_ADDRESS: 'sender@example.test',
    MAIL_FROM_NAME: 'TDMS',
  });
  assert.ok(r.ok);
  if (r.ok)
    assert.deepEqual(r.config.mail, {
      provider: 'fake',
      sendEnabled: false,
      fromAddress: 'sender@example.test',
      fromName: 'TDMS',
      appBaseUrl: 'http://localhost:5173',
      smtp: null,
    });
});

test('APP_BASE_URL: a bare origin; https and not localhost outside development and test', () => {
  const fake = { ...STAGING, MAIL_PROVIDER: 'fake' };
  assert.equal(
    validateConfig({ ...fake, APP_BASE_URL: 'https://tdms-staging.example.dev' }).ok,
    true,
  );
  assert.deepEqual(codes({ ...fake, APP_BASE_URL: 'https://tdms-staging.example.dev/' }), [
    'APP_BASE_URL:FORMAT',
  ]);
  assert.deepEqual(codes({ ...fake, APP_BASE_URL: 'http://tdms-staging.example.dev' }), [
    'APP_BASE_URL:NOT_HTTPS',
  ]);
  assert.deepEqual(codes({ ...fake, APP_BASE_URL: 'https://localhost' }), [
    'APP_BASE_URL:LOCALHOST',
  ]);
  // checked when present, even with the provider off
  assert.deepEqual(codes({ ...STAGING, APP_BASE_URL: 'not a url' }), ['APP_BASE_URL:FORMAT']);
});

const SMTP_OK = {
  ...STAGING,
  MAIL_PROVIDER: 'smtp',
  APP_BASE_URL: 'https://tdms-staging.example.dev',
  MAIL_FROM_ADDRESS: 'sender@example.test',
  MAIL_SMTP_HOST: 'smtp.example.test',
  MAIL_SMTP_PORT: '587',
};

test('MAIL_PROVIDER=smtp needs the sender, host and port; sign-in values come as a pair; send stays off', () => {
  const r = validateConfig(SMTP_OK);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.config.mail.sendEnabled, false);
    assert.deepEqual(r.config.mail.smtp, {
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      user: null,
      password: null,
    });
  }
  assert.deepEqual(
    codes({ ...STAGING, APP_BASE_URL: SMTP_OK.APP_BASE_URL, MAIL_PROVIDER: 'smtp' }),
    ['MAIL_FROM_ADDRESS:MISSING', 'MAIL_SMTP_HOST:MISSING', 'MAIL_SMTP_PORT:MISSING'],
  );
  assert.deepEqual(codes({ ...SMTP_OK, MAIL_SMTP_PORT: '70000' }), ['MAIL_SMTP_PORT:NOT_ALLOWED']);
  assert.deepEqual(codes({ ...SMTP_OK, MAIL_SMTP_HOST: 'smtp://x:25' }), ['MAIL_SMTP_HOST:FORMAT']);
  assert.deepEqual(codes({ ...SMTP_OK, MAIL_SMTP_HOST: '[::1]' }), ['MAIL_SMTP_HOST:FORMAT']);
  assert.equal(
    problems({ ...SMTP_OK, MAIL_SMTP_HOST: 'smtp://x:25' })[0]?.message,
    'MAIL_SMTP_HOST: must be a host name or an IPv4 address only (no scheme or port).',
  );
  assert.deepEqual(codes({ ...SMTP_OK, MAIL_SMTP_SECURE: 'yes' }), [
    'MAIL_SMTP_SECURE:NOT_ALLOWED',
  ]);
  assert.deepEqual(codes({ ...SMTP_OK, MAIL_SMTP_USER: 'someone' }), [
    'MAIL_SMTP_PASSWORD:MISSING',
  ]);
  const both = validateConfig({
    ...SMTP_OK,
    MAIL_SMTP_USER: 'someone',
    MAIL_SMTP_PASSWORD: 'placeholder-value',
    MAIL_SMTP_SECURE: 'on',
    MAIL_SEND_ENABLED: 'on',
  });
  assert.equal(both.ok, true);
  if (both.ok) {
    assert.equal(both.config.mail.sendEnabled, true);
    assert.equal(both.config.mail.smtp?.secure, true);
  }
  // the SMTP names are not checked for the other providers
  assert.equal(validateConfig({ ...STAGING, MAIL_SMTP_PORT: 'junk' }).ok, true);
});

test('TRUSTED_PROXY_HOPS is 0 to 2, default 0, and a bad value names the setting only', () => {
  const hops = (v: string | undefined) => {
    const r = validateConfig(v === undefined ? STAGING : { ...STAGING, TRUSTED_PROXY_HOPS: v });
    return r.ok ? r.config.trustedProxyHops : r.problems.map((p) => p.name + ':' + p.code);
  };
  assert.equal(hops(undefined), 0);
  assert.equal(hops(' '), 0);
  assert.equal(hops('1'), 1);
  assert.equal(hops('2'), 2);
  for (const bad of ['3', '-1', 'one', '1.5'])
    assert.deepEqual(hops(bad), ['TRUSTED_PROXY_HOPS:NOT_ALLOWED']);
});

test('MAIL_PROVIDER=smtp is always refused when APP_ENV is test', () => {
  assert.deepEqual(codes({ ...DEV, APP_ENV: 'test', MAIL_PROVIDER: 'smtp' }), [
    'MAIL_PROVIDER:NOT_IN_TEST',
  ]);
});

test('MAIL_PROVIDER and MAIL_SEND_ENABLED accept only their exact words', () => {
  for (const bad of ['FAKE', 'mailgun', 'on', 'placeholder-secret'])
    assert.deepEqual(codes({ ...STAGING, MAIL_PROVIDER: bad }), ['MAIL_PROVIDER:NOT_ALLOWED'], bad);
  for (const bad of ['true', 'ON', 'yes', 'placeholder-secret'])
    assert.deepEqual(
      codes({ ...STAGING, MAIL_SEND_ENABLED: bad }),
      ['MAIL_SEND_ENABLED:NOT_ALLOWED'],
      bad,
    );
  const r = validateConfig({ ...STAGING, MAIL_SEND_ENABLED: 'on' });
  assert.ok(r.ok && r.config.mail.sendEnabled);
});

test('MAIL_FROM_ADDRESS must be one address; MAIL_FROM_NAME one line of at most 100 characters', () => {
  for (const bad of ['nobody', 'a@b', 'a@b.test, c@d.test', 'a@b.test\nBcc: c@d.test'])
    assert.deepEqual(
      codes({ ...STAGING, MAIL_FROM_ADDRESS: bad }),
      ['MAIL_FROM_ADDRESS:FORMAT'],
      bad,
    );
  for (const bad of ['TDMS\r\nBcc: x@y.test', 'x'.repeat(101)])
    assert.deepEqual(codes({ ...STAGING, MAIL_FROM_NAME: bad }), ['MAIL_FROM_NAME:FORMAT']);
});

test('a mail problem never contains the value', () => {
  const hidden = 'placeholder-secret';
  const cases: Record<string, string>[] = [
    { MAIL_PROVIDER: hidden },
    { MAIL_SEND_ENABLED: hidden },
    { MAIL_FROM_ADDRESS: hidden },
    { MAIL_FROM_NAME: hidden.repeat(10) },
    { MAIL_PROVIDER: 'fake', APP_BASE_URL: `https://${hidden}.example.dev/x` },
  ];
  for (const extra of cases) {
    const ps = problems({ ...STAGING, ...extra });
    assert.ok(ps.length > 0, JSON.stringify(Object.keys(extra)));
    for (const p of ps) assert.ok(!JSON.stringify(p).includes(hidden), JSON.stringify(p));
  }
});
