// FS-04: the API base URL for the web app, from the public build variable VITE_API_BASE_URL.
// A production build needs an https origin (no path, query or fragment); a development run may
// also use http://localhost or http://127.0.0.1. Messages name the variable, never its value.

const NAME = 'VITE_API_BASE_URL';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export class ApiBaseUrlError extends Error {
  constructor(reason: string) {
    super(`${NAME}: ${reason}`);
    this.name = 'ApiBaseUrlError';
  }
}

/** Pure check: returns the origin without a trailing slash, or throws ApiBaseUrlError. */
export function resolveApiBaseUrl(value: string | undefined, production: boolean): string {
  const raw = value?.trim() ?? '';
  if (raw === '') throw new ApiBaseUrlError('is missing or blank');

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ApiBaseUrlError('is not a valid URL');
  }

  const localHttp = !production && url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !localHttp) {
    throw new ApiBaseUrlError(
      production
        ? 'must be https in a production build'
        : 'must be https (or http://localhost in development)',
    );
  }
  if (
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    raw.includes('?') ||
    raw.includes('#')
  ) {
    throw new ApiBaseUrlError('must be the origin only, with no path, query or fragment');
  }
  if (url.username !== '' || url.password !== '') {
    throw new ApiBaseUrlError('must not carry a user name or password');
  }
  return url.origin;
}

/** The API base URL for this build, read from the build variable. */
export function apiBaseUrl(): string {
  return resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL, import.meta.env.PROD);
}
