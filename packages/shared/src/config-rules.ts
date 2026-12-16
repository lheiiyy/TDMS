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
/**
 * The mail settings (FS-17; plan docs/plan-fs-17.md, Architecture). Names only: no value is ever in the
 * repository. The MAIL_SMTP_* names are read by the SMTP adapter (FS-17 PR 2) and checked only when
 * MAIL_PROVIDER is smtp.
 */
export const MAIL_SETTINGS: readonly ConfigSetting[] = [
  {
    name: 'MAIL_PROVIDER',
    secret: false,
    description:
      'off (default; every send is refused), fake (in memory, no connection) or smtp (real send; refused when APP_ENV is test; opens no connection while MAIL_SEND_ENABLED is off).',
  },
  {
    name: 'MAIL_SEND_ENABLED',
    secret: false,
    description:
      'on or off (default off): the real-send gate. The SMTP adapter opens no connection while it is off. Only Leo turns it on.',
  },
  {
    name: 'MAIL_FROM_ADDRESS',
    secret: false,
    description: 'The sender address (one address; the interim D069 sender until CD-01).',
  },
  {
    name: 'MAIL_FROM_NAME',
    secret: false,
    description: 'The sender display name: one line, at most 100 characters.',
  },
  {
    name: 'MAIL_SMTP_HOST',
    secret: false,
    description: 'SMTP host. Required when MAIL_PROVIDER is smtp.',
  },
  {
    name: 'MAIL_SMTP_PORT',
    secret: false,
    description: 'SMTP port, 1 to 65535. Required when MAIL_PROVIDER is smtp.',
  },
  {
    name: 'MAIL_SMTP_USER',
    secret: false,
    description: 'SMTP user name. Set together with MAIL_SMTP_PASSWORD, or neither.',
  },
  {
    name: 'MAIL_SMTP_PASSWORD',
    secret: true,
    description: 'SMTP sign-in value. Only in the host settings page; set together with the user.',
  },
  {
    name: 'MAIL_SMTP_SECURE',
    secret: false,
    description:
      'on or off (default off): TLS from the first byte; off uses STARTTLS when offered.',
  },
  {
    name: 'APP_BASE_URL',
    secret: false,
    description:
      'The web origin used in mailed links, e.g. https://name.example (no path). Required when MAIL_PROVIDER is not off.',
  },
];

export const OPTIONAL_API_SETTINGS: readonly ConfigSetting[] = [
  {
    name: 'JOBS_WORKER_ENABLED',
    secret: false,
    description:
      'on or off (default off): run the job worker and scheduler inside the API process (FS-13).',
  },
  {
    name: 'TRUSTED_PROXY_HOPS',
    secret: false,
    description:
      'Whole number 0 to 2 (default 0): how many reverse proxies in front of the API append to X-Forwarded-For (FS-17). The reset limiter then keys on the client address, not the proxy. 0 uses the socket address.',
  },
  ...MAIL_SETTINGS,
];

export const MAIL_PROVIDERS = ['off', 'fake', 'smtp'] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];

/** The checked mail configuration (FS-17). */
export interface MailConfig {
  provider: MailProvider;
  /** MAIL_SEND_ENABLED=on. False when unset. */
  sendEnabled: boolean;
  fromAddress: string | null;
  fromName: string | null;
  /** The web origin of mailed links; never null when the provider is not off. */
  appBaseUrl: string | null;
  /** The SMTP connection settings; set only when the provider is smtp (FS-17 PR 2). */
  smtp: SmtpConfig | null;
}

/** The checked SMTP settings (FS-17 PR 2). `user` and `password` are both set or both null. */
export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string | null;
  password: string | null;
}

/** The checked configuration, ready for the API. */
export interface ApiConfig {
  appEnv: AppEnv;
  databaseUrl: string;
  webOrigin: string;
  port: number;
  /** JOBS_WORKER_ENABLED=on. False when unset. */
  jobsWorkerEnabled: boolean;
  /** TRUSTED_PROXY_HOPS: proxies in front of the API (0 to 2, default 0). FS-17. */
  trustedProxyHops: number;
  /** FS-17: the mail provider and its settings. */
  mail: MailConfig;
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

  // FS-17: optional; unset or blank means 0 (use the socket address).
  const hopsRaw = env['TRUSTED_PROXY_HOPS']?.trim() ?? '';
  let trustedProxyHops = 0;
  if (hopsRaw !== '') {
    if (/^[0-2]$/.test(hopsRaw)) trustedProxyHops = Number(hopsRaw);
    else add('TRUSTED_PROXY_HOPS', 'NOT_ALLOWED', 'must be 0, 1 or 2 (default 0).');
  }

  // FS-17: the mail settings, all optional.
  const mail = readMailConfig(env, appEnv);
  if (!mail.ok) problems.push(...mail.problems);

  if (
    problems.length > 0 ||
    !mail.ok ||
    appEnv === null ||
    databaseUrl === null ||
    webOrigin === null ||
    port === null
  )
    return { ok: false, problems };
  return {
    ok: true,
    config: {
      appEnv,
      databaseUrl,
      webOrigin,
      port,
      jobsWorkerEnabled,
      trustedProxyHops,
      mail: mail.config,
    },
  };
}

export type MailConfigResult =
  { ok: true; config: MailConfig } | { ok: false; problems: ConfigProblem[] };

const MAIL_ADDRESS_RE = /^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/;
const MAIL_FROM_NAME_MAX = 100;

/**
 * FS-17: the mail settings (plan docs/plan-fs-17.md, Architecture). `appEnv` is the checked APP_ENV, or
 * null when it is missing or refused (then the strict checks apply). Pure, and used by the startup check
 * and by the mail module, so both read the same values the same way. A problem names the setting, never
 * the value.
 * - MAIL_PROVIDER: off (default), fake or smtp. smtp is refused
 *   when APP_ENV is test, so tests and CI can never send.
 * - MAIL_SEND_ENABLED: on or off (default off), the real-send gate for the SMTP adapter.
 * - APP_BASE_URL: required unless the provider is off; a bare origin, https and not localhost outside
 *   development and test. MAIL_FROM_ADDRESS: one address. MAIL_FROM_NAME: one line, at most 100.
 */
export function readMailConfig(
  env: Readonly<Record<string, string | undefined>>,
  appEnv: string | null,
): MailConfigResult {
  const problems: ConfigProblem[] = [];
  const add = (name: string, code: string, message: string): void => {
    problems.push({ name, code, message: `${name}: ${message}` });
  };
  const opt = (name: string): string | null => {
    const raw = env[name]?.trim() ?? '';
    return raw === '' ? null : raw;
  };
  const relaxed = appEnv === 'development' || appEnv === 'test';

  const providerRaw = opt('MAIL_PROVIDER') ?? 'off';
  let provider: MailProvider = 'off';
  if (!(MAIL_PROVIDERS as readonly string[]).includes(providerRaw))
    add('MAIL_PROVIDER', 'NOT_ALLOWED', 'must be off, fake or smtp (default off).');
  else if (providerRaw === 'smtp' && appEnv === 'test')
    add('MAIL_PROVIDER', 'NOT_IN_TEST', 'smtp is never allowed when APP_ENV is test.');
  else provider = providerRaw as MailProvider;

  const sendRaw = opt('MAIL_SEND_ENABLED') ?? 'off';
  if (sendRaw !== 'on' && sendRaw !== 'off')
    add('MAIL_SEND_ENABLED', 'NOT_ALLOWED', 'must be on or off (default off).');

  const fromAddress = opt('MAIL_FROM_ADDRESS');
  if (fromAddress !== null && !MAIL_ADDRESS_RE.test(fromAddress))
    add('MAIL_FROM_ADDRESS', 'FORMAT', 'must be one email address.');

  const fromName = opt('MAIL_FROM_NAME');
  if (
    fromName !== null &&
    ([...fromName].length > MAIL_FROM_NAME_MAX || /[\r\n\u0000-\u001f\u007f]/.test(fromName))
  )
    add(
      'MAIL_FROM_NAME',
      'FORMAT',
      `must be one line of at most ${String(MAIL_FROM_NAME_MAX)} characters.`,
    );

  const appBaseUrl = opt('APP_BASE_URL');
  if (appBaseUrl === null) {
    if (provider !== 'off' && problems.every((p) => p.name !== 'MAIL_PROVIDER'))
      add('APP_BASE_URL', 'MISSING', 'is required when MAIL_PROVIDER is not off.');
  } else {
    const url = parseUrl(appBaseUrl);
    if (
      !url ||
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      url.origin !== appBaseUrl
    )
      add(
        'APP_BASE_URL',
        'FORMAT',
        'must be a bare origin such as https://name.example (no path or trailing slash).',
      );
    else if (!relaxed) {
      if (url.protocol !== 'https:')
        add('APP_BASE_URL', 'NOT_HTTPS', 'must use https outside development and test.');
      else if (isLocalHost(url.hostname))
        add('APP_BASE_URL', 'LOCALHOST', 'must not be localhost outside development and test.');
    }
  }

  // FS-17 PR 2: the SMTP settings, read and checked only when the provider is smtp.
  let smtp: SmtpConfig | null = null;
  if (provider === 'smtp') {
    if (fromAddress === null)
      add('MAIL_FROM_ADDRESS', 'MISSING', 'is required when MAIL_PROVIDER is smtp.');
    const host = opt('MAIL_SMTP_HOST');
    if (host === null) add('MAIL_SMTP_HOST', 'MISSING', 'is required when MAIL_PROVIDER is smtp.');
    else if (!/^[A-Za-z0-9.-]{1,253}$/.test(host))
      add(
        'MAIL_SMTP_HOST',
        'FORMAT',
        'must be a host name or an IPv4 address only (no scheme or port).',
      );
    const portRaw = opt('MAIL_SMTP_PORT');
    let port: number | null = null;
    if (portRaw === null)
      add('MAIL_SMTP_PORT', 'MISSING', 'is required when MAIL_PROVIDER is smtp.');
    else if (/^[0-9]{1,5}$/.test(portRaw) && Number(portRaw) >= 1 && Number(portRaw) <= 65535)
      port = Number(portRaw);
    else add('MAIL_SMTP_PORT', 'NOT_ALLOWED', 'must be a whole number from 1 to 65535.');
    const secureRaw = opt('MAIL_SMTP_SECURE') ?? 'off';
    if (secureRaw !== 'on' && secureRaw !== 'off')
      add('MAIL_SMTP_SECURE', 'NOT_ALLOWED', 'must be on or off (default off).');
    const user = opt('MAIL_SMTP_USER');
    const secretValue = opt('MAIL_SMTP_PASSWORD');
    if ((user === null) !== (secretValue === null))
      add(
        user === null ? 'MAIL_SMTP_USER' : 'MAIL_SMTP_PASSWORD',
        'MISSING',
        'must be set together with the other sign-in setting, or both left unset.',
      );
    if (host !== null && port !== null && problems.length === 0)
      smtp = { host, port, secure: secureRaw === 'on', user, password: secretValue };
  }

  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    config: { provider, sendEnabled: sendRaw === 'on', fromAddress, fromName, appBaseUrl, smtp },
  };
}
