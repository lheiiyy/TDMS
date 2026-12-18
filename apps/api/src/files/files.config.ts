/** The file store settings (FS-25). Names only in errors, never a value. */
export interface FilesConfig {
  provider: 'off' | 'fake' | 'local';
  /** Absolute folder of the `local` provider; null otherwise. */
  root: string | null;
}

/**
 * FILE_STORE_PROVIDER: off (default), fake or local. FILE_STORE_ROOT (an absolute path) is required for
 * local. The local provider is refused when APP_ENV is not development or test, so a staging or production
 * host cannot keep private files on a disk that a redeploy erases (the object store is a later slice).
 */
export function filesConfigFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): FilesConfig {
  const provider = (env.FILE_STORE_PROVIDER?.trim() || 'off') as string;
  if (provider !== 'off' && provider !== 'fake' && provider !== 'local')
    throw new Error('File store settings refused: FILE_STORE_PROVIDER VALUE.');
  if (provider !== 'local') return { provider, root: null };
  const appEnv = env.APP_ENV?.trim() ?? '';
  if (appEnv !== 'development' && appEnv !== 'test')
    throw new Error('File store settings refused: FILE_STORE_PROVIDER APP_ENV.');
  const root = env.FILE_STORE_ROOT?.trim() ?? '';
  if (root === '' || !root.startsWith('/'))
    throw new Error('File store settings refused: FILE_STORE_ROOT REQUIRED.');
  return { provider, root };
}
