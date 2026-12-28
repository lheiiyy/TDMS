/** The Cloudflare R2 settings (FS-40-FILESTORE). The two key fields are secret: never log this object. */
export interface R2Settings {
  /** The origin of the S3 API, for example `https://name.example`. */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** The file store settings (FS-25). Names only in errors, never a value. */
export type FilesConfig =
  | { provider: 'off' | 'fake'; root: null }
  /** `root`: the absolute folder of the `local` provider. */
  | { provider: 'local'; root: string }
  | { provider: 'r2'; root: null; r2: R2Settings };

type Env = Readonly<Record<string, string | undefined>>;

const PROVIDERS = ['off', 'fake', 'local', 'r2'] as const;
const LOCAL_ENVS = ['development', 'test'];
/** `production` stays refused here and in the start rule (PRODUCTION_REFUSED) until its own slice lifts both. */
const R2_ENVS = [...LOCAL_ENVS, 'staging'];
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

const refuse = (name: string, code: string): Error =>
  new Error(`File store settings refused: ${name} ${code}.`);

function required(env: Env, name: string): string {
  const value = env[name]?.trim() ?? '';
  if (value === '') throw refuse(name, 'REQUIRED');
  return value;
}

/** The endpoint as an origin only: no user, path, query or fragment. `http:` in development and test only. */
function endpointFrom(env: Env, appEnv: string): string {
  const name = 'FILE_STORE_R2_ENDPOINT';
  const value = required(env, name);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw refuse(name, 'FORMAT');
  }
  if (!['http:', 'https:'].includes(url.protocol) || value.toLowerCase() !== url.origin)
    throw refuse(name, 'FORMAT');
  if (url.protocol === 'http:' && !LOCAL_ENVS.includes(appEnv)) throw refuse(name, 'NOT_HTTPS');
  return url.origin;
}

/**
 * FILE_STORE_PROVIDER: off (default), fake, local or r2. FILE_STORE_ROOT (an absolute path) is required for
 * local. The local provider is refused when APP_ENV is not development or test, so a staging or production
 * host cannot keep private files on a disk that a redeploy erases. r2 (Cloudflare R2) needs the four
 * FILE_STORE_R2_ settings and is refused when APP_ENV is production, blank or unknown.
 */
export function filesConfigFromEnv(env: Env = process.env): FilesConfig {
  const text = env.FILE_STORE_PROVIDER?.trim() || 'off';
  const provider = PROVIDERS.find((p) => p === text);
  if (!provider) throw refuse('FILE_STORE_PROVIDER', 'VALUE');
  if (provider === 'off' || provider === 'fake') return { provider, root: null };

  const appEnv = env.APP_ENV?.trim() ?? '';
  if (!(provider === 'local' ? LOCAL_ENVS : R2_ENVS).includes(appEnv))
    throw refuse('FILE_STORE_PROVIDER', 'APP_ENV');
  if (provider === 'local') {
    const root = env.FILE_STORE_ROOT?.trim() ?? '';
    if (!root.startsWith('/')) throw refuse('FILE_STORE_ROOT', 'REQUIRED');
    return { provider, root };
  }

  const endpoint = endpointFrom(env, appEnv);
  const bucket = required(env, 'FILE_STORE_R2_BUCKET');
  if (!BUCKET.test(bucket)) throw refuse('FILE_STORE_R2_BUCKET', 'FORMAT');
  return {
    provider,
    root: null,
    r2: {
      endpoint,
      bucket,
      accessKeyId: required(env, 'FILE_STORE_R2_ACCESS_KEY_ID'),
      secretAccessKey: required(env, 'FILE_STORE_R2_SECRET_ACCESS_KEY'),
    },
  };
}
