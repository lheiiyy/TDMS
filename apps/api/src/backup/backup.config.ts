/** Injection token: the connection string the backup reads from (DATABASE_URL). Never logged, never returned. */
export const BACKUP_DATABASE_URL = Symbol('BACKUP_DATABASE_URL');

/** The database name inside a connection string, for the restore drill's refusal of the main database. */
export function databaseNameOf(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}

/** True when both strings point at the same host, port and database (the credentials do not matter). */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0']);
const hostKey = (h: string): string =>
  LOOPBACK.has(h.toLowerCase()) ? 'loopback' : h.toLowerCase();

export function sameDatabase(a: string, b: string): boolean {
  const x = new URL(a);
  const y = new URL(b);
  return (
    hostKey(x.hostname) === hostKey(y.hostname) &&
    (x.port || '5432') === (y.port || '5432') &&
    databaseNameOf(a) === databaseNameOf(b)
  );
}
