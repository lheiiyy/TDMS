// Startup configuration rule (FS-04 PR 1, plan decisions 1 and 3). Pure: the caller reads the
// environment and passes it in. A problem names the setting and the reason, never the value.

/** The values APP_ENV may take (the FS-09 SeedRunner uses the same names). */
export const APP_ENVS = ['development', 'test', 'staging', 'production'] as const;
export type AppEnv = (typeof APP_ENVS)[number];

/** One API setting. `secret` settings live only in the host's settings page, never in git. */
export interface ConfigSetting {
  readonly name: string;
  readonly secret: boolean;
  readonly description: string;
}

/**
 * The settings the API needs at start, in one place. Every one is required and has no default.
 * NODE_ENV is set by the image, not by the host; it is only read to refuse APP_ENV=development or
 * test when NODE_ENV=production (ENV_MISMATCH). VITE_API_BASE_URL belongs to the web build.
 */
export const API_SETTINGS: readonly ConfigSetting[] = [
  {
    name: 'APP_ENV',
    secret: false,
    description: 'Environment name: development, test or staging (production is refused).',
  },
  {
    name: 'DATABASE_URL',
    secret: true,
    description:
      'PostgreSQL connection string. Outside development and test: sslmode=require or sslmode=verify-full, not localhost, direct (not pooled) host.',
  },
  {
    name: 'WEB_ORIGIN',
    secret: false,
    description:
      'The one web origin allowed by CORS, e.g. https://name.example. Outside development and test: https, not localhost.',
  },
  { name: 'PORT', secret: false, description: 'Port to listen on, 1 to 65535.' },
];

/**
 * Optional API settings: each has a safe default when unset, and any value other than the allowed
 * ones refuses the start (FS-13).
 */
export const OPTIONAL_API_SETTINGS: readonly ConfigSetting[] = [
  {
    name: 'JOBS_WORKER_ENABLED',
    secret: false,
    description:
      'on or off (default off): run the job worker and scheduler inside the API process (FS-13).',
  },
];

/** The checked configuration, ready for the API. */
export interface ApiConfig {
  appEnv: AppEnv;
  databaseUrl: string;
  webOrigin: string;
  port: number;
  /** JOBS_WORKER_ENABLED=on. False when unset. */
  jobsWorkerEnabled: boolean;
}

/** A refused setting: its name, a code and a fixed message. Never the value. */
export interface ConfigProblem {
  name: string;
  code: string;
  message: string;
}

export type ConfigResult =
  { ok: true; config: ApiConfig } | { ok: false; problems: ConfigProblem[] };

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0']);

function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return LOCAL_HOSTS.has(h) || h.endsWith('.localhost');
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Checks the environment and returns the configuration or every problem found, in the order of
 * API_SETTINGS, then OPTIONAL_API_SETTINGS. Development and test may use a local database and an http origin; every other
 * APP_ENV value (including an unknown one) gets the strict checks, so the rule fails closed.
 */
export function validateConfig(env: Readonly<Record<string, string | undefined>>): ConfigResult {
  const problems: ConfigProblem[] = [];
  const add = (name: string, code: string, message: string): void => {
    problems.push({ name, code, message: `${name}: ${message}` });
  };
  const read = (name: string): string | null => {
    const raw = env[name];
    if (raw === undefined || raw.trim() === '') {
      add(name, 'MISSING', 'is missing or blank. Set it in the host settings.');
      return null;
    }
    return raw.trim();
  };

  const appEnvRaw = read('APP_ENV');
  let appEnv: AppEnv | null = null;
  if (appEnvRaw !== null) {
    if (!(APP_ENVS as readonly string[]).includes(appEnvRaw))
      add('APP_ENV', 'NOT_ALLOWED', `must be one of ${APP_ENVS.join(', ')}.`);
    else if (appEnvRaw === 'production')
      add('APP_ENV', 'PRODUCTION_REFUSED', 'production is not available yet (FS-40).');
    else if (
      (appEnvRaw === 'development' || appEnvRaw === 'test') &&
      env['NODE_ENV']?.trim() === 'production'
    )
      add(
        'APP_ENV',
        'ENV_MISMATCH',
        'must not be development or test when NODE_ENV is production (the image sets it).',
      );
    else appEnv = appEnvRaw as AppEnv;
  }
  const relaxed = appEnv === 'development' || appEnv === 'test';

  const databaseUrl = read('DATABASE_URL');
  if (databaseUrl !== null) {
    const url = parseUrl(databaseUrl);
    if (!url || (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') || !url.hostname)
      add('DATABASE_URL', 'FORMAT', 'must be a postgresql:// connection string.');
    else if (!relaxed) {
      const sslmode = url.searchParams.get('sslmode');
      if (sslmode !== 'require' && sslmode !== 'verify-full')
        add(
          'DATABASE_URL',
          'SSL_REQUIRED',
          'must carry sslmode=require or sslmode=verify-full outside development and test.',
        );
      if (isLocalHost(url.hostname))
        add(
          'DATABASE_URL',
          'LOCALHOST',
          'must not point at localhost outside development and test.',
        );
      if (url.hostname.toLowerCase().includes('-pooler'))
        add(
          'DATABASE_URL',
          'POOLED_HOST',
          'must be the direct (not pooled) connection string; the migration runner needs a session lock.',
        );
    }
  }

  const webOrigin = read('WEB_ORIGIN');
  if (webOrigin !== null) {
    const url = parseUrl(webOrigin);
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== webOrigin)
      add(
        'WEB_ORIGIN',
        'FORMAT',
        'must be a bare origin such as https://name.example (no path or trailing slash).',
      );
    else if (!relaxed) {
      if (url.protocol !== 'https:')
        add('WEB_ORIGIN', 'NOT_HTTPS', 'must use https outside development and test.');
      else if (isLocalHost(url.hostname))
        add('WEB_ORIGIN', 'LOCALHOST', 'must not be localhost outside development and test.');
    }
  }

  const portRaw = read('PORT');
  let port: number | null = null;
  if (portRaw !== null) {
    const n = /^[0-9]{1,5}$/.test(portRaw) ? Number(portRaw) : NaN;
    if (Number.isInteger(n) && n >= 1 && n <= 65535) port = n;
    else add('PORT', 'NOT_ALLOWED', 'must be a whole number from 1 to 65535.');
  }

  // FS-13: optional; unset or blank means off. Only the exact words on and off are accepted.
  const jobsRaw = env['JOBS_WORKER_ENABLED']?.trim() ?? '';
  let jobsWorkerEnabled = false;
  if (jobsRaw === 'on') jobsWorkerEnabled = true;
  else if (jobsRaw !== '' && jobsRaw !== 'off')
    add('JOBS_WORKER_ENABLED', 'NOT_ALLOWED', 'must be on or off (default off).');

  if (
    problems.length > 0 ||
    appEnv === null ||
    databaseUrl === null ||
    webOrigin === null ||
    port === null
  )
    return { ok: false, problems };
  return { ok: true, config: { appEnv, databaseUrl, webOrigin, port, jobsWorkerEnabled } };
}
