/** Injection token: the connection string the backup reads from (DATABASE_URL). Never logged, never returned. */
export const BACKUP_DATABASE_URL = Symbol('BACKUP_DATABASE_URL');

/** The database name inside a connection string, for the restore drill's refusal of the main database. */
export function databaseNameOf(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}

/** True when both strings point at the same host, port and database (the credentials do not matter). */
export function sameDatabase(a: string, b: string): boolean {
  const x = new URL(a);
  const y = new URL(b);
  return (
    x.hostname.toLowerCase() === y.hostname.toLowerCase() &&
    (x.port || '5432') === (y.port || '5432') &&
    databaseNameOf(a) === databaseNameOf(b)
  );
}
